import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  MessageSquarePlus,
  Share2,
} from 'lucide-react';
import { TripAnalytics, TripState } from '../types/trip';
import { formatAmount, round2 } from '../utils/calculations';
import { BrandLogo } from './BrandLogo';
import { CountUpAmount } from './CountUpAmount';

const OFFICIAL_SITE_URL = 'https://tripledger.trip-portal.workers.dev/';
const FEEDBACK_FORM_URL = 'https://forms.gle/Nnpv5G4ggEgiDK4Z9';

interface CombinedReportViewProps {
  trip: TripState;
  analytics: TripAnalytics;
}

export const CombinedReportView: React.FC<CombinedReportViewProps> = ({
  trip,
  analytics,
}) => {
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [sharingPdf, setSharingPdf] = useState(false);

  const memberNameById = useMemo(() => {
    const map: Record<string, string> = { 'Common Pool': 'Common Pool' };
    for (const m of trip.members) map[m.id] = m.name;
    return map;
  }, [trip.members]);

  const totals = useMemo(() => {
    return analytics.memberSummaries.reduce(
      (acc, m) => ({
        heads: acc.heads + m.member.defaultHeadcount,
        pool: acc.pool + m.poolContribution,
        direct: acc.direct + m.directExpensePaid,
        paid: acc.paid + m.totalPaid,
        share: acc.share + m.actualFamilyShare,
        initial: acc.initial + m.initialNetBalance,
        settled: acc.settled + m.settledViaTransfers,
        remaining: acc.remaining + m.remainingBalance,
      }),
      {
        heads: 0,
        pool: 0,
        direct: 0,
        paid: 0,
        share: 0,
        initial: 0,
        settled: 0,
        remaining: 0,
      },
    );
  }, [analytics.memberSummaries]);

  const sortedExpenses = useMemo(
    () =>
      analytics.expensesComputed
        .slice()
        .sort((a, b) => b.expense.date.localeCompare(a.expense.date)),
    [analytics.expensesComputed],
  );

  const sortedDeposits = useMemo(
    () => trip.poolDeposits.slice().sort((a, b) => b.date.localeCompare(a.date)),
    [trip.poolDeposits],
  );

  const handleCopySummary = async () => {
    const activeCats = analytics.categorySummaries
      .filter((c) => c.totalSpent > 0)
      .slice()
      .sort((a, b) => b.totalSpent - a.totalSpent);

    const lines: string[] = [
      `${trip.tripName} — Final Trip Report`,
      `Total Expense: ${formatAmount(analytics.totalTripExpense, trip.currency)} | Travellers: ${analytics.defaultTotalTravellers} | Avg/Person: ${formatAmount(analytics.avgPerPersonCost, trip.currency)}`,
      `Pool Collected: ${formatAmount(analytics.totalPoolCollected, trip.currency)} | Spent from Pool: ${formatAmount(analytics.paidFromPool, trip.currency)} | Pool Left: ${formatAmount(analytics.remainingPoolCash, trip.currency)}`,
      `Settled So Far: ${formatAmount(analytics.totalSettledSoFar, trip.currency)} | Remaining Unsettled: ${formatAmount(analytics.remainingUnsettledTransfers, trip.currency)}`,
      '',
      'Member Balances:',
      ...analytics.memberSummaries.map(
        (ms) =>
          `- ${ms.member.name} (${ms.member.defaultHeadcount} heads): Paid ${formatAmount(ms.totalPaid, trip.currency)}, Share ${formatAmount(ms.actualFamilyShare, trip.currency)}, Remaining ${formatAmount(ms.remainingBalance, trip.currency, true)} [${ms.liveStatusLabel}]`,
      ),
    ];

    if (activeCats.length > 0) {
      lines.push('', 'Category Breakdown:');
      for (const cs of activeCats) {
        lines.push(
          `- ${cs.category}: ${formatAmount(cs.totalSpent, trip.currency)} (${(cs.percentOfTotal * 100).toFixed(1)}%)`,
        );
      }
    }

    if (analytics.pendingTransfers.length > 0) {
      lines.push('', 'Pending Transfers:');
      for (const t of analytics.pendingTransfers) {
        lines.push(
          `- ${t.fromName} -> ${t.toName}: ${formatAmount(t.amount, trip.currency)}`,
        );
      }
    }

    if (analytics.settledTransferItems.length > 0) {
      lines.push('', 'Settled Transfers:');
      for (const t of analytics.settledTransferItems) {
        lines.push(
          `- ${t.fromName} -> ${t.toName}: ${formatAmount(t.amount, trip.currency)} (Paid ${t.settledRecord?.datePaid ?? ''})`,
        );
      }
    }

    if (sortedExpenses.length > 0) {
      lines.push('', `Expenses (${sortedExpenses.length}):`);
      for (const { expense, totalHeads } of sortedExpenses) {
        const label = expense.description
          ? `${expense.description} (${expense.category})`
          : expense.category;
        lines.push(
          `- ${expense.date} | ${label} | Paid by ${memberNameById[expense.paidBy] ?? 'Common Pool'} | ${totalHeads}h | ${formatAmount(expense.amount, trip.currency)}`,
        );
      }
    }

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // Clipboard fallback ignored if blocked
    }
  };

  const handleDownloadPdf = async (mode: 'download' | 'share' = 'download') => {
    if (mode === 'share') setSharingPdf(true);
    else setDownloadingPdf(true);
    try {
      const { exportTripPdf } = await import('../utils/pdfReport');
      await exportTripPdf(trip, analytics, mode);
    } catch {
      // Ignore native share cancel
    } finally {
      setDownloadingPdf(false);
      setSharingPdf(false);
    }
  };

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const { exportTripExcel } = await import('../utils/excelWorkbook');
      await exportTripExcel(trip, 'download');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Combined Report Header & Actions */}
      <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-5 sm:px-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg sm:text-xl font-bold text-slate-950 dark:text-white">
            Combined Report of All
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Consolidated ledger for {trip.tripName} · {analytics.activeLeadsCount}{' '}
            leads · {analytics.defaultTotalTravellers} total travellers
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto">
          <button
            type="button"
            onClick={handleCopySummary}
            className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-white/[0.10] bg-white dark:bg-[#192231] hover:bg-slate-50 dark:hover:bg-[#202B3D] text-slate-700 dark:text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            {copied ? (
              <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <Copy className="w-4 h-4 text-slate-500 dark:text-slate-300 shrink-0" />
            )}
            <span>{copied ? 'Copied' : 'Copy Summary'}</span>
          </button>

          <button
            type="button"
            disabled={downloadingPdf || sharingPdf}
            onClick={() => handleDownloadPdf('download')}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <FileText className="w-4 h-4 shrink-0" />
            <span>{downloadingPdf ? 'Generating...' : 'Final Report PDF'}</span>
          </button>

          <button
            type="button"
            disabled={downloadingPdf || sharingPdf}
            onClick={() => handleDownloadPdf('share')}
            className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-white/[0.10] bg-slate-50 dark:bg-[#192231] hover:bg-slate-100 dark:hover:bg-[#202B3D] disabled:opacity-50 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Share2 className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <span>{sharingPdf ? 'Preparing...' : 'Share PDF'}</span>
          </button>

          <button
            type="button"
            disabled={downloading}
            onClick={handleDownload}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-[#1E293B] dark:hover:bg-[#28354A] dark:border dark:border-white/[0.10] disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>{downloading ? 'Exporting...' : 'Excel (.xlsx)'}</span>
          </button>
        </div>
      </div>

      {/* Section 1: Consolidated KPIs */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="dark-aura-card text-white rounded-2xl p-4">
          <span className="block text-[11px] font-medium text-teal-100/75">
            Total Trip Spend
          </span>
          <span className="block text-base sm:text-lg font-bold font-display tracking-tight tabular-nums mt-1">
            <CountUpAmount
              value={analytics.totalTripExpense}
              currency={trip.currency}
            />
          </span>
        </div>
        <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] p-4">
          <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Avg / Person
          </span>
          <span className="block text-base sm:text-lg font-bold font-display tracking-tight tabular-nums text-slate-950 dark:text-white mt-1">
            {formatAmount(analytics.avgPerPersonCost, trip.currency)}
          </span>
        </div>
        <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] p-4">
          <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Pool Collected
          </span>
          <span className="block text-base sm:text-lg font-bold font-display tracking-tight tabular-nums text-slate-950 dark:text-white mt-1">
            {formatAmount(analytics.totalPoolCollected, trip.currency)}
          </span>
        </div>
        <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] p-4">
          <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Pool Cash Left
          </span>
          <span
            className={`block text-base sm:text-lg font-bold font-display tracking-tight tabular-nums mt-1 ${
              round2(analytics.remainingPoolCash) < 0
                ? 'text-rose-700 dark:text-rose-400'
                : 'text-teal-700 dark:text-teal-400'
            }`}
          >
            {formatAmount(analytics.remainingPoolCash, trip.currency)}
          </span>
        </div>
        <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] p-4">
          <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Settled So Far
          </span>
          <span className="block text-base sm:text-lg font-bold font-display tracking-tight tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
            {formatAmount(analytics.totalSettledSoFar, trip.currency)}
          </span>
        </div>
        <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] p-4">
          <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Unsettled Left
          </span>
          <span className="block text-base sm:text-lg font-bold font-display tracking-tight tabular-nums text-slate-950 dark:text-white mt-1">
            {formatAmount(analytics.remainingUnsettledTransfers, trip.currency)}
          </span>
        </div>
      </section>

      {/* Section 2: Member-Wise Combined Ledger */}
      <section className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-white/[0.07] flex items-center justify-between">
          <h3 className="font-display text-base font-bold text-slate-950 dark:text-white">
            All Members — Paid, Share &amp; Live Balance
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {analytics.memberSummaries.length} leads
          </span>
        </div>

        {/* Mobile Native Cards (< md) */}
        <div className="md:hidden divide-y divide-slate-100 dark:divide-white/[0.06]">
          {analytics.memberSummaries.map((ms) => {
            const statusClass =
              ms.liveStatusType === 'receive'
                ? 'text-emerald-700 dark:text-emerald-400'
                : ms.liveStatusType === 'due'
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-slate-600 dark:text-slate-400';

            return (
              <div key={ms.member.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-950 dark:text-white truncate">
                      {ms.slotIndex}. {ms.member.name}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {ms.member.defaultHeadcount} heads · Pool{' '}
                      {formatAmount(ms.poolContribution, trip.currency)} · Direct{' '}
                      {formatAmount(ms.directExpensePaid, trip.currency)}
                    </p>
                  </div>
                  <span
                    className={`text-xs font-bold font-display tabular-nums shrink-0 ${statusClass}`}
                  >
                    {formatAmount(ms.remainingBalance, trip.currency, true)}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-[11px] pt-2 border-t border-slate-100 dark:border-white/[0.06]">
                  <div>
                    <span className="block text-slate-400 dark:text-slate-500">
                      Total Paid
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatAmount(ms.totalPaid, trip.currency)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-slate-400 dark:text-slate-500">
                      Actual Share
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatAmount(ms.actualFamilyShare, trip.currency)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="block text-slate-400 dark:text-slate-500">
                      Status
                    </span>
                    <span className={`font-semibold tabular-nums ${statusClass}`}>
                      {ms.liveStatusType === 'receive'
                        ? 'To Receive'
                        : ms.liveStatusType === 'due'
                          ? 'Due'
                          : 'Settled'}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Desktop Full Table (>= md) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50/90 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-white/[0.07]">
                <th className="py-3 px-3.5 font-semibold whitespace-nowrap">Sr.</th>
                <th className="py-3 px-3.5 font-semibold whitespace-nowrap">
                  Family Lead
                </th>
                <th className="py-3 px-3.5 font-semibold text-right whitespace-nowrap">
                  Heads
                </th>
                <th className="py-3 px-3.5 font-semibold text-right whitespace-nowrap">
                  Pool Paid
                </th>
                <th className="py-3 px-3.5 font-semibold text-right whitespace-nowrap">
                  Direct Paid
                </th>
                <th className="py-3 px-3.5 font-semibold text-right whitespace-nowrap">
                  Total Paid
                </th>
                <th className="py-3 px-3.5 font-semibold text-right whitespace-nowrap">
                  Actual Share
                </th>
                <th className="py-3 px-3.5 font-semibold text-right whitespace-nowrap">
                  Settled
                </th>
                <th className="py-3 px-3.5 font-semibold text-right whitespace-nowrap">
                  Remaining
                </th>
                <th className="py-3 px-3.5 font-semibold whitespace-nowrap">
                  Status
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.05]">
              {analytics.memberSummaries.map((ms) => {
                const statusClass =
                  ms.liveStatusType === 'receive'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : ms.liveStatusType === 'due'
                      ? 'text-rose-700 dark:text-rose-400'
                      : 'text-slate-600 dark:text-slate-400';

                return (
                  <tr
                    key={ms.member.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-white/[0.03]"
                  >
                    <td className="py-3 px-3.5 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {ms.slotIndex}
                    </td>
                    <td className="py-3 px-3.5 font-semibold text-slate-950 dark:text-white whitespace-nowrap">
                      {ms.member.name}
                    </td>
                    <td className="py-3 px-3.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {ms.member.defaultHeadcount}
                    </td>
                    <td className="py-3 px-3.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {formatAmount(ms.poolContribution, trip.currency)}
                    </td>
                    <td className="py-3 px-3.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {formatAmount(ms.directExpensePaid, trip.currency)}
                    </td>
                    <td className="py-3 px-3.5 text-right font-mono font-semibold tabular-nums text-slate-950 dark:text-white">
                      {formatAmount(ms.totalPaid, trip.currency)}
                    </td>
                    <td className="py-3 px-3.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {formatAmount(ms.actualFamilyShare, trip.currency)}
                    </td>
                    <td className="py-3 px-3.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {formatAmount(ms.settledViaTransfers, trip.currency, true)}
                    </td>
                    <td
                      className={`py-3 px-3.5 text-right font-mono font-bold tabular-nums ${statusClass}`}
                    >
                      {formatAmount(ms.remainingBalance, trip.currency, true)}
                    </td>
                    <td
                      className={`py-3 px-3.5 font-semibold whitespace-nowrap tabular-nums ${statusClass}`}
                    >
                      {ms.liveStatusLabel}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-slate-50 dark:bg-white/[0.04] border-t border-slate-200 dark:border-white/[0.08] font-bold text-slate-950 dark:text-white">
                <td className="py-3 px-3.5" colSpan={2}>
                  Total
                </td>
                <td className="py-3 px-3.5 text-right font-mono tabular-nums">
                  {totals.heads}
                </td>
                <td className="py-3 px-3.5 text-right font-mono tabular-nums">
                  {formatAmount(totals.pool, trip.currency)}
                </td>
                <td className="py-3 px-3.5 text-right font-mono tabular-nums">
                  {formatAmount(totals.direct, trip.currency)}
                </td>
                <td className="py-3 px-3.5 text-right font-mono tabular-nums">
                  {formatAmount(totals.paid, trip.currency)}
                </td>
                <td className="py-3 px-3.5 text-right font-mono tabular-nums">
                  {formatAmount(totals.share, trip.currency)}
                </td>
                <td className="py-3 px-3.5 text-right font-mono tabular-nums">
                  {formatAmount(totals.settled, trip.currency, true)}
                </td>
                <td className="py-3 px-3.5 text-right font-mono tabular-nums">
                  {formatAmount(totals.remaining, trip.currency, true)}
                </td>
                <td className="py-3 px-3.5" />
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {/* Section 3 & 4: Category Breakdown + Settlement Plan */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <section className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-white/[0.07]">
            <h3 className="font-display text-base font-bold text-slate-950 dark:text-white">
              Category Breakdown
            </h3>
          </div>

          {/* Mobile Cards (< md) */}
          <div className="md:hidden divide-y divide-slate-100 dark:divide-white/[0.06]">
            {analytics.categorySummaries.every((c) => c.totalSpent === 0) ? (
              <p className="py-6 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
                No expenses recorded yet.
              </p>
            ) : (
              analytics.categorySummaries
                .filter((c) => c.totalSpent > 0)
                .sort((a, b) => b.totalSpent - a.totalSpent)
                .map((cs) => (
                  <div
                    key={cs.category}
                    className="px-4 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-950 dark:text-white truncate">
                        {cs.category}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {formatAmount(cs.avgPerPerson, trip.currency)}/person ·{' '}
                        {(cs.percentOfTotal * 100).toFixed(1)}%
                      </p>
                    </div>
                    <span className="text-sm font-bold font-display tabular-nums text-slate-950 dark:text-white shrink-0">
                      {formatAmount(cs.totalSpent, trip.currency)}
                    </span>
                  </div>
                ))
            )}
          </div>

          {/* Desktop Table (>= md) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/90 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-white/[0.07]">
                  <th className="py-3 px-3.5 font-semibold">Category</th>
                  <th className="py-3 px-3.5 font-semibold text-right">
                    Total Spent
                  </th>
                  <th className="py-3 px-3.5 font-semibold text-right">
                    Avg / Person
                  </th>
                  <th className="py-3 px-3.5 font-semibold text-right">%</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.05]">
                {analytics.categorySummaries
                  .filter((c) => c.totalSpent > 0)
                  .sort((a, b) => b.totalSpent - a.totalSpent)
                  .map((cs) => (
                    <tr
                      key={cs.category}
                      className="hover:bg-slate-50/60 dark:hover:bg-white/[0.03]"
                    >
                      <td className="py-3 px-3.5 font-medium text-slate-950 dark:text-white">
                        {cs.category}
                      </td>
                      <td className="py-3 px-3.5 text-right font-mono font-semibold tabular-nums text-slate-950 dark:text-white">
                        {formatAmount(cs.totalSpent, trip.currency)}
                      </td>
                      <td className="py-3 px-3.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {formatAmount(cs.avgPerPerson, trip.currency)}
                      </td>
                      <td className="py-3 px-3.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {(cs.percentOfTotal * 100).toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                {analytics.categorySummaries.every((c) => c.totalSpent === 0) && (
                  <tr>
                    <td
                      colSpan={4}
                      className="py-6 px-3.5 text-center text-slate-500 dark:text-slate-400"
                    >
                      No expenses recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-white/[0.07]">
            <h3 className="font-display text-base font-bold text-slate-950 dark:text-white">
              Who-Pays-Whom Transfer Plan
            </h3>
          </div>

          {/* Mobile Cards (< md) */}
          <div className="md:hidden divide-y divide-slate-100 dark:divide-white/[0.06]">
            {analytics.allTransfers.length === 0 ? (
              <p className="py-6 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
                All balances are settled.
              </p>
            ) : (
              analytics.allTransfers.map((t) => (
                <div
                  key={t.key}
                  className="px-4 py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-950 dark:text-white truncate">
                      {t.fromName} &rarr; {t.toName}
                    </p>
                    <p
                      className={`text-[11px] font-semibold mt-0.5 ${
                        t.status === 'Paid / Settled'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {t.status}
                      {t.settledRecord?.datePaid
                        ? ` · ${t.settledRecord.datePaid}`
                        : ''}
                    </p>
                  </div>
                  <span className="text-sm font-bold font-display tabular-nums text-slate-950 dark:text-white shrink-0">
                    {formatAmount(t.amount, trip.currency)}
                  </span>
                </div>
              ))
            )}
          </div>

          {/* Desktop Table (>= md) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/90 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-white/[0.07]">
                  <th className="py-3 px-3.5 font-semibold">From</th>
                  <th className="py-3 px-3.5 font-semibold">To</th>
                  <th className="py-3 px-3.5 font-semibold text-right">
                    Amount
                  </th>
                  <th className="py-3 px-3.5 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.05]">
                {analytics.allTransfers.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="py-6 px-3.5 text-center text-slate-500 dark:text-slate-400"
                    >
                      All balances are settled.
                    </td>
                  </tr>
                ) : (
                  analytics.allTransfers.map((t) => (
                    <tr
                      key={t.key}
                      className="hover:bg-slate-50/60 dark:hover:bg-white/[0.03]"
                    >
                      <td className="py-3 px-3.5 font-medium text-slate-950 dark:text-white">
                        {t.fromName}
                      </td>
                      <td className="py-3 px-3.5 font-medium text-slate-950 dark:text-white">
                        {t.toName}
                      </td>
                      <td className="py-3 px-3.5 text-right font-mono font-semibold tabular-nums text-slate-950 dark:text-white">
                        {formatAmount(t.amount, trip.currency)}
                      </td>
                      <td
                        className={`py-3 px-3.5 font-semibold whitespace-nowrap ${
                          t.status === 'Paid / Settled'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {t.status}
                        {t.settledRecord?.datePaid
                          ? ` (${t.settledRecord.datePaid})`
                          : ''}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Section 5: Combined Expenses & Pool Deposits Log */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-white/[0.07] flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-slate-950 dark:text-white">
              All Expenses ({sortedExpenses.length})
            </h3>
            <span className="text-xs font-display font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
              {formatAmount(analytics.totalTripExpense, trip.currency)}
            </span>
          </div>

          {/* Mobile Cards (< md) */}
          <div className="md:hidden divide-y divide-slate-100 dark:divide-white/[0.06]">
            {sortedExpenses.length === 0 ? (
              <p className="py-6 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
                No expenses logged yet.
              </p>
            ) : (
              sortedExpenses.map(({ expense, totalHeads }) => (
                <div
                  key={expense.id}
                  className="px-4 py-3 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-950 dark:text-white truncate">
                      {expense.description || expense.category}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {expense.date} · {expense.category} ·{' '}
                      {memberNameById[expense.paidBy] ?? 'Common Pool'}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="block text-sm font-bold font-display tabular-nums text-slate-950 dark:text-white">
                      {formatAmount(expense.amount, trip.currency)}
                    </span>
                    <span className="block text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                      {totalHeads} heads
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Desktop Table (>= md) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/90 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-white/[0.07]">
                  <th className="py-3 px-3.5 font-semibold">Date</th>
                  <th className="py-3 px-3.5 font-semibold">Description</th>
                  <th className="py-3 px-3.5 font-semibold">Category</th>
                  <th className="py-3 px-3.5 font-semibold">Paid By</th>
                  <th className="py-3 px-3.5 font-semibold text-right">Heads</th>
                  <th className="py-3 px-3.5 font-semibold text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.05]">
                {sortedExpenses.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="py-6 px-3.5 text-center text-slate-500 dark:text-slate-400"
                    >
                      No expenses logged yet.
                    </td>
                  </tr>
                ) : (
                  sortedExpenses.map(({ expense, totalHeads }) => (
                    <tr
                      key={expense.id}
                      className="hover:bg-slate-50/60 dark:hover:bg-white/[0.03]"
                    >
                      <td className="py-3 px-3.5 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {expense.date}
                      </td>
                      <td className="py-3 px-3.5 font-medium text-slate-950 dark:text-white">
                        {expense.description || (
                          <span className="text-slate-400 dark:text-slate-500 font-normal">
                            {expense.category}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3.5 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {expense.category}
                      </td>
                      <td className="py-3 px-3.5 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {memberNameById[expense.paidBy] ?? 'Common Pool'}
                      </td>
                      <td className="py-3 px-3.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {totalHeads}
                      </td>
                      <td className="py-3 px-3.5 text-right font-mono font-semibold tabular-nums text-slate-950 dark:text-white">
                        {formatAmount(expense.amount, trip.currency)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="lg:col-span-5 bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-white/[0.07] flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-slate-950 dark:text-white">
              All Pool Deposits ({sortedDeposits.length})
            </h3>
            <span className="text-xs font-display font-semibold text-teal-700 dark:text-teal-400 tabular-nums">
              {formatAmount(analytics.totalPoolCollected, trip.currency)}
            </span>
          </div>

          {/* Mobile Cards (< md) */}
          <div className="md:hidden divide-y divide-slate-100 dark:divide-white/[0.06]">
            {sortedDeposits.length === 0 ? (
              <p className="py-6 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
                No pool deposits logged yet.
              </p>
            ) : (
              sortedDeposits.map((dep) => (
                <div
                  key={dep.id}
                  className="px-4 py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-950 dark:text-white truncate">
                      {memberNameById[dep.memberId] ?? 'Unknown'}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {dep.date} · {dep.paymentMode}
                    </p>
                  </div>
                  <span className="text-sm font-bold font-display tabular-nums text-teal-700 dark:text-teal-400 shrink-0">
                    +{formatAmount(dep.amount, trip.currency)}
                  </span>
                </div>
              ))
            )}
          </div>

          {/* Desktop Table (>= md) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/90 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-white/[0.07]">
                  <th className="py-3 px-3.5 font-semibold">Date</th>
                  <th className="py-3 px-3.5 font-semibold">Member</th>
                  <th className="py-3 px-3.5 font-semibold">Mode</th>
                  <th className="py-3 px-3.5 font-semibold text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.05]">
                {sortedDeposits.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="py-6 px-3.5 text-center text-slate-500 dark:text-slate-400"
                    >
                      No pool deposits logged yet.
                    </td>
                  </tr>
                ) : (
                  sortedDeposits.map((dep) => (
                    <tr
                      key={dep.id}
                      className="hover:bg-slate-50/60 dark:hover:bg-white/[0.03]"
                    >
                      <td className="py-3 px-3.5 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {dep.date}
                      </td>
                      <td className="py-3 px-3.5 font-medium text-slate-950 dark:text-white">
                        {memberNameById[dep.memberId] ?? 'Unknown'}
                      </td>
                      <td className="py-3 px-3.5 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {dep.paymentMode}
                      </td>
                      <td className="py-3 px-3.5 text-right font-mono font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                        {formatAmount(dep.amount, trip.currency)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Calm End Footer: Generated with TripLedger */}
      <footer className="rounded-2xl border border-slate-200/80 dark:border-white/[0.07] bg-white/80 dark:bg-[#131A26]/80 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <BrandLogo size={28} className="rounded-lg" />
          <div>
            <p className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Generated with TripLedger
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Offline group &amp; family expense ledger · 100% verified local calculations
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
          <a
            href={OFFICIAL_SITE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200/90 dark:border-white/[0.10] bg-slate-50/80 dark:bg-[#192231] hover:bg-slate-100 dark:hover:bg-[#222D40] text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <span>tripledger.trip-portal.workers.dev</span>
            <ExternalLink className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
          </a>
          <a
            href={FEEDBACK_FORM_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200/90 dark:border-white/[0.10] bg-slate-50/80 dark:bg-[#192231] hover:bg-slate-100 dark:hover:bg-[#222D40] text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <MessageSquarePlus className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
            <span>Send Feedback</span>
          </a>
        </div>
      </footer>
    </div>
  );
};
