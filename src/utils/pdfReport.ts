import type { jsPDF } from 'jspdf';
import { TripAnalytics, TripState } from '../types/trip';
import { computeTripAnalytics, round2 } from './calculations';
import { exportBinaryFile } from './nativeBridge';

type AutoTableDoc = jsPDF & {
  lastAutoTable?: { finalY: number };
};

const TEAL_DARK: [number, number, number] = [15, 118, 110]; // #0F766E
const TEAL_LIGHT: [number, number, number] = [240, 253, 250]; // #F0FDFA
const SLATE_900: [number, number, number] = [15, 23, 42];
const SLATE_700: [number, number, number] = [51, 65, 85];
const SLATE_500: [number, number, number] = [100, 116, 139];
const SLATE_200: [number, number, number] = [226, 232, 240];
const SLATE_50: [number, number, number] = [248, 250, 252];
const EMERALD_700: [number, number, number] = [4, 120, 87];
const ROSE_700: [number, number, number] = [190, 18, 60];
const AMBER_700: [number, number, number] = [180, 83, 9];

/**
 * Standard Helvetica/WinAnsi in jsPDF does not render U+20B9 (₹) or certain Unicode glyphs.
 * Normalize currency tokens so PDF output is 100% crisp across every mobile/desktop PDF reader.
 */
export function pdfCurrencyPrefix(currency: string): string {
  const c = currency.trim();
  if (c === '₹') return 'Rs. ';
  if (c === '€') return 'EUR ';
  if (c === '฿') return 'THB ';
  if (c === '¥') return 'JPY ';
  if (c === '$' || c === '£') return c;
  // Strip any non-Latin-1 characters that Helvetica cannot encode
  const safe = c.replace(/[^\x20-\xFF]/g, '').trim();
  return safe ? `${safe} ` : '';
}

export function formatPdfAmount(
  amount: number,
  currency: string,
  showSign = false,
): string {
  const val = round2(amount);
  const abs = Math.abs(val);
  const locale = currency.trim() === '₹' ? 'en-IN' : 'en-US';
  const formatted = abs.toLocaleString(locale, {
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  const prefix = pdfCurrencyPrefix(currency);
  if (showSign) {
    if (val > 0) return `+${prefix}${formatted}`;
    if (val < 0) return `-${prefix}${formatted}`;
  } else if (val < 0) {
    return `-${prefix}${formatted}`;
  }
  return `${prefix}${formatted}`;
}

function pdfSafeText(input: string): string {
  return input
    .replace(/₹/g, 'Rs. ')
    .replace(/→|➜/g, '->')
    .replace(/—|–/g, '-')
    .replace(/·/g, '|')
    .replace(/[^\x20-\xFF\n]/g, '');
}

function ensureSpace(doc: AutoTableDoc, currentY: number, neededMm: number): number {
  const pageHeight = doc.internal.pageSize.getHeight();
  if (currentY + neededMm > pageHeight - 18) {
    doc.addPage();
    return 18;
  }
  return currentY;
}

function drawSectionHeading(
  doc: AutoTableDoc,
  y: number,
  title: string,
  subtitle?: string,
): number {
  const nextY = ensureSpace(doc, y, 16);
  doc.setFillColor(...TEAL_DARK);
  doc.rect(14, nextY, 2.5, subtitle ? 9 : 5.5, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...SLATE_900);
  doc.text(pdfSafeText(title), 19, nextY + 4.2);

  if (subtitle) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...SLATE_500);
    doc.text(pdfSafeText(subtitle), 19, nextY + 8.6);
    return nextY + 12.5;
  }
  return nextY + 8.5;
}

export async function buildTripPdfDocument(
  trip: TripState,
  precomputed?: TripAnalytics,
): Promise<jsPDF> {
  const [{ jsPDF: JsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const analytics = precomputed ?? computeTripAnalytics(trip);
  const doc = new JsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  }) as AutoTableDoc;

  const pageWidth = doc.internal.pageSize.getWidth(); // 210
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2; // 182

  const memberNameById: Record<string, string> = { 'Common Pool': 'Common Pool' };
  for (const m of trip.members) memberNameById[m.id] = m.name;

  // =========================================================================
  // HEADER BANNER (Page 1)
  // =========================================================================
  doc.setFillColor(...TEAL_DARK);
  doc.rect(0, 0, pageWidth, 4, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...TEAL_DARK);
  doc.text('TRIPLEDGER  |  FINAL TRIP EXPENSE & SETTLEMENT REPORT', marginX, 13);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(19);
  doc.setTextColor(...SLATE_900);
  doc.text(pdfSafeText(trip.tripName || 'Trip Report'), marginX, 21.5);

  const generatedAt = new Date().toLocaleString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_500);
  doc.text(
    pdfSafeText(
      `${analytics.activeLeadsCount} Family Leads  |  ${analytics.defaultTotalTravellers} Total Travellers  |  ${trip.expenses.length} Expenses  |  Generated ${generatedAt}`,
    ),
    marginX,
    27,
  );

  doc.setDrawColor(...SLATE_200);
  doc.setLineWidth(0.35);
  doc.line(marginX, 30.5, pageWidth - marginX, 30.5);

  // =========================================================================
  // SECTION 1: EXECUTIVE SUMMARY KPI CARDS (2 x 3 GRID)
  // =========================================================================
  let y = 35;
  const cardGap = 4;
  const cardW = (contentWidth - cardGap * 2) / 3;
  const cardH = 19;

  const kpis: Array<{
    label: string;
    value: string;
    sub: string;
    accent?: [number, number, number];
  }> = [
    {
      label: 'Total Trip Expense',
      value: formatPdfAmount(analytics.totalTripExpense, trip.currency),
      sub: `${trip.expenses.length} bills | ${formatPdfAmount(analytics.directOutOfPocket, trip.currency)} direct`,
    },
    {
      label: 'Avg Per-Person Cost',
      value: formatPdfAmount(analytics.avgPerPersonCost, trip.currency),
      sub: `Across ${analytics.defaultTotalTravellers} travellers (${analytics.activeLeadsCount} leads)`,
    },
    {
      label: 'Common Pool Collected',
      value: formatPdfAmount(analytics.totalPoolCollected, trip.currency),
      sub: `${trip.poolDeposits.length} deposits | ${formatPdfAmount(analytics.paidFromPool, trip.currency)} spent`,
    },
    {
      label: 'Remaining Pool Cash',
      value: formatPdfAmount(analytics.remainingPoolCash, trip.currency),
      sub:
        round2(analytics.remainingPoolCash) < 0
          ? 'Pool overdrawn (needs reimbursement)'
          : 'Unspent cash held in pool',
      accent: round2(analytics.remainingPoolCash) < 0 ? ROSE_700 : TEAL_DARK,
    },
    {
      label: 'Settled So Far',
      value: formatPdfAmount(analytics.totalSettledSoFar, trip.currency),
      sub: `${analytics.settledTransferItems.length} recorded transfer(s)`,
      accent: EMERALD_700,
    },
    {
      label: 'Remaining Unsettled',
      value: formatPdfAmount(analytics.remainingUnsettledTransfers, trip.currency),
      sub: `${analytics.pendingTransfers.length} pending transfer(s)`,
      accent: analytics.pendingTransfers.length > 0 ? AMBER_700 : EMERALD_700,
    },
  ];

  kpis.forEach((kpi, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const x = marginX + col * (cardW + cardGap);
    const cy = y + row * (cardH + cardGap);

    doc.setFillColor(...SLATE_50);
    doc.setDrawColor(...SLATE_200);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, cy, cardW, cardH, 2.2, 2.2, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...SLATE_500);
    doc.text(pdfSafeText(kpi.label), x + 3.2, cy + 5.2);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...(kpi.accent ?? SLATE_900));
    doc.text(pdfSafeText(kpi.value), x + 3.2, cy + 11.8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...SLATE_500);
    doc.text(pdfSafeText(kpi.sub), x + 3.2, cy + 16.5, { maxWidth: cardW - 6 });
  });

  y += cardH * 2 + cardGap + 7;

  // =========================================================================
  // SECTION 2: VISUAL CHARTS (SPENDING BY CATEGORY + PAID VS SHARE)
  // =========================================================================
  const activeCategories = analytics.categorySummaries
    .filter((c) => c.totalSpent > 0)
    .slice()
    .sort((a, b) => b.totalSpent - a.totalSpent);

  if (activeCategories.length > 0 || analytics.memberSummaries.length > 0) {
    const maxRows = Math.max(activeCategories.length, analytics.memberSummaries.length);
    const chartHeight = 14 + maxRows * 7.5 + 8;
    y = ensureSpace(doc, y, Math.min(chartHeight, 95));
    y = drawSectionHeading(
      doc,
      y,
      'Visual Spend & Balance Overview',
      'Category spending distribution (left) and Family Total Paid vs. Fair Share (right)',
    );

    const colGap = 8;
    const colW = (contentWidth - colGap) / 2;
    const leftX = marginX;
    const rightX = marginX + colW + colGap;

    // Left Column: Category Bars
    let ly = y;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(...SLATE_700);
    doc.text('Category Spend Share', leftX, ly + 3);
    ly += 6;

    const topCatVal = activeCategories[0]?.totalSpent || 1;
    if (activeCategories.length === 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...SLATE_500);
      doc.text('No expenses recorded yet.', leftX, ly + 4);
      ly += 8;
    } else {
      for (const cs of activeCategories.slice(0, 8)) {
        const pct = (cs.percentOfTotal * 100).toFixed(1);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.4);
        doc.setTextColor(...SLATE_900);
        const catName =
          cs.category.length > 22 ? `${cs.category.slice(0, 20)}..` : cs.category;
        doc.text(pdfSafeText(catName), leftX, ly + 3.2);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.2);
        doc.setTextColor(...SLATE_700);
        doc.text(
          pdfSafeText(`${formatPdfAmount(cs.totalSpent, trip.currency)} (${pct}%)`),
          leftX + colW,
          ly + 3.2,
          { align: 'right' },
        );

        // Bar track
        doc.setFillColor(241, 245, 249);
        doc.roundedRect(leftX, ly + 4.4, colW, 2.3, 0.8, 0.8, 'F');
        const fillW = Math.max(2, (cs.totalSpent / topCatVal) * colW);
        doc.setFillColor(...TEAL_DARK);
        doc.roundedRect(leftX, ly + 4.4, fillW, 2.3, 0.8, 0.8, 'F');

        ly += 8.4;
      }
    }

    // Right Column: Member Paid vs Fair Share
    let ry = y;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(...SLATE_700);
    doc.text('Paid vs. Fair Share', rightX, ry + 3);

    // Mini legend
    doc.setFillColor(...SLATE_700);
    doc.rect(rightX + colW - 35, ry + 1.1, 2.5, 2.2, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(...SLATE_500);
    doc.text('Paid', rightX + colW - 31.5, ry + 3);

    doc.setFillColor(...TEAL_DARK);
    doc.rect(rightX + colW - 21, ry + 1.1, 2.5, 2.2, 'F');
    doc.text('Share', rightX + colW - 17.5, ry + 3);

    ry += 6;

    const maxMemberVal = Math.max(
      1,
      ...analytics.memberSummaries.map((m) => Math.max(m.totalPaid, m.actualFamilyShare)),
    );

    for (const ms of analytics.memberSummaries.slice(0, 8)) {
      const mName =
        ms.member.name.length > 18
          ? `${ms.member.name.slice(0, 16)}..`
          : ms.member.name;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(...SLATE_900);
      doc.text(pdfSafeText(`${mName} (${ms.member.defaultHeadcount}h)`), rightX, ry + 3.1);

      const remText = formatPdfAmount(ms.remainingBalance, trip.currency, true);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      if (round2(ms.remainingBalance) > 0) doc.setTextColor(...EMERALD_700);
      else if (round2(ms.remainingBalance) < 0) doc.setTextColor(...ROSE_700);
      else doc.setTextColor(...SLATE_500);
      doc.text(pdfSafeText(remText), rightX + colW, ry + 3.1, { align: 'right' });

      // Paid bar
      const paidW = Math.max(1.5, (ms.totalPaid / maxMemberVal) * colW);
      doc.setFillColor(...SLATE_700);
      doc.roundedRect(rightX, ry + 4.1, paidW, 1.4, 0.5, 0.5, 'F');

      // Share bar
      const shareW = Math.max(1.5, (ms.actualFamilyShare / maxMemberVal) * colW);
      doc.setFillColor(...TEAL_DARK);
      doc.roundedRect(rightX, ry + 5.8, shareW, 1.4, 0.5, 0.5, 'F');

      ry += 8.4;
    }

    y = Math.max(ly, ry) + 5;
  }

  // =========================================================================
  // SECTION 3: MEMBER-WISE FINAL LEDGER TABLE
  // =========================================================================
  y = drawSectionHeading(
    doc,
    y,
    'Member-Wise Final Balance Ledger',
    'Net Balance = Total Paid (Pool + Direct) - Actual Family Share + Settled Transfers',
  );

  const memberTotals = analytics.memberSummaries.reduce(
    (acc, m) => ({
      heads: acc.heads + m.member.defaultHeadcount,
      pool: acc.pool + m.poolContribution,
      direct: acc.direct + m.directExpensePaid,
      paid: acc.paid + m.totalPaid,
      share: acc.share + m.actualFamilyShare,
      settled: acc.settled + m.settledViaTransfers,
      rem: acc.rem + m.remainingBalance,
    }),
    { heads: 0, pool: 0, direct: 0, paid: 0, share: 0, settled: 0, rem: 0 },
  );

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.4,
      cellPadding: 2.1,
      textColor: SLATE_900,
      lineColor: SLATE_200,
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: TEAL_DARK,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.3,
    },
    footStyles: {
      fillColor: SLATE_50,
      textColor: SLATE_900,
      fontStyle: 'bold',
      fontSize: 7.4,
    },
    alternateRowStyles: {
      fillColor: [252, 253, 254],
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 8 },
      1: { cellWidth: 30, fontStyle: 'bold' },
      2: { halign: 'right', cellWidth: 11 },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right', fontStyle: 'bold' },
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'right', fontStyle: 'bold' },
      9: { halign: 'center', cellWidth: 22, fontStyle: 'bold' },
    },
    head: [
      [
        '#',
        'Family Lead',
        'Heads',
        'Pool Paid',
        'Direct Paid',
        'Total Paid',
        'Fair Share',
        'Settled',
        'Remaining',
        'Status',
      ],
    ],
    body: analytics.memberSummaries.map((ms) => [
      String(ms.slotIndex),
      pdfSafeText(ms.member.name),
      String(ms.member.defaultHeadcount),
      formatPdfAmount(ms.poolContribution, trip.currency),
      formatPdfAmount(ms.directExpensePaid, trip.currency),
      formatPdfAmount(ms.totalPaid, trip.currency),
      formatPdfAmount(ms.actualFamilyShare, trip.currency),
      formatPdfAmount(ms.settledViaTransfers, trip.currency, true),
      formatPdfAmount(ms.remainingBalance, trip.currency, true),
      ms.liveStatusType === 'receive'
        ? 'TO RECEIVE'
        : ms.liveStatusType === 'due'
          ? 'DUE TO PAY'
          : 'SETTLED',
    ]),
    foot: [
      [
        '',
        'TOTAL',
        String(memberTotals.heads),
        formatPdfAmount(memberTotals.pool, trip.currency),
        formatPdfAmount(memberTotals.direct, trip.currency),
        formatPdfAmount(memberTotals.paid, trip.currency),
        formatPdfAmount(memberTotals.share, trip.currency),
        formatPdfAmount(memberTotals.settled, trip.currency, true),
        formatPdfAmount(memberTotals.rem, trip.currency, true),
        round2(memberTotals.rem) === 0 ? 'BALANCED' : 'POOL BAL',
      ],
    ],
    didParseCell(data) {
      if (data.section === 'body' && (data.column.index === 8 || data.column.index === 9)) {
        const ms = analytics.memberSummaries[data.row.index];
        if (!ms) return;
        if (ms.liveStatusType === 'receive') {
          data.cell.styles.textColor = EMERALD_700;
        } else if (ms.liveStatusType === 'due') {
          data.cell.styles.textColor = ROSE_700;
        } else {
          data.cell.styles.textColor = SLATE_500;
        }
      }
    },
  });

  y = (doc.lastAutoTable?.finalY ?? y) + 7;

  // =========================================================================
  // SECTION 4: WHO-PAYS-WHOM SETTLEMENT PLAN
  // =========================================================================
  y = drawSectionHeading(
    doc,
    y,
    'Who-Pays-Whom Final Settlement Plan',
    'Minimum transfers required to settle all remaining member balances and Common Pool cash',
  );

  if (analytics.allTransfers.length === 0) {
    doc.setFillColor(...TEAL_LIGHT);
    doc.setDrawColor(153, 246, 228);
    doc.roundedRect(marginX, y, contentWidth, 11, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...TEAL_DARK);
    doc.text('All family balances and Common Pool funds are 100% settled.', marginX + 4, y + 6.8);
    y += 16;
  } else {
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 7.8,
        cellPadding: 2.3,
        textColor: SLATE_900,
        lineColor: SLATE_200,
        lineWidth: 0.2,
      },
      headStyles: {
        fillColor: SLATE_900,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      columnStyles: {
        0: { halign: 'center', cellWidth: 9 },
        1: { fontStyle: 'bold' },
        2: { fontStyle: 'bold' },
        3: { halign: 'right', fontStyle: 'bold', cellWidth: 28 },
        4: { halign: 'center', fontStyle: 'bold', cellWidth: 26 },
        5: { cellWidth: 46 },
      },
      head: [['#', 'From (Payer)', 'To (Receiver)', 'Amount', 'Status', 'Mode / Date / Notes']],
      body: analytics.allTransfers.map((t, idx) => [
        String(idx + 1),
        pdfSafeText(t.fromName),
        pdfSafeText(t.toName),
        formatPdfAmount(t.amount, trip.currency),
        t.status === 'Paid / Settled' ? 'Paid / Settled' : 'Pending',
        t.settledRecord
          ? pdfSafeText(
              `${t.settledRecord.paymentMode} | ${t.settledRecord.datePaid}${
                t.settledRecord.remarks ? ` | ${t.settledRecord.remarks}` : ''
              }`,
            )
          : 'Awaiting payment',
      ]),
      didParseCell(data) {
        if (data.section === 'body' && data.column.index === 4) {
          const t = analytics.allTransfers[data.row.index];
          if (!t) return;
          data.cell.styles.textColor =
            t.status === 'Paid / Settled' ? EMERALD_700 : AMBER_700;
        }
      },
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 7;
  }

  // =========================================================================
  // SECTION 5: CATEGORY-WISE BREAKDOWN TABLE
  // =========================================================================
  if (activeCategories.length > 0) {
    y = drawSectionHeading(doc, y, 'Category-Wise Expense Breakdown');
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 7.8,
        cellPadding: 2.2,
        textColor: SLATE_900,
        lineColor: SLATE_200,
        lineWidth: 0.2,
      },
      headStyles: {
        fillColor: TEAL_DARK,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      footStyles: {
        fillColor: SLATE_50,
        textColor: SLATE_900,
        fontStyle: 'bold',
      },
      columnStyles: {
        0: { halign: 'center', cellWidth: 9 },
        1: { fontStyle: 'bold' },
        2: { halign: 'right', fontStyle: 'bold' },
        3: { halign: 'right' },
        4: { halign: 'right' },
      },
      head: [['#', 'Expense Category', 'Total Spent', 'Avg / Person', '% of Total']],
      body: activeCategories.map((cs, idx) => [
        String(idx + 1),
        pdfSafeText(cs.category),
        formatPdfAmount(cs.totalSpent, trip.currency),
        formatPdfAmount(cs.avgPerPerson, trip.currency),
        `${(cs.percentOfTotal * 100).toFixed(1)}%`,
      ]),
      foot: [
        [
          '',
          'TOTAL',
          formatPdfAmount(analytics.totalTripExpense, trip.currency),
          formatPdfAmount(analytics.avgPerPersonCost, trip.currency),
          '100.0%',
        ],
      ],
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 7;
  }

  // =========================================================================
  // SECTION 6: ITEMIZED EXPENSE LOG
  // =========================================================================
  const sortedExpenses = analytics.expensesComputed
    .slice()
    .sort((a, b) => a.expense.date.localeCompare(b.expense.date));

  if (sortedExpenses.length > 0) {
    y = drawSectionHeading(
      doc,
      y,
      `Itemized Expense Log (${sortedExpenses.length})`,
      'Chronological record of all trip bills, payers, and participating headcounts',
    );
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 7.4,
        cellPadding: 2,
        textColor: SLATE_900,
        lineColor: SLATE_200,
        lineWidth: 0.2,
      },
      headStyles: {
        fillColor: SLATE_900,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      footStyles: {
        fillColor: SLATE_50,
        textColor: SLATE_900,
        fontStyle: 'bold',
      },
      columnStyles: {
        0: { halign: 'center', cellWidth: 8 },
        1: { cellWidth: 21 },
        3: { cellWidth: 28 },
        4: { cellWidth: 26 },
        5: { halign: 'center', cellWidth: 19 },
        6: { halign: 'right', fontStyle: 'bold', cellWidth: 24 },
      },
      head: [['#', 'Date', 'Description', 'Category', 'Paid By', 'Split', 'Amount']],
      body: sortedExpenses.map(({ expense, totalHeads }, idx) => [
        String(idx + 1),
        expense.date,
        pdfSafeText(
          expense.notes ? `${expense.description} (${expense.notes})` : expense.description,
        ),
        pdfSafeText(expense.category),
        pdfSafeText(memberNameById[expense.paidBy] ?? 'Common Pool'),
        expense.isPartialSplit ? `Partial (${totalHeads}h)` : `All (${totalHeads}h)`,
        formatPdfAmount(expense.amount, trip.currency),
      ]),
      foot: [
        [
          '',
          '',
          'TOTAL TRIP EXPENSE',
          '',
          '',
          '',
          formatPdfAmount(analytics.totalTripExpense, trip.currency),
        ],
      ],
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 7;
  }

  // =========================================================================
  // SECTION 7: COMMON POOL CONTRIBUTIONS LOG
  // =========================================================================
  const sortedDeposits = trip.poolDeposits
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date));

  if (sortedDeposits.length > 0) {
    y = drawSectionHeading(
      doc,
      y,
      `Common Pool Contributions (${sortedDeposits.length})`,
    );
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 7.5,
        cellPadding: 2.1,
        textColor: SLATE_900,
        lineColor: SLATE_200,
        lineWidth: 0.2,
      },
      headStyles: {
        fillColor: TEAL_DARK,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      footStyles: {
        fillColor: SLATE_50,
        textColor: SLATE_900,
        fontStyle: 'bold',
      },
      columnStyles: {
        0: { halign: 'center', cellWidth: 8 },
        1: { cellWidth: 23 },
        2: { fontStyle: 'bold' },
        5: { halign: 'right', fontStyle: 'bold', cellWidth: 26 },
      },
      head: [['#', 'Date', 'Member Name', 'Payment Mode', 'Notes', 'Amount']],
      body: sortedDeposits.map((dep, idx) => [
        String(idx + 1),
        dep.date,
        pdfSafeText(memberNameById[dep.memberId] ?? 'Unknown'),
        pdfSafeText(dep.paymentMode),
        pdfSafeText(dep.notes || '-'),
        formatPdfAmount(dep.amount, trip.currency),
      ]),
      foot: [
        [
          '',
          '',
          'TOTAL POOL COLLECTED',
          '',
          '',
          formatPdfAmount(analytics.totalPoolCollected, trip.currency),
        ],
      ],
    });
  }

  // =========================================================================
  // STAMP PAGE FOOTERS ON ALL PAGES
  // =========================================================================
  const totalPages = doc.getNumberOfPages();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...SLATE_200);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageHeight - 13, pageWidth - marginX, pageHeight - 13);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...SLATE_500);
    doc.text(
      pdfSafeText(`TripLedger  |  ${trip.tripName}  |  100% Verified Local Calculation`),
      marginX,
      pageHeight - 8.5,
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - marginX, pageHeight - 8.5, {
      align: 'right',
    });
  }

  return doc;
}

export async function exportTripPdf(
  trip: TripState,
  analytics?: TripAnalytics,
  mode: 'download' | 'share' = 'download',
): Promise<'shared' | 'downloaded'> {
  const doc = await buildTripPdfDocument(trip, analytics);
  const safeName =
    trip.tripName
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'TripLedger';
  const filename = `${safeName}_Final_Report.pdf`;
  const bytes = new Uint8Array(doc.output('arraybuffer'));

  return exportBinaryFile(
    bytes,
    filename,
    'application/pdf',
    mode,
    `${trip.tripName} — Final Report`,
    `Final trip expense & settlement report for ${trip.tripName}`,
  );
}
