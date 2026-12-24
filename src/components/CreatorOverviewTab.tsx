import React, { useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Loader2,
  QrCode,
  Undo2,
  UserCheck,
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
import { CombinedReportView } from './CombinedReportView';
import { CountUpAmount } from './CountUpAmount';
import { SlidingSegmentedControl } from './SlidingSegmentedControl';
import { UpiPaySheet } from './UpiPaySheet';

interface CreatorOverviewTabProps {
  trip: TripState;
  analytics: TripAnalytics;
  readOnly?: boolean;
  currentMemberId?: string;
  onAddSettledTransfer: (record: SettledTransfer) => Promise<void> | void;
  onRemoveSettledTransfer: (id: string) => Promise<void> | void;
  onSelectMemberView: (memberId: string) => void;
  onQuickAddExpense: () => void;
}

export const CreatorOverviewTab: React.FC<CreatorOverviewTabProps> = ({
  trip,
  analytics,
  readOnly = false,
  currentMemberId,
  onAddSettledTransfer,
  onRemoveSettledTransfer,
  onSelectMemberView,
  onQuickAddExpense,
}) => {
  const [viewMode, setViewMode] = useState<'dashboard' | 'combined'>('dashboard');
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

  const memberById = React.useMemo(() => {
    const map = new Map<string, TripState['members'][number]>();
    for (const m of trip.members) map.set(m.id, m);
    return map;
  }, [trip.members]);

  const canShowUpiLinks =
    isInrCurrency(trip.currency) && (trip.cloud?.showUpiInLobby ?? true);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [viewMode]);

  const openSettleSheet = (transfer: PlannedTransfer) => {
    setSettlingTransfer(transfer);
    setSettleAmount(String(round2(transfer.amount)));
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

  const handleConfirmSettle = (e: React.FormEvent) => {
    e.preventDefault();
    void submitSettle();
  };

  const activeCategories = analytics.categorySummaries.filter(
    (c) => c.totalSpent > 0,
  );

  return (
    <div className="space-y-6">
      {/* Mode Switch: Live Dashboard vs Combined Report of All */}
      <SlidingSegmentedControl
        ariaLabel="Overview display mode"
        value={viewMode}
        onChange={setViewMode}
        className="w-full sm:w-fit"
        options={[
          { value: 'dashboard', label: 'Live Dashboard' },
          { value: 'combined', label: 'Combined Report of All' },
        ]}
      />

      <div key={viewMode} className="animate-panel-enter space-y-6">
        {viewMode === 'combined' ? (
          <CombinedReportView trip={trip} analytics={analytics} />
        ) : (
          <>
          {/* 4-Column Financial Summary Strip (with rich focal anchor on Total Spend) */}
          <section aria-label="Trip summary metrics">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="dark-aura-card text-white rounded-2xl p-4 sm:p-5 min-w-0 flex flex-col justify-between">
                <p className="text-xs font-medium text-teal-100/75 truncate">
                  Total Trip Expense
                </p>
                <p className="text-xl sm:text-2xl font-bold font-display tracking-tight tabular-nums mt-1.5 truncate">
                  <CountUpAmount
                    value={analytics.totalTripExpense}
                    currency={trip.currency}
                  />
                </p>
                <p className="text-[11px] sm:text-xs text-slate-300/85 mt-2 tabular-nums truncate">
                  {trip.expenses.length}{' '}
                  {trip.expenses.length === 1 ? 'bill' : 'bills'} ·{' '}
                  {formatAmount(analytics.directOutOfPocket, trip.currency)} direct
                </p>
              </div>

              <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] p-4 sm:p-5 min-w-0 flex flex-col justify-between">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                  Avg Per-Person Cost
                </p>
                <p className="text-xl sm:text-2xl font-bold text-slate-950 dark:text-white font-display tracking-tight tabular-nums mt-1.5 truncate">
                  {formatAmount(analytics.avgPerPersonCost, trip.currency)}
                </p>
                <p className="text-[11px] sm:text-xs text-slate-500/90 dark:text-slate-400 mt-2 tabular-nums truncate">
                  {analytics.activeLeadsCount} leads ·{' '}
                  {analytics.defaultTotalTravellers} heads
                </p>
              </div>

              <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] p-4 sm:p-5 min-w-0 flex flex-col justify-between">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                  Pool Cash Left
                </p>
                <p
                  className={`text-xl sm:text-2xl font-bold font-display tracking-tight tabular-nums mt-1.5 truncate ${
                    round2(analytics.remainingPoolCash) < 0
                      ? 'text-rose-700 dark:text-rose-400'
                      : 'text-teal-700 dark:text-teal-400'
                  }`}
                >
                  {formatAmount(analytics.remainingPoolCash, trip.currency)}
                </p>
                <p className="text-[11px] sm:text-xs text-slate-500/90 dark:text-slate-400 mt-2 tabular-nums truncate">
                  {formatAmount(analytics.totalPoolCollected, trip.currency)} in ·{' '}
                  {formatAmount(analytics.paidFromPool, trip.currency)} out
                </p>
              </div>

              <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] p-4 sm:p-5 min-w-0 flex flex-col justify-between">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                  Unsettled Transfers
                </p>
                <p className="text-xl sm:text-2xl font-bold text-slate-950 dark:text-white font-display tracking-tight tabular-nums mt-1.5 truncate">
                  {formatAmount(analytics.remainingUnsettledTransfers, trip.currency)}
                </p>
                <p className="text-[11px] sm:text-xs text-slate-500/90 dark:text-slate-400 mt-2 tabular-nums truncate">
                  {analytics.pendingTransfers.length} pending ·{' '}
                  {formatAmount(analytics.totalSettledSoFar, trip.currency)} paid
                </p>
              </div>
            </div>
          </section>

          {/* Main Content Split: Member Statuses + Settlement Plan */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* All-Member Status Cards */}
            <section className="lg:col-span-7 space-y-3.5">
              <div className="flex items-end justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
                    All-Member Balances
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Tap any family lead to inspect their personal ledger
                  </p>
                </div>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                  {analytics.activeLeadsCount} leads
                </span>
              </div>

              {trip.expenses.length === 0 && trip.poolDeposits.length === 0 && (
                <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-7 text-center space-y-3">
                  <div className="w-11 h-11 rounded-2xl bg-teal-50 dark:bg-teal-500/15 border border-transparent dark:border-teal-400/20 text-teal-700 dark:text-teal-300 flex items-center justify-center mx-auto">
                    <Wallet className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="font-display text-base font-bold text-slate-950 dark:text-white">
                      Ready for your first expense or pool deposit
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
                      Log bills as you travel and balances will calculate live for every family.
                    </p>
                  </div>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={onQuickAddExpense}
                      className="min-h-[44px] px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-semibold transition-colors"
                    >
                      Add First Expense
                    </button>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {analytics.memberSummaries.map((ms) => {
                  const statusColor =
                    ms.liveStatusType === 'receive'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : ms.liveStatusType === 'due'
                        ? 'text-rose-700 dark:text-rose-400'
                        : 'text-slate-500 dark:text-slate-400';

                  const StatusIcon =
                    ms.liveStatusType === 'receive'
                      ? ArrowDownLeft
                      : ms.liveStatusType === 'due'
                        ? ArrowUpRight
                        : CheckCircle2;

                  const statusText =
                    ms.liveStatusType === 'receive'
                      ? 'To Receive'
                      : ms.liveStatusType === 'due'
                        ? 'Due to Pay'
                        : 'Settled';

                  return (
                    <button
                      key={ms.member.id}
                      type="button"
                      data-press="subtle"
                      onClick={() => onSelectMemberView(ms.member.id)}
                      className="text-left bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] hover:border-teal-600/60 dark:hover:border-teal-400/40 dark:hover:bg-[#172030] hover:-translate-y-[1px] p-4 sm:p-5 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 dark:focus-visible:ring-teal-400"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="font-display text-base font-bold text-slate-950 dark:text-white truncate">
                            {ms.member.name}
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                            {ms.member.defaultHeadcount}{' '}
                            {ms.member.defaultHeadcount === 1 ? 'head' : 'heads'}
                          </p>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap shrink-0 ${statusColor}`}
                        >
                          <StatusIcon className="w-3.5 h-3.5 shrink-0" />
                          <span>{statusText}</span>
                        </span>
                      </div>

                      <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-white/[0.07] grid grid-cols-3 gap-2 text-xs">
                        <div>
                          <span className="block text-[11px] text-slate-400 dark:text-slate-500">
                            Total Paid
                          </span>
                          <span className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums mt-0.5 block">
                            {formatAmount(ms.totalPaid, trip.currency)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[11px] text-slate-400 dark:text-slate-500">
                            Share
                          </span>
                          <span className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums mt-0.5 block">
                            {formatAmount(ms.actualFamilyShare, trip.currency)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="block text-[11px] text-slate-400 dark:text-slate-500">
                            Net Balance
                          </span>
                          <span
                            className={`font-bold font-display tabular-nums mt-0.5 block ${statusColor}`}
                          >
                            {formatAmount(ms.remainingBalance, trip.currency, true)}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Interactive Who-Pays-Whom Settlement Plan + Category Spend */}
            <div className="lg:col-span-5 space-y-6">
              <section className="space-y-3.5">
                <div className="flex items-end justify-between gap-2">
                  <div>
                    <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
                      Who-Pays-Whom Plan
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Minimum transfers to settle all balances
                    </p>
                  </div>
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                    {analytics.pendingTransfers.length} pending
                  </span>
                </div>

                <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] divide-y divide-slate-100 dark:divide-white/[0.06] overflow-hidden">
                  {analytics.pendingTransfers.length === 0 &&
                  analytics.settledTransferItems.length === 0 ? (
                    <div className="p-6 text-center">
                      <CheckCircle2 className="w-7 h-7 text-teal-600 dark:text-teal-400 mx-auto mb-2" />
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        All balances are settled
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        No transfers needed right now.
                      </p>
                    </div>
                  ) : (
                    <>
                      {analytics.pendingTransfers.map((t) => {
                        const receiver = memberById.get(t.toId);
                        const isCurrentPayer = Boolean(
                          currentMemberId && t.fromId === currentMemberId,
                        );
                        const hasUpi = Boolean(
                          isCurrentPayer && canShowUpiLinks && receiver?.upiId,
                        );
                        return (
                          <div
                            key={t.key}
                            className="p-4 hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors flex flex-col gap-2.5"
                          >
                            <div className="flex items-center justify-between gap-3">
                              <div className="min-w-0 space-y-1">
                                <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-950 dark:text-white flex-wrap">
                                  <span className="truncate">{t.fromName}</span>
                                  <ArrowRight className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                                  <span className="truncate">{t.toName}</span>
                                </div>
                                <div className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300 font-medium">
                                  <Clock className="w-3.5 h-3.5 shrink-0" />
                                  <span>
                                    {readOnly ? 'Pending' : 'Pending · Mark paid after transfer'}
                                  </span>
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <span className="block text-base font-bold font-display tabular-nums text-slate-950 dark:text-white">
                                  {formatAmount(t.amount, trip.currency)}
                                </span>
                              </div>
                            </div>
                            {(hasUpi || !readOnly) && (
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
                                    onClick={() => openSettleSheet(t)}
                                    className="min-h-[36px] px-3.5 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                                  >
                                    <UserCheck className="w-3.5 h-3.5 shrink-0" />
                                    <span>Mark Paid</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {analytics.settledTransferItems.map((t) => (
                        <div
                          key={t.key}
                          className="p-4 bg-slate-50/70 dark:bg-white/[0.02] flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-200 flex-wrap">
                              <span className="truncate">{t.fromName}</span>
                              <ArrowRight className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              <span className="truncate">{t.toName}</span>
                            </div>
                            <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                              Paid / Settled · {t.settledRecord?.paymentMode} ·{' '}
                              {t.settledRecord?.datePaid}
                              {t.settledRecord?.remarks
                                ? ` · ${t.settledRecord.remarks}`
                                : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-sm font-bold font-display tabular-nums text-emerald-700 dark:text-emerald-400">
                              {formatAmount(t.amount, trip.currency)}
                            </span>
                            {!readOnly && t.settledRecord && (
                              <button
                                type="button"
                                onClick={() => {
                                  void Promise.resolve(
                                    onRemoveSettledTransfer(t.settledRecord!.id),
                                  ).catch(() => {});
                                }}
                                aria-label="Undo settled transfer"
                                title="Undo settled transfer"
                                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:text-rose-400 dark:hover:bg-rose-500/15 transition-colors"
                              >
                                <Undo2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              </section>

              {/* Category Breakdown */}
              {activeCategories.length > 0 && (
                <section className="space-y-3.5">
                  <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
                    Spending by Category
                  </h2>
                  <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-5 space-y-3.5">
                    {activeCategories
                      .slice()
                      .sort((a, b) => b.totalSpent - a.totalSpent)
                      .map((cs) => (
                        <div key={cs.category} className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-slate-800 dark:text-slate-200 truncate pr-2">
                              {cs.category}
                            </span>
                            <span className="font-semibold text-slate-950 dark:text-white tabular-nums shrink-0">
                              {formatAmount(cs.totalSpent, trip.currency)} ·{' '}
                              {(cs.percentOfTotal * 100).toFixed(1)}%
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-slate-100 dark:bg-white/[0.07] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-teal-600 dark:bg-teal-400 transition-[width] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                              style={{
                                width: `${Math.min(100, Math.max(2, cs.percentOfTotal * 100))}%`,
                              }}
                            />
                          </div>
                        </div>
                      ))}
                  </div>
                </section>
              )}
            </div>
          </div>
          </>
        )}
      </div>

      {/* Mark Transfer Paid Bottom Sheet */}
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
            className="w-full min-h-[48px] rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            {savingSettle ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <UserCheck className="w-4 h-4" />
            )}
            <span>{savingSettle ? 'Saving...' : 'Mark Paid / Settled'}</span>
          </button>
        }
      >
        <form
          id="settle-transfer-form"
          noValidate
          onSubmit={handleConfirmSettle}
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
              htmlFor="settle-amt"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Amount Paid ({trip.currency})
            </label>
            <input
              id="settle-amt"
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
                  className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold border transition-colors text-center ${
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
              htmlFor="settle-date"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Date Paid
            </label>
            <input
              id="settle-date"
              type="date"
              required
              value={settleDate}
              onChange={(e) => setSettleDate(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-700/20 dark:focus:ring-teal-400/25 focus:border-teal-700 dark:focus:border-teal-400"
            />
          </div>

          <div>
            <label
              htmlFor="settle-ref"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Remarks / UPI Ref
            </label>
            <input
              id="settle-ref"
              type="text"
              autoComplete="off"
              value={settleRemarks}
              onChange={(e) => setSettleRemarks(e.target.value)}
              placeholder="e.g., GPay Ref 412988..."
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-700/20 dark:focus:ring-teal-400/25 focus:border-teal-700 dark:focus:border-teal-400"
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
