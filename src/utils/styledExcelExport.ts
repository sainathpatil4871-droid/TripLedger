import type * as XLSXTypes from 'xlsx';
import type { Borders, Fill, Font, Worksheet } from 'exceljs';
import { TripState } from '../types/trip';
import { computeTripAnalytics, formatAmountFixed2, round2 } from './calculations';

const TRIPLEDGER_SITE_URL = 'https://tripledger.trip-portal.workers.dev/';
const TRIPLEDGER_SITE_DISPLAY = 'tripledger.trip-portal.workers.dev';
const TRIPLEDGER_FEEDBACK_URL = 'https://forms.gle/Nnpv5G4ggEgiDK4Z9';

// ARGB palette matching TripLedger Coastal Teal & Deep Slate brand
const C = {
  canvas: 'FFF1F5F9',
  white: 'FFFFFFFF',
  deepSlate: 'FF0F172A',
  midnightSlate: 'FF0B1324',
  glassSlate: 'FF162238',
  glassBorder: 'FF475569',
  slateBar: 'FF1E293B',
  teal: 'FF0F766E',
  tealDark: 'FF115E59',
  brightTeal: 'FF14B8A6',
  tealGlow: 'FF2DD4BF',
  tealSoft: 'FFF0FDFA',
  mintText: 'FFCCFBF1',
  mintLink: 'FF5EEAD4',
  sunGold: 'FFF59E0B',
  metaSlate: 'FF94A3B8',
  emeraldLine: 'FF10B981',
  ocean: 'FF0284C7',
  emerald: 'FF059669',
  emeraldInk: 'FF047857',
  amber: 'FFD97706',
  amberInk: 'FFB45309',
  amberBg: 'FFFFFBEB',
  amberText: 'FF92400E',
  greenBg: 'FFECFDF5',
  greenText: 'FF065F46',
  redBg: 'FFFEF2F2',
  redText: 'FF991B1B',
  slatePillBg: 'FFF1F5F9',
  slatePillText: 'FF334155',
  zebra: 'FFF8FAFC',
  tableHdr: 'FFF8FAFC',
  bodyInk: 'FF1E293B',
  headerInk: 'FF475569',
  mutedInk: 'FF64748B',
  footerMuted: 'FFCBD5E1',
  border: 'FFE2E8F0',
  medBorder: 'FFCBD5E1',
};

const FONT_FAMILY = 'Segoe UI';

function solidFill(argb: string): Fill {
  return { type: 'pattern', pattern: 'solid', fgColor: { argb } };
}

function fnt(
  size: number,
  color: string,
  opts: { bold?: boolean; italic?: boolean; underline?: boolean } = {},
): Partial<Font> {
  return {
    name: FONT_FAMILY,
    size,
    color: { argb: color },
    bold: Boolean(opts.bold),
    italic: Boolean(opts.italic),
    underline: opts.underline ? true : false,
  };
}

function thinSide(argb = C.border): { style: 'thin'; color: { argb: string } } {
  return { style: 'thin', color: { argb } };
}

function applyRangeStyle(
  ws: Worksheet,
  r1: number,
  r2: number,
  c1: number,
  c2: number,
  fillArgb?: string,
  border?: Partial<Borders>,
) {
  for (let r = r1; r <= r2; r++) {
    for (let c = c1; c <= c2; c++) {
      const cell = ws.getCell(r, c);
      if (fillArgb) cell.fill = solidFill(fillArgb);
      if (border) {
        cell.border = { ...cell.border, ...border };
      }
    }
  }
}

function applyCardOuterBorder(
  ws: Worksheet,
  r1: number,
  r2: number,
  c1: number,
  c2: number,
  topColor = C.border,
  topStyle: 'thin' | 'medium' = 'thin',
  bottomColor = C.border,
  bottomStyle: 'thin' | 'medium' | 'double' = 'thin',
  leftColor = C.border,
  leftStyle: 'thin' | 'thick' = 'thin',
) {
  for (let r = r1; r <= r2; r++) {
    for (let c = c1; c <= c2; c++) {
      const cell = ws.getCell(r, c);
      const b: Partial<Borders> = { ...cell.border };
      if (r === r1) b.top = { style: topStyle, color: { argb: topColor } };
      if (r === r2) b.bottom = { style: bottomStyle, color: { argb: bottomColor } };
      if (c === c1) b.left = { style: leftStyle, color: { argb: leftColor } };
      if (c === c2) b.right = { style: 'thin', color: { argb: C.border } };
      cell.border = b;
    }
  }
}

function applySectionHeader(ws: Worksheet, row: number, title: string) {
  ws.getRow(row - 1).height = 12;
  ws.getRow(row).height = 28;
  ws.mergeCells(row, 2, row, 9);
  const cell = ws.getCell(row, 2);
  cell.value = title;
  cell.font = fnt(10, C.deepSlate, { bold: true });
  cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  applyRangeStyle(ws, row, row, 2, 9, C.white);
  applyCardOuterBorder(ws, row, row, 2, 9, C.border, 'thin', C.border, 'thin', C.teal, 'thick');
}

function styleDataTableHeader(
  ws: Worksheet,
  row: number,
  alignments: Partial<Record<number, 'left' | 'center' | 'right'>>,
) {
  ws.getRow(row).height = 22;
  applyRangeStyle(ws, row, row, 2, 9, C.tableHdr);
  for (let c = 2; c <= 9; c++) {
    const cell = ws.getCell(row, c);
    cell.font = fnt(8, C.headerInk, { bold: true });
    cell.alignment = {
      vertical: 'middle',
      horizontal: alignments[c] ?? 'left',
      indent: alignments[c] === 'right' || alignments[c] === 'center' ? 0 : 1,
    };
  }
  applyCardOuterBorder(ws, row, row, 2, 9, C.border, 'thin', C.medBorder, 'thin');
}

function styleStatusCell(cell: Worksheet['getCell'] extends (...args: never[]) => infer R ? R : never, text: string) {
  if (text === 'Pending') {
    cell.fill = solidFill(C.amberBg);
    cell.font = fnt(9, C.amberText, { bold: true });
  } else if (text === 'Paid / Settled' || text === 'To Receive' || text === 'Balanced ✓') {
    cell.fill = solidFill(C.greenBg);
    cell.font = fnt(9, C.greenText, { bold: true });
  } else if (text === 'Due to Pay') {
    cell.fill = solidFill(C.redBg);
    cell.font = fnt(9, C.redText, { bold: true });
  } else if (text === 'Partial Split') {
    cell.fill = solidFill(C.tealSoft);
    cell.font = fnt(8, C.teal, { bold: true });
  } else if (text === 'Settled' || text === 'Full Group') {
    cell.fill = solidFill(C.slatePillBg);
    cell.font = fnt(8, C.slatePillText, { bold: true });
  }
}

function buildDashboardSheet(ws: Worksheet, trip: TripState) {
  const analytics = computeTripAnalytics(trip);
  const safeCur = trip.currency.replace(/"/g, '');
  const curFmt = `"${safeCur}"#,##0.00`;
  const signedCurFmt = `+"${safeCur}"#,##0.00;-"${safeCur}"#,##0.00;"${safeCur}"0.00`;

  ws.views = [{ showGridLines: false }];
  // Balanced print-ready widths (A & J outer margin gutters; B fits square TL emblem tile)
  const widths = [3.5, 8.5, 29, 14, 21, 19, 20, 20, 24, 3.5];
  widths.forEach((w, idx) => {
    ws.getColumn(idx + 1).width = w;
  });

  // Row 1: Cool slate top margin
  let r = 1;
  ws.getRow(r).height = 12;
  r += 1;

  // Row 2: Subtle tri-tone architectural accent ribbon
  const ribbonRow = r;
  ws.getRow(ribbonRow).height = 4;
  ws.mergeCells(ribbonRow, 2, ribbonRow, 4);
  ws.mergeCells(ribbonRow, 5, ribbonRow, 7);
  ws.mergeCells(ribbonRow, 8, ribbonRow, 9);
  applyRangeStyle(ws, ribbonRow, ribbonRow, 2, 4, C.brightTeal);
  applyRangeStyle(ws, ribbonRow, ribbonRow, 5, 7, C.teal);
  applyRangeStyle(ws, ribbonRow, ribbonRow, 8, 9, C.sunGold);
  r += 1;

  // Row 3: Minimal Editorial Brand Bar — ONLY TripLedger (Georgia display serif) + LIVE SYNC status
  const brandRow = r;
  ws.getRow(brandRow).height = 54;
  ws.mergeCells(brandRow, 2, brandRow, 6);
  ws.mergeCells(brandRow, 7, brandRow, 9);
  applyRangeStyle(ws, brandRow, brandRow, 2, 9, C.midnightSlate, {
    bottom: { style: 'medium', color: { argb: C.brightTeal } },
  });

  const brandCell = ws.getCell(brandRow, 2);
  brandCell.value = 'TripLedger';
  brandCell.font = {
    name: 'Georgia',
    size: 34,
    bold: true,
    color: { argb: C.white },
  };
  brandCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  const statusCell = ws.getCell(brandRow, 7);
  statusCell.value = '●  LIVE SYNC  ·  READ-ONLY';
  statusCell.font = fnt(10, C.mintLink, { bold: true });
  statusCell.alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };
  r += 1;

  // Row 4: Clean White Trip Name Strip + live trip meta right-aligned
  const heroTitleRow = r;
  ws.getRow(heroTitleRow).height = 36;
  ws.mergeCells(heroTitleRow, 2, heroTitleRow, 6);
  ws.mergeCells(heroTitleRow, 7, heroTitleRow, 9);
  applyRangeStyle(ws, heroTitleRow, heroTitleRow, 2, 9, C.white, {
    bottom: thinSide(C.medBorder),
  });
  ws.getCell(heroTitleRow, 2).border = {
    ...ws.getCell(heroTitleRow, 2).border,
    left: { style: 'thick', color: { argb: C.teal } },
  };
  ws.getCell(heroTitleRow, 9).border = {
    ...ws.getCell(heroTitleRow, 9).border,
    right: thinSide(C.border),
  };

  const titleCell = ws.getCell(heroTitleRow, 2);
  titleCell.value = trip.tripName.trim() || 'Trip Report';
  titleCell.font = fnt(18, C.midnightSlate, { bold: true });
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  const metaRight = ws.getCell(heroTitleRow, 7);
  metaRight.value = `${analytics.activeLeadsCount} Leads  ·  ${analytics.defaultTotalTravellers} Travellers  ·  ${trip.currency}`;
  metaRight.font = fnt(9, C.mutedInk, { bold: true });
  metaRight.alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };
  r += 1;

  // Spacer
  ws.getRow(r).height = 12;
  r += 1;

  // 4 Elevated Fintech KPI Cards with Colored Top Stripes
  const kpiLabelRow = r;
  const kpiValRow = r + 1;
  const kpiSubRow = r + 2;
  ws.getRow(kpiLabelRow).height = 18;
  ws.getRow(kpiValRow).height = 30;
  ws.getRow(kpiSubRow).height = 18;

  const kpiSpecs = [
    {
      c1: 2,
      c2: 3,
      label: 'TOTAL TRIP EXPENSE',
      value: round2(analytics.totalTripExpense),
      sub: `${trip.expenses.length} recorded bills`,
      stripe: C.teal,
      valColor: C.deepSlate,
    },
    {
      c1: 4,
      c2: 5,
      label: 'AVG PER PERSON',
      value: round2(analytics.avgPerPersonCost),
      sub: `Across ${analytics.defaultTotalTravellers} total heads`,
      stripe: C.ocean,
      valColor: C.deepSlate,
    },
    {
      c1: 6,
      c2: 7,
      label: 'POOL CASH LEFT',
      value: round2(analytics.remainingPoolCash),
      sub: `In: ${formatAmountFixed2(analytics.totalPoolCollected)} · Out: ${formatAmountFixed2(analytics.paidFromPool)}`,
      stripe: C.emerald,
      valColor: C.emeraldInk,
    },
    {
      c1: 8,
      c2: 9,
      label: 'UNSETTLED TRANSFERS',
      value: round2(analytics.remainingUnsettledTransfers),
      sub:
        analytics.remainingUnsettledTransfers <= 0.01
          ? 'All settled ✓'
          : `Settled: ${formatAmountFixed2(analytics.totalSettledSoFar)}`,
      stripe: C.amber,
      valColor: C.amberInk,
    },
  ];

  for (const k of kpiSpecs) {
    ws.mergeCells(kpiLabelRow, k.c1, kpiLabelRow, k.c2);
    ws.mergeCells(kpiValRow, k.c1, kpiValRow, k.c2);
    ws.mergeCells(kpiSubRow, k.c1, kpiSubRow, k.c2);
    applyRangeStyle(ws, kpiLabelRow, kpiSubRow, k.c1, k.c2, C.white);

    const lCell = ws.getCell(kpiLabelRow, k.c1);
    lCell.value = k.label;
    lCell.font = fnt(8, C.mutedInk, { bold: true });
    lCell.alignment = { vertical: 'bottom', horizontal: 'left', indent: 1 };

    const vCell = ws.getCell(kpiValRow, k.c1);
    vCell.value = k.value;
    vCell.numFmt = curFmt;
    vCell.font = fnt(16, k.valColor, { bold: true });
    vCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

    const sCell = ws.getCell(kpiSubRow, k.c1);
    sCell.value = k.sub;
    sCell.font = fnt(8, C.mutedInk);
    sCell.alignment = { vertical: 'top', horizontal: 'left', indent: 1 };

    applyCardOuterBorder(ws, kpiLabelRow, kpiSubRow, k.c1, k.c2, k.stripe, 'medium', C.medBorder, 'thin');
  }
  r = kpiSubRow + 2;

  // Section 1: Who Pays Whom
  applySectionHeader(ws, r, 'WHO PAYS WHOM  —  MINIMUM TRANSFER PLAN');
  r += 1;
  ws.mergeCells(r, 3, r, 4);
  ws.getCell(r, 2).value = '#';
  ws.getCell(r, 3).value = 'FROM (PAYER)';
  ws.getCell(r, 5).value = 'TO (RECEIVER)';
  ws.getCell(r, 6).value = 'AMOUNT';
  ws.getCell(r, 7).value = 'STATUS';
  ws.getCell(r, 8).value = 'PAYMENT MODE';
  ws.getCell(r, 9).value = 'DATE / NOTES';
  styleDataTableHeader(ws, r, { 2: 'center', 6: 'right', 7: 'center' });
  r += 1;

  if (analytics.allTransfers.length === 0) {
    ws.getRow(r).height = 28;
    ws.mergeCells(r, 2, r, 9);
    const eCell = ws.getCell(r, 2);
    eCell.value = 'All member balances are currently settled — no pending transfers.';
    eCell.font = fnt(9, C.mutedInk, { italic: true });
    eCell.alignment = { vertical: 'middle', horizontal: 'center' };
    applyRangeStyle(ws, r, r, 2, 9, C.white);
    applyCardOuterBorder(ws, r, r, 2, 9);
    r += 1;
  } else {
    analytics.allTransfers.forEach((t, idx) => {
      ws.getRow(r).height = 24;
      ws.mergeCells(r, 3, r, 4);
      const bg = idx % 2 === 1 ? C.zebra : C.white;
      applyRangeStyle(ws, r, r, 2, 9, bg, { bottom: thinSide() });

      const cIdx = ws.getCell(r, 2);
      cIdx.value = idx + 1;
      cIdx.font = fnt(9, C.mutedInk);
      cIdx.alignment = { vertical: 'middle', horizontal: 'center' };

      const cFrom = ws.getCell(r, 3);
      cFrom.value = t.fromName;
      cFrom.font = fnt(9, C.deepSlate, { bold: true });
      cFrom.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

      const cTo = ws.getCell(r, 5);
      cTo.value = t.toName;
      cTo.font = fnt(9, C.teal, { bold: true });
      cTo.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

      const cAmt = ws.getCell(r, 6);
      cAmt.value = round2(t.amount);
      cAmt.numFmt = curFmt;
      cAmt.font = fnt(9, C.deepSlate, { bold: true });
      cAmt.alignment = { vertical: 'middle', horizontal: 'right' };

      const cStat = ws.getCell(r, 7);
      cStat.value = t.status;
      cStat.alignment = { vertical: 'middle', horizontal: 'center' };
      styleStatusCell(cStat, t.status);

      const cMode = ws.getCell(r, 8);
      cMode.value = t.settledRecord?.paymentMode ?? '';
      cMode.font = fnt(9, C.mutedInk);
      cMode.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

      const noteParts = [t.settledRecord?.datePaid, t.settledRecord?.remarks].filter(Boolean);
      const cNote = ws.getCell(r, 9);
      cNote.value = noteParts.join(' · ');
      cNote.font = fnt(9, C.mutedInk);
      cNote.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

      applyCardOuterBorder(ws, r, r, 2, 9);
      r += 1;
    });
  }

  // Transfer totals row
  ws.getRow(r).height = 25;
  ws.mergeCells(r, 3, r, 4);
  applyRangeStyle(ws, r, r, 2, 9, C.tealSoft);
  ws.getCell(r, 3).value = 'TRANSFER TOTALS';
  ws.getCell(r, 3).font = fnt(9, C.deepSlate, { bold: true });
  ws.getCell(r, 3).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  const pendingCount = analytics.allTransfers.filter((t) => t.status === 'Pending').length;
  const settledCount = analytics.allTransfers.filter((t) => t.status === 'Paid / Settled').length;
  ws.getCell(r, 5).value = `${pendingCount} pending  ·  ${settledCount} settled`;
  ws.getCell(r, 5).font = fnt(8, C.mutedInk, { bold: true });
  ws.getCell(r, 5).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getCell(r, 6).value = round2(analytics.remainingUnsettledTransfers);
  ws.getCell(r, 6).numFmt = curFmt;
  ws.getCell(r, 6).font = fnt(9, C.amberText, { bold: true });
  ws.getCell(r, 6).alignment = { vertical: 'middle', horizontal: 'right' };
  ws.getCell(r, 7).value = 'Pending';
  ws.getCell(r, 7).font = fnt(8, C.mutedInk, { bold: true });
  ws.getCell(r, 7).alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getCell(r, 8).value = round2(analytics.totalSettledSoFar);
  ws.getCell(r, 8).numFmt = curFmt;
  ws.getCell(r, 8).font = fnt(9, C.greenText, { bold: true });
  ws.getCell(r, 8).alignment = { vertical: 'middle', horizontal: 'right' };
  ws.getCell(r, 9).value = 'Paid / Settled';
  ws.getCell(r, 9).font = fnt(8, C.mutedInk, { bold: true });
  ws.getCell(r, 9).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  applyCardOuterBorder(ws, r, r, 2, 9, C.teal, 'thin', C.teal, 'double');
  r += 2;

  // Section 2: Member Balance Summary
  applySectionHeader(ws, r, 'MEMBER BALANCE SUMMARY');
  r += 1;
  ws.getCell(r, 2).value = '#';
  ws.getCell(r, 3).value = 'FAMILY LEAD / MEMBER';
  ws.getCell(r, 4).value = 'HEADS';
  ws.getCell(r, 5).value = 'TOTAL PAID';
  ws.getCell(r, 6).value = 'FAIR SHARE';
  ws.getCell(r, 7).value = 'SETTLED';
  ws.getCell(r, 8).value = 'REMAINING';
  ws.getCell(r, 9).value = 'STATUS';
  styleDataTableHeader(ws, r, {
    2: 'center',
    4: 'right',
    5: 'right',
    6: 'right',
    7: 'right',
    8: 'right',
    9: 'center',
  });
  r += 1;

  if (analytics.memberSummaries.length === 0) {
    ws.getRow(r).height = 28;
    ws.mergeCells(r, 2, r, 9);
    ws.getCell(r, 2).value = 'No members added yet.';
    ws.getCell(r, 2).font = fnt(9, C.mutedInk, { italic: true });
    ws.getCell(r, 2).alignment = { vertical: 'middle', horizontal: 'center' };
    applyRangeStyle(ws, r, r, 2, 9, C.white);
    applyCardOuterBorder(ws, r, r, 2, 9);
    r += 1;
  } else {
    analytics.memberSummaries.forEach((ms, idx) => {
      ws.getRow(r).height = 24;
      const bg = idx % 2 === 1 ? C.zebra : C.white;
      applyRangeStyle(ws, r, r, 2, 9, bg, { bottom: thinSide() });

      ws.getCell(r, 2).value = idx + 1;
      ws.getCell(r, 2).font = fnt(9, C.mutedInk);
      ws.getCell(r, 2).alignment = { vertical: 'middle', horizontal: 'center' };

      ws.getCell(r, 3).value = ms.member.name;
      ws.getCell(r, 3).font = fnt(9, C.deepSlate, { bold: true });
      ws.getCell(r, 3).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

      ws.getCell(r, 4).value = ms.member.defaultHeadcount;
      ws.getCell(r, 4).numFmt = '#,##0';
      ws.getCell(r, 4).font = fnt(9, C.bodyInk);
      ws.getCell(r, 4).alignment = { vertical: 'middle', horizontal: 'right' };

      ws.getCell(r, 5).value = round2(ms.totalPaid);
      ws.getCell(r, 5).numFmt = curFmt;
      ws.getCell(r, 5).font = fnt(9, C.bodyInk);
      ws.getCell(r, 5).alignment = { vertical: 'middle', horizontal: 'right' };

      ws.getCell(r, 6).value = round2(ms.actualFamilyShare);
      ws.getCell(r, 6).numFmt = curFmt;
      ws.getCell(r, 6).font = fnt(9, C.bodyInk);
      ws.getCell(r, 6).alignment = { vertical: 'middle', horizontal: 'right' };

      ws.getCell(r, 7).value = round2(ms.settledViaTransfers);
      ws.getCell(r, 7).numFmt = curFmt;
      ws.getCell(r, 7).font = fnt(9, C.bodyInk);
      ws.getCell(r, 7).alignment = { vertical: 'middle', horizontal: 'right' };

      ws.getCell(r, 8).value = round2(ms.remainingBalance);
      ws.getCell(r, 8).numFmt = signedCurFmt;
      ws.getCell(r, 8).font = fnt(9, C.deepSlate, { bold: true });
      ws.getCell(r, 8).alignment = { vertical: 'middle', horizontal: 'right' };

      const rem = round2(ms.remainingBalance);
      const statusText = rem > 0.01 ? 'To Receive' : rem < -0.01 ? 'Due to Pay' : 'Settled';
      const stCell = ws.getCell(r, 9);
      stCell.value = statusText;
      stCell.alignment = { vertical: 'middle', horizontal: 'center' };
      styleStatusCell(stCell, statusText);

      applyCardOuterBorder(ws, r, r, 2, 9);
      r += 1;
    });
  }

  const mTotalPaid = analytics.memberSummaries.reduce((s, m) => s + m.totalPaid, 0);
  const mTotalShare = analytics.memberSummaries.reduce((s, m) => s + m.actualFamilyShare, 0);
  const mTotalSettled = analytics.memberSummaries.reduce((s, m) => s + m.settledViaTransfers, 0);
  const mTotalRem = analytics.memberSummaries.reduce((s, m) => s + m.remainingBalance, 0);
  ws.getRow(r).height = 25;
  applyRangeStyle(ws, r, r, 2, 9, C.tealSoft);
  ws.getCell(r, 3).value = 'TOTAL';
  ws.getCell(r, 3).font = fnt(9, C.deepSlate, { bold: true });
  ws.getCell(r, 3).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getCell(r, 4).value = analytics.defaultTotalTravellers;
  ws.getCell(r, 4).numFmt = '#,##0';
  ws.getCell(r, 4).font = fnt(9, C.deepSlate, { bold: true });
  ws.getCell(r, 4).alignment = { vertical: 'middle', horizontal: 'right' };
  for (const [col, val] of [
    [5, mTotalPaid],
    [6, mTotalShare],
    [7, mTotalSettled],
    [8, mTotalRem],
  ] as const) {
    const c = ws.getCell(r, col);
    c.value = round2(val);
    c.numFmt = curFmt;
    c.font = fnt(9, C.deepSlate, { bold: true });
    c.alignment = { vertical: 'middle', horizontal: 'right' };
  }
  const balLabel = Math.abs(mTotalRem) <= 0.05 ? 'Balanced ✓' : 'Check';
  const balCell = ws.getCell(r, 9);
  balCell.value = balLabel;
  balCell.alignment = { vertical: 'middle', horizontal: 'center' };
  balCell.font = fnt(9, Math.abs(mTotalRem) <= 0.05 ? C.greenText : C.amberText, { bold: true });
  applyCardOuterBorder(ws, r, r, 2, 9, C.teal, 'thin', C.teal, 'double');
  r += 2;

  // Section 3: Recent Expenses (Latest 10) — Spending by Category removed per user preference
  applySectionHeader(
    ws,
    r,
    trip.expenses.length > 10
      ? `RECENT EXPENSES  (LATEST 10 OF ${trip.expenses.length})`
      : 'RECENT EXPENSES',
  );
  r += 1;
  ws.getCell(r, 2).value = '#';
  ws.getCell(r, 3).value = 'DESCRIPTION';
  ws.getCell(r, 4).value = 'DATE';
  ws.getCell(r, 5).value = 'CATEGORY';
  ws.getCell(r, 6).value = 'HEADS';
  ws.getCell(r, 7).value = 'AMOUNT';
  ws.getCell(r, 8).value = 'PAID BY';
  ws.getCell(r, 9).value = 'SPLIT TYPE';
  styleDataTableHeader(ws, r, { 2: 'center', 4: 'center', 6: 'right', 7: 'right', 9: 'center' });
  r += 1;

  if (trip.expenses.length === 0) {
    ws.getRow(r).height = 28;
    ws.mergeCells(r, 2, r, 9);
    ws.getCell(r, 2).value = 'No expenses recorded yet. Add bills in TripLedger to populate this report.';
    ws.getCell(r, 2).font = fnt(9, C.mutedInk, { italic: true });
    ws.getCell(r, 2).alignment = { vertical: 'middle', horizontal: 'center' };
    applyRangeStyle(ws, r, r, 2, 9, C.white);
    applyCardOuterBorder(ws, r, r, 2, 9);
    r += 1;
  } else {
    const memberNameById = new Map(trip.members.map((m) => [m.id, m.name]));
    const latest = [...analytics.expensesComputed]
      .sort((a, b) => (b.expense.date || '').localeCompare(a.expense.date || ''))
      .slice(0, 10);

    latest.forEach((ec, idx) => {
      const exp = ec.expense;
      ws.getRow(r).height = 23;
      const bg = idx % 2 === 1 ? C.zebra : C.white;
      applyRangeStyle(ws, r, r, 2, 9, bg, { bottom: thinSide() });

      ws.getCell(r, 2).value = idx + 1;
      ws.getCell(r, 2).font = fnt(9, C.mutedInk);
      ws.getCell(r, 2).alignment = { vertical: 'middle', horizontal: 'center' };

      ws.getCell(r, 3).value = exp.description;
      ws.getCell(r, 3).font = fnt(9, C.deepSlate, { bold: true });
      ws.getCell(r, 3).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

      ws.getCell(r, 4).value = exp.date;
      ws.getCell(r, 4).font = fnt(9, C.mutedInk);
      ws.getCell(r, 4).alignment = { vertical: 'middle', horizontal: 'center' };

      ws.getCell(r, 5).value = exp.category;
      ws.getCell(r, 5).font = fnt(9, C.bodyInk);
      ws.getCell(r, 5).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

      ws.getCell(r, 6).value = ec.totalHeads;
      ws.getCell(r, 6).numFmt = '#,##0';
      ws.getCell(r, 6).font = fnt(9, C.bodyInk);
      ws.getCell(r, 6).alignment = { vertical: 'middle', horizontal: 'right' };

      ws.getCell(r, 7).value = round2(exp.amount);
      ws.getCell(r, 7).numFmt = curFmt;
      ws.getCell(r, 7).font = fnt(9, C.deepSlate, { bold: true });
      ws.getCell(r, 7).alignment = { vertical: 'middle', horizontal: 'right' };

      const payer =
        exp.paidBy === 'Common Pool'
          ? 'Common Pool'
          : memberNameById.get(exp.paidBy) ?? 'Member';
      ws.getCell(r, 8).value = payer;
      ws.getCell(r, 8).font = fnt(9, C.bodyInk);
      ws.getCell(r, 8).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

      const splitLabel = exp.isPartialSplit ? 'Partial Split' : 'Full Group';
      const spCell = ws.getCell(r, 9);
      spCell.value = splitLabel;
      spCell.alignment = { vertical: 'middle', horizontal: 'center' };
      styleStatusCell(spCell, splitLabel);

      applyCardOuterBorder(ws, r, r, 2, 9);
      r += 1;
    });

    if (trip.expenses.length > 10) {
      ws.getRow(r).height = 20;
      ws.mergeCells(r, 2, r, 9);
      ws.getCell(r, 2).value = `Showing latest 10 of ${trip.expenses.length} expenses. Open the "Common Expense Log" tab for the complete ledger.`;
      ws.getCell(r, 2).font = fnt(8, C.mutedInk, { italic: true });
      ws.getCell(r, 2).alignment = { vertical: 'middle', horizontal: 'center' };
      applyRangeStyle(ws, r, r, 2, 9, C.white);
      applyCardOuterBorder(ws, r, r, 2, 9, C.border, 'thin', C.medBorder, 'thin');
      r += 1;
    }
  }

  // Spacer
  ws.getRow(r).height = 14;
  r += 1;

  // Brand Showcase Footer CTA Banner
  const footerRow = r;
  ws.getRow(footerRow).height = 38;
  ws.mergeCells(footerRow, 2, footerRow, 6);
  ws.mergeCells(footerRow, 7, footerRow, 9);
  applyRangeStyle(ws, footerRow, footerRow, 2, 6, C.deepSlate, {
    top: { style: 'medium', color: { argb: C.teal } },
  });
  applyRangeStyle(ws, footerRow, footerRow, 7, 9, C.teal, {
    top: { style: 'medium', color: { argb: C.teal } },
  });
  const fTitle = ws.getCell(footerRow, 2);
  fTitle.value = 'TripLedger  ·  Plan, split & settle group trips free.';
  fTitle.font = fnt(13, C.white, { bold: true });
  fTitle.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  const fCta = ws.getCell(footerRow, 7);
  fCta.value = {
    text: 'Try TripLedger Free  ↗',
    hyperlink: TRIPLEDGER_SITE_URL,
  };
  fCta.font = fnt(11, C.white, { bold: true });
  fCta.alignment = { vertical: 'middle', horizontal: 'center' };
  r += 1;

  const footerMetaRow = r;
  ws.getRow(footerMetaRow).height = 22;
  ws.mergeCells(footerMetaRow, 2, footerMetaRow, 6);
  ws.mergeCells(footerMetaRow, 7, footerMetaRow, 9);
  applyRangeStyle(ws, footerMetaRow, footerMetaRow, 2, 9, C.slateBar, {
    bottom: { style: 'thin', color: { argb: C.deepSlate } },
  });
  const fmLeft = ws.getCell(footerMetaRow, 2);
  fmLeft.value = 'Pool advances, partial headcount splits & minimum Who-Pays-Whom settlements';
  fmLeft.font = fnt(8, C.footerMuted);
  fmLeft.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  const fmRight = ws.getCell(footerMetaRow, 7);
  fmRight.value = {
    text: 'Share Feedback / Report Issue  ↗',
    hyperlink: TRIPLEDGER_FEEDBACK_URL,
  };
  fmRight.font = fnt(8, C.mintLink, { bold: true, underline: true });
  fmRight.alignment = { vertical: 'middle', horizontal: 'center' };
  r += 1;

  ws.getRow(r).height = 14;

  // Fill outer margin gutters A and J + blank spacer rows cleanly with canvas color
  for (let rr = 1; rr <= r; rr++) {
    for (let cc = 1; cc <= 10; cc++) {
      const cell = ws.getCell(rr, cc);
      if (!cell.fill) {
        cell.fill = solidFill(C.canvas);
      }
    }
  }

  // Nice print setup (fit to 1 page wide!)
  ws.pageSetup = {
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: { left: 0.3, right: 0.3, top: 0.35, bottom: 0.35, header: 0.2, footer: 0.2 },
  };
}

function copyAndStyleDataSheet(
  XLSX: XLSXModule,
  srcWs: XLSXTypes.WorkSheet,
  dstWs: Worksheet,
  sheetName: string,
) {
  const ref = srcWs['!ref'];
  if (!ref) return;
  const range = XLSX.utils.decode_range(ref);
  const colWidths = srcWs['!cols'] ?? [];

  dstWs.views = [{ state: 'frozen', ySplit: 4, showGridLines: true }];

  // Apply column widths generously
  for (let c = 0; c <= range.e.c; c++) {
    const w = colWidths[c]?.wch;
    dstWs.getColumn(c + 1).width = w ? Math.max(w, 10) : 14;
  }

  // Copy exact values, formulas & number formats (preserving round-trip import compatibility!)
  for (let r = range.s.r; r <= range.e.r; r++) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const srcCell = srcWs[addr] as XLSXTypes.CellObject | undefined;
      if (!srcCell) continue;
      const dstCell = dstWs.getCell(r + 1, c + 1);
      if (srcCell.f) {
        dstCell.value = {
          formula: srcCell.f,
          result: srcCell.v as string | number | boolean | undefined,
        };
      } else {
        dstCell.value = srcCell.v as string | number | boolean | undefined;
      }
      if (typeof srcCell.z === 'string') dstCell.numFmt = srcCell.z;
    }
  }

  // Styled banner row 1 across visible width (capped cleanly so wide split matrix stays neat)
  const bannerEndCol =
    sheetName === 'Common Expense Log' ? Math.min(range.e.c + 1, 14) : range.e.c + 1;
  dstWs.getRow(1).height = 30;
  for (let c = 1; c <= bannerEndCol; c++) {
    const cell = dstWs.getCell(1, c);
    cell.fill = solidFill(C.deepSlate);
    cell.font = fnt(12, C.white, { bold: true });
    cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    cell.border = { bottom: { style: 'medium', color: { argb: C.teal } } };
  }
  // Right-side TripLedger brand tag on Row 1 if space allows
  if (bannerEndCol >= 5 && !dstWs.getCell(1, bannerEndCol).value) {
    const brandTag = dstWs.getCell(1, bannerEndCol);
    brandTag.value = { text: 'TripLedger  ↗', hyperlink: TRIPLEDGER_SITE_URL };
    brandTag.font = fnt(10, C.mintLink, { bold: true, underline: true });
    brandTag.alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };
  }

  // Style row 2 softly (metadata row)
  dstWs.getRow(2).height = 20;
  for (let c = 1; c <= bannerEndCol; c++) {
    const cell = dstWs.getCell(2, c);
    if (cell.value !== undefined && cell.value !== null && cell.value !== '') {
      cell.font = fnt(10, C.deepSlate, { bold: c <= 2 });
      cell.fill = solidFill(C.tealSoft);
      cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      cell.border = { bottom: thinSide(C.medBorder) };
    }
  }

  // Coastal Teal Table Header Row 4
  dstWs.getRow(4).height = 24;
  for (let c = 1; c <= range.e.c + 1; c++) {
    const cell = dstWs.getCell(4, c);
    if (cell.value !== undefined && cell.value !== null && cell.value !== '') {
      cell.fill = solidFill(C.teal);
      cell.font = fnt(9, C.white, { bold: true });
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = {
        top: thinSide(C.tealDark),
        bottom: thinSide(C.tealDark),
        left: thinSide(C.tealDark),
        right: thinSide(C.tealDark),
      };
    }
  }

  // Subtle zebra striping, borders & bold TOTAL rows for rows >= 5
  for (let r = 5; r <= range.e.r + 1; r++) {
    const row = dstWs.getRow(r);
    const firstVal = String(row.getCell(1).value ?? '').toUpperCase();
    const isTotal = firstVal === 'TOTAL';
    const isSubHeading =
      firstVal.startsWith('SECTION ') || firstVal.startsWith('SUMMARY');

    if (isSubHeading) {
      row.height = 24;
      for (let c = 1; c <= bannerEndCol; c++) {
        const cell = row.getCell(c);
        cell.fill = solidFill(C.deepSlate);
        cell.font = fnt(10, C.white, { bold: true });
        cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      }
      continue;
    }

    // Secondary header rows on Summary & Settlement tabs
    if (
      (sheetName === 'Settlement & Live Report' && (r === 8 || r === 34)) ||
      (sheetName === 'Expense & Summary' && r === 34)
    ) {
      row.height = 24;
      for (let c = 1; c <= bannerEndCol; c++) {
        const cell = row.getCell(c);
        if (cell.value !== undefined && cell.value !== null && cell.value !== '') {
          cell.fill = solidFill(C.teal);
          cell.font = fnt(9, C.white, { bold: true });
          cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
          cell.border = {
            top: thinSide(C.tealDark),
            bottom: thinSide(C.tealDark),
            left: thinSide(C.tealDark),
            right: thinSide(C.tealDark),
          };
        }
      }
      continue;
    }

    const rowBg = isTotal ? C.tealSoft : r % 2 === 0 ? C.zebra : C.white;
    for (let c = 1; c <= Math.min(range.e.c + 1, 14); c++) {
      const cell = row.getCell(c);
      if (cell.value !== undefined && cell.value !== null && cell.value !== '') {
        if (!cell.fill) cell.fill = solidFill(rowBg);
        cell.font = fnt(9, isTotal ? C.deepSlate : C.bodyInk, { bold: isTotal });
        cell.border = {
          top: isTotal ? thinSide(C.teal) : thinSide(C.border),
          bottom: isTotal
            ? { style: 'double', color: { argb: C.teal } }
            : thinSide(C.border),
          left: thinSide(C.border),
          right: thinSide(C.border),
        };
        if (!cell.alignment) {
          cell.alignment = { vertical: 'middle' };
        }
      }
    }
  }
}

type XLSXModule = typeof import('xlsx');

export async function buildStyledExcelBuffer(
  trip: TripState,
  XLSX: XLSXModule,
  formulaWb: XLSXTypes.WorkBook,
): Promise<Uint8Array> {
  const ExcelJS = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'TripLedger';
  wb.company = 'TripLedger';
  wb.created = new Date();
  wb.modified = new Date();

  // Tab 0 (Front Page): Stunning TripLedger Branded Dashboard
  const dash = wb.addWorksheet('Trip Dashboard', {
    properties: { tabColor: { argb: C.teal } },
  });
  buildDashboardSheet(dash, trip);

  // Tabs 1-5: Copy exact formula structure & values with matching TripLedger styling
  const tabColors: Record<string, string> = {
    Settings: C.deepSlate,
    'Pool Contributions': C.emerald,
    'Common Expense Log': C.ocean,
    'Expense & Summary': C.amber,
    'Settlement & Live Report': C.tealDark,
  };

  for (const sheetName of formulaWb.SheetNames) {
    const srcWs = formulaWb.Sheets[sheetName];
    if (!srcWs) continue;
    const dstWs = wb.addWorksheet(sheetName, {
      properties: {
        tabColor: { argb: tabColors[sheetName] ?? C.teal },
      },
    });
    copyAndStyleDataSheet(XLSX, srcWs, dstWs, sheetName);
  }

  const buffer = await wb.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}
