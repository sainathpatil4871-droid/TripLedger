import {
  CategorySummary,
  ExpenseComputed,
  MemberSummary,
  PlannedTransfer,
  TripAnalytics,
  TripExpense,
  TripState,
} from '../types/trip';

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function formatAmount(amount: number, currency: string, showSign = false): string {
  const abs = Math.abs(round2(amount));
  const formatted = abs.toLocaleString('en-IN', {
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  if (showSign) {
    if (round2(amount) > 0) return `+${currency}${formatted}`;
    if (round2(amount) < 0) return `-${currency}${formatted}`;
  } else if (round2(amount) < 0) {
    return `-${currency}${formatted}`;
  }
  return `${currency}${formatted}`;
}

export function formatAmountFixed2(amount: number): string {
  return Math.abs(round2(amount)).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function computeExpenseSplits(
  expense: TripExpense,
  members: TripState['members'],
): ExpenseComputed {
  const participatingHeadsByMember: Record<string, number> = {};
  let totalHeads = 0;

  for (const member of members) {
    let heads = member.defaultHeadcount;
    if (expense.isPartialSplit) {
      const custom = expense.partialHeads[member.id];
      if (custom !== null && custom !== undefined && !Number.isNaN(custom)) {
        heads = Math.max(0, custom);
      }
    }
    participatingHeadsByMember[member.id] = heads;
    totalHeads += heads;
  }

  const sharesByMember: Record<string, number> = {};
  for (const member of members) {
    if (totalHeads > 0) {
      sharesByMember[member.id] =
        expense.amount * (participatingHeadsByMember[member.id] / totalHeads);
    } else {
      sharesByMember[member.id] = 0;
    }
  }

  return {
    expense,
    totalHeads,
    participatingHeadsByMember,
    sharesByMember,
  };
}

export function computeTripAnalytics(trip: TripState): TripAnalytics {
  const activeLeadsCount = trip.members.length;
  const defaultTotalTravellers = trip.members.reduce(
    (sum, m) => sum + Math.max(0, m.defaultHeadcount),
    0,
  );

  const expensesComputed = trip.expenses.map((exp) =>
    computeExpenseSplits(exp, trip.members),
  );
  const expenseMap: Record<string, ExpenseComputed> = {};
  for (const ec of expensesComputed) {
    expenseMap[ec.expense.id] = ec;
  }

  const totalTripExpense = trip.expenses.reduce((sum, e) => sum + e.amount, 0);
  const avgPerPersonCost =
    defaultTotalTravellers > 0 ? totalTripExpense / defaultTotalTravellers : 0;

  const totalPoolCollected = trip.poolDeposits.reduce((sum, d) => sum + d.amount, 0);
  const paidFromPool = trip.expenses
    .filter((e) => e.paidBy === 'Common Pool')
    .reduce((sum, e) => sum + e.amount, 0);
  const remainingPoolCash = totalPoolCollected - paidFromPool;
  const directOutOfPocket = totalTripExpense - paidFromPool;

  const memberNameById: Record<string, string> = {
    'Common Pool': 'Common Pool',
  };
  for (const m of trip.members) {
    memberNameById[m.id] = m.name;
  }

  // Compute settled transfer deltas per member
  const settledNetById: Record<string, number> = {};
  for (const m of trip.members) {
    settledNetById[m.id] = 0;
  }

  let totalSettledSoFar = 0;
  const settledTransferItems: PlannedTransfer[] = trip.settledTransfers.map((st, idx) => {
    totalSettledSoFar += st.amount;
    if (st.fromId !== 'Common Pool' && settledNetById[st.fromId] !== undefined) {
      settledNetById[st.fromId] += st.amount;
    }
    if (st.toId !== 'Common Pool' && settledNetById[st.toId] !== undefined) {
      settledNetById[st.toId] -= st.amount;
    }
    const fromName = memberNameById[st.fromId] || st.fromId;
    const toName = memberNameById[st.toId] || st.toId;
    return {
      key: `settled-${st.id}-${idx}`,
      fromId: st.fromId,
      fromName,
      toId: st.toId,
      toName,
      amount: round2(st.amount),
      status: 'Paid / Settled',
      settledRecord: st,
    };
  });

  // Member summaries
  const memberSummaries: MemberSummary[] = trip.members.map((member, idx) => {
    const poolContribution = trip.poolDeposits
      .filter((d) => d.memberId === member.id)
      .reduce((sum, d) => sum + d.amount, 0);

    const directExpensePaid = trip.expenses
      .filter((e) => e.paidBy === member.id)
      .reduce((sum, e) => sum + e.amount, 0);

    const totalPaid = poolContribution + directExpensePaid;

    const actualFamilyShare = expensesComputed.reduce(
      (sum, ec) => sum + (ec.sharesByMember[member.id] ?? 0),
      0,
    );

    const initialNetBalance = totalPaid - actualFamilyShare;
    const roundedInitial = round2(initialNetBalance);
    const initialStatus: MemberSummary['initialStatus'] =
      roundedInitial > 0
        ? 'PAID EXTRA (WILL RECEIVE)'
        : roundedInitial < 0
          ? 'PAID LESS (OWES MONEY)'
          : 'SETTLED';

    const settledViaTransfers = settledNetById[member.id] ?? 0;
    const remainingBalance = initialNetBalance + settledViaTransfers;
    const roundedRemaining = round2(remainingBalance);

    let liveStatusType: MemberSummary['liveStatusType'] = 'settled';
    let liveStatusLabel = 'SETTLED';
    if (roundedRemaining > 0) {
      liveStatusType = 'receive';
      liveStatusLabel = `TO RECEIVE ${trip.currency}${formatAmountFixed2(roundedRemaining)}`;
    } else if (roundedRemaining < 0) {
      liveStatusType = 'due';
      liveStatusLabel = `DUE TO PAY ${trip.currency}${formatAmountFixed2(roundedRemaining)}`;
    }

    return {
      slotIndex: idx + 1,
      member,
      poolContribution,
      directExpensePaid,
      totalPaid,
      actualFamilyShare,
      initialNetBalance,
      initialStatus,
      settledViaTransfers,
      remainingBalance,
      liveStatusType,
      liveStatusLabel,
    };
  });

  // Category summaries
  const categorySummaries: CategorySummary[] = trip.categories.map((cat, idx) => {
    const totalSpent = trip.expenses
      .filter((e) => e.category === cat)
      .reduce((sum, e) => sum + e.amount, 0);
    const avgPerPerson =
      defaultTotalTravellers > 0 ? totalSpent / defaultTotalTravellers : 0;
    const percentOfTotal = totalTripExpense > 0 ? totalSpent / totalTripExpense : 0;
    return {
      slotIndex: idx + 1,
      category: cat,
      totalSpent,
      avgPerPerson,
      percentOfTotal,
    };
  });

  // Greedy minimum transfers from remaining balances
  const debtors: Array<{ id: string; name: string; amount: number }> = [];
  const creditors: Array<{ id: string; name: string; amount: number }> = [];

  for (const ms of memberSummaries) {
    const bal = round2(ms.remainingBalance);
    if (bal < -0.009) {
      debtors.push({ id: ms.member.id, name: ms.member.name, amount: Math.abs(bal) });
    } else if (bal > 0.009) {
      creditors.push({ id: ms.member.id, name: ms.member.name, amount: bal });
    }
  }

  // Sort descending for cleaner minimal transfers
  debtors.sort((a, b) => b.amount - a.amount);
  creditors.sort((a, b) => b.amount - a.amount);

  const pendingTransfers: PlannedTransfer[] = [];
  let di = 0;
  let ci = 0;

  while (di < debtors.length && ci < creditors.length) {
    const d = debtors[di];
    const c = creditors[ci];
    const amt = round2(Math.min(d.amount, c.amount));
    if (amt >= 0.01) {
      pendingTransfers.push({
        key: `pending-${d.id}-${c.id}-${pendingTransfers.length}`,
        fromId: d.id,
        fromName: d.name,
        toId: c.id,
        toName: c.name,
        amount: amt,
        status: 'Pending',
      });
    }
    d.amount = round2(d.amount - amt);
    c.amount = round2(c.amount - amt);
    if (d.amount < 0.01) di++;
    if (c.amount < 0.01) ci++;
  }

  // Track remaining cash/deficit actually held by Common Pool after any settled pool transfers
  let unsettledPoolNet = round2(remainingPoolCash);
  for (const st of trip.settledTransfers) {
    if (st.fromId === 'Common Pool') {
      unsettledPoolNet = round2(unsettledPoolNet - st.amount);
    }
    if (st.toId === 'Common Pool') {
      unsettledPoolNet = round2(unsettledPoolNet + st.amount);
    }
  }

  // If unspent Common Pool cash remains, Common Pool refunds remaining creditors (up to actual pool cash left)
  let poolCashAvailable = Math.max(0, unsettledPoolNet);
  while (ci < creditors.length && poolCashAvailable >= 0.01) {
    const c = creditors[ci];
    const amt = round2(Math.min(c.amount, poolCashAvailable));
    if (amt >= 0.01) {
      pendingTransfers.push({
        key: `pending-pool-${c.id}-${pendingTransfers.length}`,
        fromId: 'Common Pool',
        fromName: 'Common Pool',
        toId: c.id,
        toName: c.name,
        amount: amt,
        status: 'Pending',
      });
      poolCashAvailable = round2(poolCashAvailable - amt);
    }
    ci++;
  }

  // If Common Pool was overdrawn beyond collected pool deposits, remaining debtors reimburse Common Pool (up to actual deficit)
  let poolDeficitRemaining = Math.max(0, -unsettledPoolNet);
  while (di < debtors.length && poolDeficitRemaining >= 0.01) {
    const d = debtors[di];
    const amt = round2(Math.min(d.amount, poolDeficitRemaining));
    if (amt >= 0.01) {
      pendingTransfers.push({
        key: `pending-${d.id}-pool-${pendingTransfers.length}`,
        fromId: d.id,
        fromName: d.name,
        toId: 'Common Pool',
        toName: 'Common Pool',
        amount: amt,
        status: 'Pending',
      });
      poolDeficitRemaining = round2(poolDeficitRemaining - amt);
    }
    di++;
  }

  const remainingUnsettledTransfers = pendingTransfers.reduce((sum, t) => sum + t.amount, 0);
  const allTransfers = [...pendingTransfers, ...settledTransferItems];

  return {
    activeLeadsCount,
    defaultTotalTravellers,
    totalTripExpense,
    avgPerPersonCost,
    totalPoolCollected,
    paidFromPool,
    remainingPoolCash,
    directOutOfPocket,
    totalSettledSoFar,
    remainingUnsettledTransfers,
    expensesComputed,
    expenseMap,
    memberSummaries,
    categorySummaries,
    pendingTransfers,
    settledTransferItems,
    allTransfers,
  };
}
