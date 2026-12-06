import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Receipt,
  Wallet,
} from 'lucide-react';
import {
  PAYMENT_MODES,
  PlannedTransfer,
  SettledTransfer,
  TripAnalytics,
  TripState,
} from '../types/trip';
import { formatAmount, round2, todayISO } from '../utils/calculations';
import { createId } from '../utils/storage';
import { BottomSheet } from './BottomSheet';

interface MyViewTabProps {
  trip: TripState;
  analytics: TripAnalytics;
  selectedMemberId: string;
  onSelectMemberId: (id: string) => void;
  onAddSettledTransfer: (record: SettledTransfer) => void;
}

export const MyViewTab: React.FC<MyViewTabProps> = ({
  trip,
  analytics,
  selectedMemberId,
  onSelectMemberId,
  onAddSettledTransfer,
}) => {
  const [subTab, setSubTab] = useState<'participated' | 'paid'>('participated');
  const [settlingTransfer, setSettlingTransfer] = useState<PlannedTransfer | null>(
    null,
  );
  const [settleAmount, setSettleAmount] = useState('');
  const [settleMode, setSettleMode] = useState(PAYMENT_MODES[0]);
  const [settleDate, setSettleDate] = useState(todayISO());
  const [settleRemarks, setSettleRemarks] = useState('');
  const [settleError, setSettleError] = useState('');

  const memberSummary = useMemo(() => {
    return (
      analytics.memberSummaries.find((m) => m.member.id === selectedMemberId) ??
      analytics.memberSummaries[0]
    );
  }, [analytics.memberSummaries, selectedMemberId]);

  const memberId = memberSummary?.member.id ?? '';
  const memberName = memberSummary?.member.name ?? '';

  const myTransfers = useMemo(() => {
    return analytics.allTransfers.filter(
      (t) => t.fromId === memberId || t.toId === memberId,
    );
  }, [analytics.allTransfers, memberId]);

  const participatedBills = useMemo(() => {
    return analytics.expensesComputed
      .filter((ec) => (ec.participatingHeadsByMember[memberId] ?? 0) > 0)
      .slice()
      .sort((a, b) => b.expense.date.localeCompare(a.expense.date));
  }, [analytics.expensesComputed, memberId]);

  const directPaidBills = useMemo(() => {
    return trip.expenses
      .filter((e) => e.paidBy === memberId)
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [trip.expenses, memberId]);

  const myPoolDeposits = useMemo(() => {
    return trip.poolDeposits
      .filter((d) => d.memberId === memberId)
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [trip.poolDeposits, memberId]);

  const memberNameById = useMemo(() => {
    const map: Record<string, string> = { 'Common Pool': 'Common Pool' };
    for (const m of trip.members) map[m.id] = m.name;
    return map;
  }, [trip.members]);

  if (!memberSummary) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 text-center text-sm text-slate-500 dark:text-slate-400">
        No members configured yet. Add members in Settings.
      </div>
    );
  }

  const openSettle = (t: PlannedTransfer) => {
    setSettlingTransfer(t);
    setSettleAmount(String(round2(t.amount)));
    setSettleMode(PAYMENT_MODES[0]);
    setSettleDate(todayISO());
    setSettleRemarks('');
    setSettleError('');
  };

  const confirmSettle = (e: React.FormEvent) => {
    e.preventDefault();
    if (!settlingTransfer) return;
    const maxAmount = round2(settlingTransfer.amount);
    const parsedAmt = round2(Number(settleAmount));
    if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
      setSettleError('Enter a valid settlement amount greater than 0.');
      return;
    }
    if (parsedAmt > maxAmount) {
      setSettleError(
        `Amount cannot exceed ${formatAmount(maxAmount, trip.currency)}.`,
      );
      return;
    }

    onAddSettledTransfer({
      id: createId('set'),
      fromId: settlingTransfer.fromId,
      toId: settlingTransfer.toId,
      amount: parsedAmt,
      paymentMode: settleMode,
      datePaid: settleDate || todayISO(),
      remarks: settleRemarks.trim(),
    });
    setSettlingTransfer(null);
  };

  const statusTextColor =
    memberSummary.liveStatusType === 'receive'
      ? 'text-emerald-300'
      : memberSummary.liveStatusType === 'due'
        ? 'text-rose-300'
        : 'text-slate-300';

  const StatusIcon =
    memberSummary.liveStatusType === 'receive'
      ? ArrowDownLeft
      : memberSummary.liveStatusType === 'due'
        ? ArrowUpRight
        : CheckCircle2;

  const statusLabel =
    memberSummary.liveStatusType === 'receive'
      ? 'To Receive'
      : memberSummary.liveStatusType === 'due'
        ? 'Due to Pay'
        : 'Settled';

  const maxSettleAmount = settlingTransfer ? round2(settlingTransfer.amount) : 0;

  return (
    <div className="space-y-6">
      {/* Top Member Selector Bar */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar -mx-3.5 px-3.5 lg:mx-0 lg:px-0 pb-1">
        {trip.members.map((m) => {
          const active = m.id === memberId;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onSelectMemberId(m.id)}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold border whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-teal-700 dark:bg-teal-600 text-white border-teal-700 dark:border-teal-600'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {m.name} ({m.defaultHeadcount})
            </button>
          );
        })}
      </div>

      {/* Personal Balance Card + Transfers Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 space-y-5">
          {/* Dark-Slate Personal Balance Card */}
          <section className="bg-slate-900 dark:bg-slate-800/95 dark:border dark:border-slate-700/80 text-white rounded-3xl p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-300 tabular-nums">
                  Family Ledger · {memberSummary.member.defaultHeadcount}{' '}
                  {memberSummary.member.defaultHeadcount === 1 ? 'head' : 'heads'}
                </p>
                <h2 className="font-display text-2xl font-bold mt-0.5 truncate">
                  {memberName}
                </h2>
              </div>
              <span
                className={`inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap shrink-0 ${statusTextColor}`}
              >
                <StatusIcon className="w-3.5 h-3.5 shrink-0" />
                <span>{statusLabel}</span>
              </span>
            </div>

            <div className="pt-4 border-t border-white/10">
              <p className="text-xs text-slate-300">Remaining Net Balance</p>
              <p
                className={`text-3xl sm:text-4xl font-bold font-display tabular-nums mt-1 ${statusTextColor}`}
              >
                {formatAmount(
                  memberSummary.remainingBalance,
                  trip.currency,
                  true,
                )}
              </p>
              {round2(memberSummary.settledViaTransfers) !== 0 && (
                <p className="text-xs text-slate-300 mt-1.5 tabular-nums">
                  Initial balance{' '}
                  {formatAmount(
                    memberSummary.initialNetBalance,
                    trip.currency,
                    true,
                  )}{' '}
                  · Settled via transfers{' '}
                  {formatAmount(
                    memberSummary.settledViaTransfers,
                    trip.currency,
                    true,
                  )}
                </p>
              )}
            </div>

            <div className="grid grid-cols-3 gap-3 pt-4 border-t border-white/10 text-xs">
              <div>
                <span className="block text-[11px] text-slate-300">
                  Pool Deposit
                </span>
                <span className="font-semibold font-display tabular-nums mt-0.5 block">
                  {formatAmount(memberSummary.poolContribution, trip.currency)}
                </span>
              </div>
              <div>
                <span className="block text-[11px] text-slate-300">
                  Direct Paid
                </span>
                <span className="font-semibold font-display tabular-nums mt-0.5 block">
                  {formatAmount(memberSummary.directExpensePaid, trip.currency)}
                </span>
              </div>
              <div className="text-right">
                <span className="block text-[11px] text-slate-300">
                  My Share
                </span>
                <span className="font-semibold font-display tabular-nums mt-0.5 block">
                  {formatAmount(memberSummary.actualFamilyShare, trip.currency)}
                </span>
              </div>
            </div>
          </section>

          {/* Personal Settlement Transfers */}
          <section className="space-y-3">
            <h3 className="font-display text-base font-bold text-slate-950 dark:text-slate-100">
              My Settlement Transfers
            </h3>
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
              {myTransfers.length === 0 ? (
                <div className="p-6 text-center">
                  <CheckCircle2 className="w-6 h-6 text-teal-600 dark:text-teal-400 mx-auto mb-1.5" />
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    No incoming or outgoing transfers for {memberName}.
                  </p>
                </div>
              ) : (
                myTransfers.map((t) => {
                  const isPayer = t.fromId === memberId;
                  const isPending = t.status === 'Pending';
                  return (
                    <div
                      key={t.key}
                      className="p-4 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-950 dark:text-slate-100 flex-wrap">
                          <span>{isPayer ? 'Pay to' : 'Receive from'}</span>
                          <ArrowRight className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
                          <span className="truncate">
                            {isPayer ? t.toName : t.fromName}
                          </span>
                        </div>
                        {isPending ? (
                          <div className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400 font-medium">
                            <Clock className="w-3.5 h-3.5" />
                            <span>Pending</span>
                          </div>
                        ) : (
                          <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                            Paid / Settled · {t.settledRecord?.paymentMode} ·{' '}
                            {t.settledRecord?.datePaid}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-sm font-bold font-display tabular-nums ${
                            isPending
                              ? isPayer
                                ? 'text-rose-700 dark:text-rose-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {formatAmount(t.amount, trip.currency)}
                        </span>
                        {isPending && (
                          <button
                            type="button"
                            onClick={() => openSettle(t)}
                            className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                          >
                            Settle
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>

        {/* Itemized Bills Column */}
        <div className="lg:col-span-7 space-y-3.5">
          {/* Segmented Control */}
          <div className="flex items-center gap-1 p-1 bg-slate-200/75 dark:bg-slate-800/90 rounded-xl w-full sm:w-fit">
            <button
              type="button"
              onClick={() => setSubTab('participated')}
              className={`flex-1 sm:flex-none min-h-[40px] px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                subTab === 'participated'
                  ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-slate-100'
              }`}
            >
              Bills Participated ({participatedBills.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('paid')}
              className={`flex-1 sm:flex-none min-h-[40px] px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                subTab === 'paid'
                  ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-slate-100'
              }`}
            >
              Paid by Me ({directPaidBills.length + myPoolDeposits.length})
            </button>
          </div>

          {subTab === 'participated' ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
              {participatedBills.length === 0 ? (
                <div className="p-8 text-center">
                  <Receipt className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                  <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
                    No shared bills yet for {memberName}
                  </p>
                </div>
              ) : (
                participatedBills.map((ec) => {
                  const myHeads = ec.participatingHeadsByMember[memberId] ?? 0;
                  const myShare = ec.sharesByMember[memberId] ?? 0;
                  const paidByLabel =
                    memberNameById[ec.expense.paidBy] ?? 'Common Pool';

                  return (
                    <div
                      key={ec.expense.id}
                      className="p-4 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-semibold text-slate-950 dark:text-slate-100 truncate">
                          {ec.expense.description}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {ec.expense.date} · {ec.expense.category} · Paid by{' '}
                          {paidByLabel}
                        </p>
                        <p className="text-xs font-medium text-teal-800 dark:text-teal-400 tabular-nums">
                          {myHeads} of {ec.totalHeads} heads ·{' '}
                          {ec.expense.isPartialSplit
                            ? 'Partial split'
                            : 'Full group'}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="block text-sm font-bold font-display tabular-nums text-slate-950 dark:text-slate-100">
                          {formatAmount(myShare, trip.currency)}
                        </span>
                        <span className="block text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                          of {formatAmount(ec.expense.amount, trip.currency)}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {/* Direct Expenses Paid */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                <div className="px-4 py-3 bg-slate-50/80 dark:bg-slate-800/70 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Direct Expenses Paid ({directPaidBills.length})
                  </span>
                  <span className="text-xs font-display font-semibold text-slate-950 dark:text-slate-100 tabular-nums">
                    {formatAmount(memberSummary.directExpensePaid, trip.currency)}
                  </span>
                </div>
                {directPaidBills.length === 0 ? (
                  <p className="p-5 text-xs text-slate-500 dark:text-slate-400 text-center">
                    No direct out-of-pocket expenses paid by {memberName}.
                  </p>
                ) : (
                  directPaidBills.map((exp) => (
                    <div
                      key={exp.id}
                      className="p-4 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-950 dark:text-slate-100 truncate">
                          {exp.description}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {exp.date} · {exp.category}
                          {exp.notes ? ` · ${exp.notes}` : ''}
                        </p>
                      </div>
                      <span className="text-sm font-bold font-display tabular-nums text-slate-950 dark:text-slate-100 shrink-0">
                        {formatAmount(exp.amount, trip.currency)}
                      </span>
                    </div>
                  ))
                )}
              </div>

              {/* Pool Deposits Paid */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                <div className="px-4 py-3 bg-slate-50/80 dark:bg-slate-800/70 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Pool Deposits ({myPoolDeposits.length})
                  </span>
                  <span className="text-xs font-display font-semibold text-slate-950 dark:text-slate-100 tabular-nums">
                    {formatAmount(memberSummary.poolContribution, trip.currency)}
                  </span>
                </div>
                {myPoolDeposits.length === 0 ? (
                  <div className="p-5 text-center">
                    <Wallet className="w-5 h-5 text-slate-300 dark:text-slate-600 mx-auto mb-1" />
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      No common pool deposits recorded for {memberName}.
                    </p>
                  </div>
                ) : (
                  myPoolDeposits.map((dep) => (
                    <div
                      key={dep.id}
                      className="p-4 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-950 dark:text-slate-100">
                          Common Pool Deposit
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {dep.date} · {dep.paymentMode}
                          {dep.notes ? ` · ${dep.notes}` : ''}
                        </p>
                      </div>
                      <span className="text-sm font-bold font-display tabular-nums text-teal-700 dark:text-teal-400 shrink-0">
                        +{formatAmount(dep.amount, trip.currency)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Quick Settle Sheet */}
      <BottomSheet
        open={Boolean(settlingTransfer)}
        onClose={() => {
          setSettlingTransfer(null);
          setSettleError('');
        }}
        title="Record Settlement Payment"
        subtitle={
          settlingTransfer
            ? `${settlingTransfer.fromName} → ${settlingTransfer.toName}`
            : ''
        }
        footer={
          <button
            type="submit"
            form="myview-settle-form"
            className="w-full min-h-[48px] rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-sm font-semibold transition-colors"
          >
            Mark Paid / Settled
          </button>
        }
      >
        <form
          id="myview-settle-form"
          onSubmit={confirmSettle}
          autoComplete="off"
          className="space-y-4"
        >
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="myview-settle-amt"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Amount Paid ({trip.currency})
              </label>
              {settlingTransfer && (
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                  Max {formatAmount(maxSettleAmount, trip.currency)}
                </span>
              )}
            </div>
            <input
              id="myview-settle-amt"
              type="number"
              inputMode="decimal"
              autoComplete="off"
              step="0.01"
              min="0.01"
              max={maxSettleAmount || undefined}
              required
              value={settleAmount}
              onChange={(e) => {
                setSettleAmount(e.target.value);
                if (settleError) setSettleError('');
              }}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-base font-display font-semibold text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-700/20 dark:focus:ring-teal-500/25 focus:border-teal-700 dark:focus:border-teal-500"
            />
            {settleError && (
              <p className="mt-1.5 text-xs font-medium text-rose-700 dark:text-rose-400">
                {settleError}
              </p>
            )}
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Payment Mode
            </span>
            <div className="grid grid-cols-2 gap-2">
              {PAYMENT_MODES.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setSettleMode(mode)}
                  className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                    settleMode === mode
                      ? 'bg-teal-700 dark:bg-teal-600 text-white border-teal-700 dark:border-teal-600'
                      : 'bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label
              htmlFor="myview-settle-date"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Date Paid
            </label>
            <input
              id="myview-settle-date"
              type="date"
              value={settleDate}
              onChange={(e) => setSettleDate(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label
              htmlFor="myview-settle-ref"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Remarks / UPI Ref
            </label>
            <input
              id="myview-settle-ref"
              type="text"
              autoComplete="off"
              value={settleRemarks}
              onChange={(e) => setSettleRemarks(e.target.value)}
              placeholder="Optional transaction reference"
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
            />
          </div>
        </form>
      </BottomSheet>
    </div>
  );
};
