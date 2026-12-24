import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Loader2,
  QrCode,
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
import { isInrCurrency } from '../utils/upi';
import { BottomSheet } from './BottomSheet';
import { CountUpAmount } from './CountUpAmount';
import { SlidingSegmentedControl } from './SlidingSegmentedControl';
import { UpiPaySheet } from './UpiPaySheet';

interface MyViewTabProps {
  trip: TripState;
  analytics: TripAnalytics;
  selectedMemberId: string;
  currentMemberId?: string;
  readOnly?: boolean;
  onSelectMemberId: (id: string) => void;
  onAddSettledTransfer: (record: SettledTransfer) => Promise<void> | void;
}

export const MyViewTab: React.FC<MyViewTabProps> = ({
  trip,
  analytics,
  selectedMemberId,
  currentMemberId,
  readOnly = false,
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
  const [savingSettle, setSavingSettle] = useState(false);
  const [upiTransfer, setUpiTransfer] = useState<PlannedTransfer | null>(null);

  const memberById = useMemo(() => {
    const map = new Map<string, TripState['members'][number]>();
    for (const m of trip.members) map.set(m.id, m);
    return map;
  }, [trip.members]);

  const canShowUpiLinks =
    isInrCurrency(trip.currency) && (trip.cloud?.showUpiInLobby ?? true);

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
      <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-white/[0.08] p-6 text-center text-sm text-slate-500 dark:text-slate-400">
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

  const submitSettle = async () => {
    if (!settlingTransfer || savingSettle) return;
    const cleanAmtStr = settleAmount.trim().replace(/,/g, '');
    const parsedAmt = round2(Number(cleanAmtStr));
    if (!cleanAmtStr || !Number.isFinite(parsedAmt) || parsedAmt <= 0) {
      setSettleError('Enter a valid amount greater than 0.');
      return;
    }

    setSettleError('');
    setSavingSettle(true);
    try {
      await onAddSettledTransfer({
        id: createId('set'),
        fromId: settlingTransfer.fromId,
        toId: settlingTransfer.toId,
        amount: parsedAmt,
        paymentMode: settleMode,
        datePaid: settleDate || todayISO(),
        remarks: settleRemarks.trim(),
      });
      setSettlingTransfer(null);
    } catch (err) {
      setSettleError(
        err instanceof Error ? err.message : 'Could not record payment.',
      );
    } finally {
      setSavingSettle(false);
    }
  };

  const confirmSettle = (e: React.FormEvent) => {
    e.preventDefault();
    void submitSettle();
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
                  ? 'bg-teal-700 dark:bg-teal-600 text-white border-teal-700 dark:border-teal-500'
                  : 'bg-white dark:bg-[#131A26] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/[0.08] hover:bg-slate-50 dark:hover:bg-[#192231]'
              }`}
            >
              {m.name} ({m.defaultHeadcount})
            </button>
          );
        })}
      </div>

      {/* Personal Balance Card + Transfers Split */}
      <div
        key={memberId}
        className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start animate-panel-enter"
      >
        <div className="lg:col-span-5 space-y-5">
          {/* Rich Obsidian/Teal Personal Balance Card */}
          <section className="dark-aura-card text-white rounded-3xl p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium text-teal-100/75 tabular-nums">
                  Family Ledger · {memberSummary.member.defaultHeadcount}{' '}
                  {memberSummary.member.defaultHeadcount === 1 ? 'head' : 'heads'}
                </p>
                <h2 className="font-display text-2xl font-bold tracking-tight mt-0.5 truncate">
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

            <div className="pt-4 border-t border-white/[0.08]">
              <p className="text-xs text-slate-300/85">Remaining Net Balance</p>
              <p
                className={`text-3xl sm:text-4xl font-bold font-display tracking-tight tabular-nums mt-1 ${statusTextColor}`}
              >
                <CountUpAmount
                  value={memberSummary.remainingBalance}
                  currency={trip.currency}
                  showSign
                />
              </p>
              {round2(memberSummary.settledViaTransfers) !== 0 && (
                <p className="text-xs text-slate-300/85 mt-1.5 tabular-nums">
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

            <div className="grid grid-cols-3 gap-3 pt-4 border-t border-white/[0.08] text-xs">
              <div>
                <span className="block text-[11px] text-slate-300/80">
                  Pool Deposit
                </span>
                <span className="font-semibold font-display tabular-nums mt-0.5 block">
                  {formatAmount(memberSummary.poolContribution, trip.currency)}
                </span>
              </div>
              <div>
                <span className="block text-[11px] text-slate-300/80">
                  Direct Paid
                </span>
                <span className="font-semibold font-display tabular-nums mt-0.5 block">
                  {formatAmount(memberSummary.directExpensePaid, trip.currency)}
                </span>
              </div>
              <div className="text-right">
                <span className="block text-[11px] text-slate-300/80">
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
            <h3 className="font-display text-base font-bold text-slate-950 dark:text-white">
              My Settlement Transfers
            </h3>
            <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] divide-y divide-slate-100 dark:divide-white/[0.06] overflow-hidden">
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
                  const receiver = memberById.get(t.toId);
                  const isAuthorizedPayer = readOnly
                    ? Boolean(currentMemberId && t.fromId === currentMemberId)
                    : currentMemberId
                      ? t.fromId === currentMemberId
                      : isPayer;
                  const hasUpi = Boolean(
                    isPending &&
                      isAuthorizedPayer &&
                      canShowUpiLinks &&
                      receiver?.upiId,
                  );
                  return (
                    <div
                      key={t.key}
                      className="p-4 flex flex-col gap-2.5"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-950 dark:text-white flex-wrap">
                            <span>{isPayer ? 'Pay to' : 'Receive from'}</span>
                            <ArrowRight className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
                            <span className="truncate">
                              {isPayer ? t.toName : t.fromName}
                            </span>
                          </div>
                          {isPending ? (
                            <div className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300 font-medium">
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
                        <span
                          className={`text-sm font-bold font-display tabular-nums shrink-0 ${
                            isPending
                              ? isPayer
                                ? 'text-rose-700 dark:text-rose-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {formatAmount(t.amount, trip.currency)}
                        </span>
                      </div>
                      {isPending && (hasUpi || !readOnly) && (
                        <div className="flex flex-wrap items-center gap-2">
                          {hasUpi && (
                            <button
                              type="button"
                              onClick={() => setUpiTransfer(t)}
                              className="min-h-[36px] px-3 rounded-xl border border-teal-200 dark:border-teal-400/30 bg-teal-50/70 dark:bg-teal-500/12 hover:bg-teal-100 dark:hover:bg-teal-500/20 text-teal-800 dark:text-teal-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                            >
                              <QrCode className="w-3.5 h-3.5 shrink-0" />
                              <span>Pay / UPI QR</span>
                            </button>
                          )}
                          {!readOnly && (
                            <button
                              type="button"
                              onClick={() => openSettle(t)}
                              className="min-h-[36px] px-3.5 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                            >
                              Settle
                            </button>
                          )}
                        </div>
                      )}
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
          <SlidingSegmentedControl
            ariaLabel="Member ledger view"
            value={subTab}
            onChange={setSubTab}
            className="w-full sm:w-fit"
            options={[
              {
                value: 'participated',
                label: `Bills Participated (${participatedBills.length})`,
              },
              {
                value: 'paid',
                label: `Paid by Me (${directPaidBills.length + myPoolDeposits.length})`,
              },
            ]}
          />

          <div key={subTab} className="animate-panel-enter">
          {subTab === 'participated' ? (
            <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] divide-y divide-slate-100 dark:divide-white/[0.06] overflow-hidden">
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
                        <p className="text-sm font-semibold text-slate-950 dark:text-white truncate">
                          {ec.expense.description || ec.expense.category}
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
                        <span className="block text-sm font-bold font-display tabular-nums text-slate-950 dark:text-white">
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
              <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] divide-y divide-slate-100 dark:divide-white/[0.06] overflow-hidden">
                <div className="px-4 py-3 bg-slate-50/80 dark:bg-white/[0.03] border-b border-slate-100 dark:border-white/[0.06] flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Direct Expenses Paid ({directPaidBills.length})
                  </span>
                  <span className="text-xs font-display font-semibold text-slate-950 dark:text-white tabular-nums">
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
                        <p className="text-sm font-semibold text-slate-950 dark:text-white truncate">
                          {exp.description || exp.category}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {exp.date} · {exp.category}
                          {exp.notes ? ` · ${exp.notes}` : ''}
                        </p>
                      </div>
                      <span className="text-sm font-bold font-display tabular-nums text-slate-950 dark:text-white shrink-0">
                        {formatAmount(exp.amount, trip.currency)}
                      </span>
                    </div>
                  ))
                )}
              </div>

              {/* Pool Deposits Paid */}
              <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] divide-y divide-slate-100 dark:divide-white/[0.06] overflow-hidden">
                <div className="px-4 py-3 bg-slate-50/80 dark:bg-white/[0.03] border-b border-slate-100 dark:border-white/[0.06] flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Pool Deposits ({myPoolDeposits.length})
                  </span>
                  <span className="text-xs font-display font-semibold text-slate-950 dark:text-white tabular-nums">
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
                        <p className="text-sm font-semibold text-slate-950 dark:text-white">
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
      </div>

      {/* Quick Settle Sheet */}
      <BottomSheet
        open={Boolean(settlingTransfer)}
        onClose={() => {
          if (!savingSettle) setSettlingTransfer(null);
        }}
        title="Record Settlement Payment"
        subtitle={
          settlingTransfer
            ? `${settlingTransfer.fromName} → ${settlingTransfer.toName}`
            : ''
        }
        footer={
          <button
            type="button"
            disabled={savingSettle}
            onClick={() => void submitSettle()}
            className="w-full min-h-[48px] rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            {savingSettle && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{savingSettle ? 'Saving...' : 'Mark Paid / Settled'}</span>
          </button>
        }
      >
        <form
          id="myview-settle-form"
          noValidate
          onSubmit={confirmSettle}
          autoComplete="off"
          className="space-y-4"
        >
          {settleError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-xs font-medium text-rose-800 dark:text-rose-300">
              {settleError}
            </div>
          )}
          <div>
            <label
              htmlFor="myview-settle-amt"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Amount Paid ({trip.currency})
            </label>
            <input
              id="myview-settle-amt"
              type="number"
              inputMode="decimal"
              autoComplete="off"
              step="0.01"
              min="0.01"
              required
              value={settleAmount}
              onChange={(e) => setSettleAmount(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-base font-display font-semibold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-700/20 dark:focus:ring-teal-400/25 focus:border-teal-700 dark:focus:border-teal-400"
            />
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
                      ? 'bg-teal-700 dark:bg-teal-600 text-white border-teal-700 dark:border-teal-500'
                      : 'bg-slate-50 dark:bg-[#192231] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/[0.08] hover:bg-slate-100 dark:hover:bg-[#1F2A3C]'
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
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-white"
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
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500"
            />
          </div>
        </form>
      </BottomSheet>

      <UpiPaySheet
        open={Boolean(upiTransfer)}
        onClose={() => setUpiTransfer(null)}
        trip={trip}
        transfer={upiTransfer}
        receiverUpiId={upiTransfer ? memberById.get(upiTransfer.toId)?.upiId : undefined}
        receiverVerified={Boolean(
          upiTransfer && memberById.get(upiTransfer.toId)?.upiVerified,
        )}
      />
    </div>
  );
};
