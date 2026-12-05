import React, { useState } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Clock,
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
import { BottomSheet } from './BottomSheet';
import { CombinedReportView } from './CombinedReportView';

interface CreatorOverviewTabProps {
  trip: TripState;
  analytics: TripAnalytics;
  onAddSettledTransfer: (record: SettledTransfer) => void;
  onRemoveSettledTransfer: (id: string) => void;
  onSelectMemberView: (memberId: string) => void;
  onQuickAddExpense: () => void;
}

export const CreatorOverviewTab: React.FC<CreatorOverviewTabProps> = ({
  trip,
  analytics,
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

  const openSettleSheet = (transfer: PlannedTransfer) => {
    setSettlingTransfer(transfer);
    setSettleAmount(String(round2(transfer.amount)));
    setSettleMode(PAYMENT_MODES[0]);
    setSettleDate(todayISO());
    setSettleRemarks('');
  };

  const handleConfirmSettle = (e: React.FormEvent) => {
    e.preventDefault();
    if (!settlingTransfer) return;
    const parsedAmt = round2(Number(settleAmount));
    if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) return;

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

  const activeCategories = analytics.categorySummaries.filter(
    (c) => c.totalSpent > 0,
  );

  return (
    <div className="space-y-6">
      {/* Mode Switch: Live Dashboard vs Combined Report of All */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/75 rounded-xl w-full sm:w-fit">
        <button
          type="button"
          onClick={() => setViewMode('dashboard')}
          className={`flex-1 sm:flex-none min-h-[40px] px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
            viewMode === 'dashboard'
              ? 'bg-white text-slate-950 shadow-xs'
              : 'text-slate-600 hover:text-slate-950'
          }`}
        >
          Live Dashboard
        </button>
        <button
          type="button"
          onClick={() => setViewMode('combined')}
          className={`flex-1 sm:flex-none min-h-[40px] px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
            viewMode === 'combined'
              ? 'bg-white text-slate-950 shadow-xs'
              : 'text-slate-600 hover:text-slate-950'
          }`}
        >
          Combined Report of All
        </button>
      </div>

      {viewMode === 'combined' ? (
        <CombinedReportView trip={trip} analytics={analytics} />
      ) : (
        <>
          {/* 4-Column Financial Summary Strip (with dominant dark anchor on Total Spend) */}
          <section aria-label="Trip summary metrics">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-slate-900 text-white rounded-2xl p-4 sm:p-5 min-w-0 flex flex-col justify-between">
                <p className="text-xs font-medium text-slate-300 truncate">
                  Total Trip Expense
                </p>
                <p className="text-xl sm:text-2xl font-bold font-display tabular-nums mt-1.5 truncate">
                  {formatAmount(analytics.totalTripExpense, trip.currency)}
                </p>
                <p className="text-[11px] sm:text-xs text-slate-300 mt-2 tabular-nums truncate">
                  {trip.expenses.length}{' '}
                  {trip.expenses.length === 1 ? 'bill' : 'bills'} ·{' '}
                  {formatAmount(analytics.directOutOfPocket, trip.currency)} direct
                </p>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 min-w-0 flex flex-col justify-between">
                <p className="text-xs font-medium text-slate-500 truncate">
                  Avg Per-Person Cost
                </p>
                <p className="text-xl sm:text-2xl font-bold text-slate-950 font-display tabular-nums mt-1.5 truncate">
                  {formatAmount(analytics.avgPerPersonCost, trip.currency)}
                </p>
                <p className="text-[11px] sm:text-xs text-slate-500 mt-2 tabular-nums truncate">
                  {analytics.activeLeadsCount} leads ·{' '}
                  {analytics.defaultTotalTravellers} heads
                </p>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 min-w-0 flex flex-col justify-between">
                <p className="text-xs font-medium text-slate-500 truncate">
                  Pool Cash Left
                </p>
                <p
                  className={`text-xl sm:text-2xl font-bold font-display tabular-nums mt-1.5 truncate ${
                    round2(analytics.remainingPoolCash) < 0
                      ? 'text-rose-700'
                      : 'text-teal-700'
                  }`}
                >
                  {formatAmount(analytics.remainingPoolCash, trip.currency)}
                </p>
                <p className="text-[11px] sm:text-xs text-slate-500 mt-2 tabular-nums truncate">
                  {formatAmount(analytics.totalPoolCollected, trip.currency)} in ·{' '}
                  {formatAmount(analytics.paidFromPool, trip.currency)} out
                </p>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 min-w-0 flex flex-col justify-between">
                <p className="text-xs font-medium text-slate-500 truncate">
                  Unsettled Transfers
                </p>
                <p className="text-xl sm:text-2xl font-bold text-slate-950 font-display tabular-nums mt-1.5 truncate">
                  {formatAmount(analytics.remainingUnsettledTransfers, trip.currency)}
                </p>
                <p className="text-[11px] sm:text-xs text-slate-500 mt-2 tabular-nums truncate">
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
                  <h2 className="font-display text-lg font-bold text-slate-950">
                    All-Member Balances
                  </h2>
                  <p className="text-xs text-slate-500">
                    Tap any family lead to inspect their personal ledger
                  </p>
                </div>
                <span className="text-xs font-medium text-slate-500 tabular-nums">
                  {analytics.activeLeadsCount} leads
                </span>
              </div>

              {trip.expenses.length === 0 && trip.poolDeposits.length === 0 && (
                <div className="bg-white rounded-2xl border border-slate-200/90 p-7 text-center space-y-3">
                  <div className="w-11 h-11 rounded-2xl bg-teal-50 text-teal-700 flex items-center justify-center mx-auto">
                    <Wallet className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="font-display text-base font-bold text-slate-950">
                      Ready for your first expense or pool deposit
                    </p>
                    <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                      Log bills as you travel and balances will calculate live for every family.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onQuickAddExpense}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors"
                  >
                    Add First Expense
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {analytics.memberSummaries.map((ms) => {
                  const statusColor =
                    ms.liveStatusType === 'receive'
                      ? 'text-emerald-700'
                      : ms.liveStatusType === 'due'
                        ? 'text-rose-700'
                        : 'text-slate-500';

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
                      onClick={() => onSelectMemberView(ms.member.id)}
                      className="text-left bg-white rounded-2xl border border-slate-200/90 hover:border-teal-600/60 p-4 sm:p-5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="font-display text-base font-bold text-slate-950 truncate">
                            {ms.member.name}
                          </h3>
                          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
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

                      <div className="mt-4 pt-3.5 border-t border-slate-100 grid grid-cols-3 gap-2 text-xs">
                        <div>
                          <span className="block text-[11px] text-slate-400">
                            Total Paid
                          </span>
                          <span className="font-semibold text-slate-800 tabular-nums mt-0.5 block">
                            {formatAmount(ms.totalPaid, trip.currency)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[11px] text-slate-400">
                            Share
                          </span>
                          <span className="font-semibold text-slate-800 tabular-nums mt-0.5 block">
                            {formatAmount(ms.actualFamilyShare, trip.currency)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="block text-[11px] text-slate-400">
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
                    <h2 className="font-display text-lg font-bold text-slate-950">
                      Who-Pays-Whom Plan
                    </h2>
                    <p className="text-xs text-slate-500">
                      Minimum transfers to settle all balances
                    </p>
                  </div>
                  <span className="text-xs font-medium text-slate-500 tabular-nums">
                    {analytics.pendingTransfers.length} pending
                  </span>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200/90 divide-y divide-slate-100 overflow-hidden">
                  {analytics.pendingTransfers.length === 0 &&
                  analytics.settledTransferItems.length === 0 ? (
                    <div className="p-6 text-center">
                      <CheckCircle2 className="w-7 h-7 text-teal-600 mx-auto mb-2" />
                      <p className="text-sm font-semibold text-slate-900">
                        All balances are settled
                      </p>
                      <p className="text-xs text-slate-500 mt-1">
                        No transfers needed right now.
                      </p>
                    </div>
                  ) : (
                    <>
                      {analytics.pendingTransfers.map((t) => (
                        <button
                          key={t.key}
                          type="button"
                          onClick={() => openSettleSheet(t)}
                          className="w-full text-left p-4 hover:bg-slate-50 active:bg-slate-100/70 transition-colors flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-950 flex-wrap">
                              <span className="truncate">{t.fromName}</span>
                              <ArrowRight className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                              <span className="truncate">{t.toName}</span>
                            </div>
                            <div className="flex items-center gap-1.5 text-xs text-amber-700 font-medium">
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                              <span>Pending · Tap to record payment</span>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <span className="block text-base font-bold font-display tabular-nums text-slate-950">
                              {formatAmount(t.amount, trip.currency)}
                            </span>
                          </div>
                        </button>
                      ))}

                      {analytics.settledTransferItems.map((t) => (
                        <div
                          key={t.key}
                          className="p-4 bg-slate-50/70 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-1.5 text-sm font-medium text-slate-700 flex-wrap">
                              <span className="truncate">{t.fromName}</span>
                              <ArrowRight className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              <span className="truncate">{t.toName}</span>
                            </div>
                            <p className="text-xs text-emerald-700 font-medium">
                              Paid / Settled · {t.settledRecord?.paymentMode} ·{' '}
                              {t.settledRecord?.datePaid}
                              {t.settledRecord?.remarks
                                ? ` · ${t.settledRecord.remarks}`
                                : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-sm font-bold font-display tabular-nums text-emerald-700">
                              {formatAmount(t.amount, trip.currency)}
                            </span>
                            {t.settledRecord && (
                              <button
                                type="button"
                                onClick={() =>
                                  onRemoveSettledTransfer(t.settledRecord!.id)
                                }
                                aria-label="Undo settled transfer"
                                title="Undo settled transfer"
                                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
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
                  <h2 className="font-display text-lg font-bold text-slate-950">
                    Spending by Category
                  </h2>
                  <div className="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-3.5">
                    {activeCategories
                      .slice()
                      .sort((a, b) => b.totalSpent - a.totalSpent)
                      .map((cs) => (
                        <div key={cs.category} className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-slate-800 truncate pr-2">
                              {cs.category}
                            </span>
                            <span className="font-semibold text-slate-950 tabular-nums shrink-0">
                              {formatAmount(cs.totalSpent, trip.currency)} ·{' '}
                              {(cs.percentOfTotal * 100).toFixed(1)}%
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-teal-600"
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

      {/* Mark Transfer Paid Bottom Sheet */}
      <BottomSheet
        open={Boolean(settlingTransfer)}
        onClose={() => setSettlingTransfer(null)}
        title="Record Settlement Payment"
        subtitle={
          settlingTransfer
            ? `${settlingTransfer.fromName} → ${settlingTransfer.toName}`
            : ''
        }
        footer={
          <button
            type="submit"
            form="settle-transfer-form"
            className="w-full min-h-[48px] rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            <UserCheck className="w-4 h-4" />
            <span>Mark Paid / Settled</span>
          </button>
        }
      >
        <form
          id="settle-transfer-form"
          onSubmit={handleConfirmSettle}
          autoComplete="off"
          className="space-y-4"
        >
          <div>
            <label
              htmlFor="settle-amt"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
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
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-base font-display font-semibold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
            />
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 mb-1.5">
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
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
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
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Date Paid
            </label>
            <input
              id="settle-date"
              type="date"
              required
              value={settleDate}
              onChange={(e) => setSettleDate(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
            />
          </div>

          <div>
            <label
              htmlFor="settle-ref"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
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
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
            />
          </div>
        </form>
      </BottomSheet>
    </div>
  );
};
