import type { jsPDF } from 'jspdf';
import { TripAnalytics, TripState } from '../types/trip';
import { computeTripAnalytics, round2 } from './calculations';
import { exportBinaryFile } from './nativeBridge';

type AutoTableDoc = jsPDF & {
  lastAutoTable?: { finalY: number };
};

const SITE_URL = 'https://tripledger.trip-portal.workers.dev/';
const SITE_DISPLAY = 'tripledger.trip-portal.workers.dev';
const FEEDBACK_URL = 'https://forms.gle/Nnpv5G4ggEgiDK4Z9';
const FEEDBACK_DISPLAY = 'forms.gle/Nnpv5G4ggEgiDK4Z9';

const TEAL_DARK: [number, number, number] = [15, 118, 110]; // #0F766E
const TEAL_DEEP: [number, number, number] = [11, 46, 49]; // #0B2E31
const TEAL_MINT: [number, number, number] = [94, 234, 212]; // #5EEAD4
const TEAL_SOFT: [number, number, number] = [240, 253, 250]; // #F0FDFA
const TEAL_BORDER: [number, number, number] = [153, 246, 228]; // #99F6E4
const SLATE_900: [number, number, number] = [15, 23, 42];
const SLATE_700: [number, number, number] = [51, 65, 85];
const SLATE_500: [number, number, number] = [100, 116, 139];
const SLATE_300: [number, number, number] = [203, 213, 225];
const SLATE_200: [number, number, number] = [226, 232, 240];
const SLATE_100: [number, number, number] = [241, 245, 249];
const SLATE_50: [number, number, number] = [248, 250, 252];
const EMERALD_700: [number, number, number] = [4, 120, 87];
const ROSE_700: [number, number, number] = [190, 18, 60];
const AMBER_700: [number, number, number] = [180, 83, 9];
const AMBER_500: [number, number, number] = [217, 119, 6];

const CHART_PALETTE: Array<[number, number, number]> = [
  [15, 118, 110], // Teal
  [2, 132, 199], // Sky
  [217, 119, 6], // Amber
  [124, 58, 237], // Violet
  [225, 29, 72], // Rose
  [5, 150, 105], // Emerald
  [234, 88, 12], // Orange
  [71, 85, 105], // Slate
];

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

/**
 * Draws the TripLedger geometric Compass-Ledger badge cleanly at any size (vector crisp).
 */
function drawTripLedgerVectorLogo(
  doc: AutoTableDoc,
  x: number,
  y: number,
  size: number,
) {
  const s = size / 100;
  // Rounded square backdrop
  doc.setFillColor(...TEAL_DARK);
  doc.setDrawColor(...TEAL_MINT);
  doc.setLineWidth(Math.max(0.25, 1.5 * s));
  doc.roundedRect(x, y, size, size, 22 * s, 22 * s, 'FD');

  // Compass top ring
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(Math.max(0.3, 3.2 * s));
  doc.circle(x + 50 * s, y + 19 * s, 3.6 * s, 'S');

  // Compass outer ring
  doc.setLineWidth(Math.max(0.45, 5.2 * s));
  doc.circle(x + 48 * s, y + 52 * s, 25 * s, 'S');

  // North-East mint pointer & South-West white pointer
  doc.setFillColor(...TEAL_MINT);
  doc.triangle(
    x + 63 * s,
    y + 37 * s,
    x + 41 * s,
    y + 47 * s,
    x + 50 * s,
    y + 56 * s,
    'F',
  );
  doc.setFillColor(255, 255, 255);
  doc.triangle(
    x + 33 * s,
    y + 67 * s,
    x + 41 * s,
    y + 47 * s,
    x + 50 * s,
    y + 56 * s,
    'F',
  );

  // Corner ledger card
  doc.setFillColor(...TEAL_DEEP);
  doc.setDrawColor(...TEAL_MINT);
  doc.setLineWidth(Math.max(0.35, 3.4 * s));
  doc.roundedRect(
    x + 49 * s,
    y + 53 * s,
    31 * s,
    29 * s,
    5 * s,
    5 * s,
    'FD',
  );

  // Ledger lines
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(Math.max(0.25, 3 * s));
  doc.line(x + 56 * s, y + 62 * s, x + 73 * s, y + 62 * s);
  doc.setDrawColor(...TEAL_MINT);
  doc.line(x + 56 * s, y + 69 * s, x + 70 * s, y + 69 * s);
  doc.line(x + 56 * s, y + 76 * s, x + 65 * s, y + 76 * s);
}

/**
 * Draws a crisp polygonal donut wedge segment between startDeg and endDeg.
 */
function drawDonutWedge(
  doc: AutoTableDoc,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startDeg: number,
  endDeg: number,
  color: [number, number, number],
) {
  const sweep = endDeg - startDeg;
  if (sweep <= 0.2) return;
  const steps = Math.max(4, Math.ceil(sweep / 4));
  const rad = (deg: number) => ((deg - 90) * Math.PI) / 180;

  const points: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const a = rad(startDeg + (sweep * i) / steps);
    points.push([cx + outerR * Math.cos(a), cy + outerR * Math.sin(a)]);
  }
  for (let i = steps; i >= 0; i--) {
    const a = rad(startDeg + (sweep * i) / steps);
    points.push([cx + innerR * Math.cos(a), cy + innerR * Math.sin(a)]);
  }

  doc.setFillColor(...color);
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(0.35);

  // Build path using lines() relative vectors from points[0]
  const vectors: Array<[number, number]> = [];
  for (let i = 1; i < points.length; i++) {
    vectors.push([points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]]);
  }
  doc.lines(vectors, points[0][0], points[0][1], [1, 1], 'FD', true);
}

function ensureSpace(doc: AutoTableDoc, currentY: number, neededMm: number): number {
  const pageHeight = doc.internal.pageSize.getHeight();
  if (currentY + neededMm > pageHeight - 20) {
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
  const nextY = ensureSpace(doc, y, 22);
  doc.setFillColor(...TEAL_DARK);
  doc.roundedRect(15, nextY, 2.8, subtitle ? 10 : 6, 0.8, 0.8, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...SLATE_900);
  doc.text(pdfSafeText(title), 20.5, nextY + 4.5);

  if (subtitle) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.3);
    doc.setTextColor(...SLATE_500);
    doc.text(pdfSafeText(subtitle), 20.5, nextY + 9.4);
    return nextY + 14.5;
  }
  return nextY + 10;
}

function getDateSpanLabel(trip: TripState): string {
  const dates = [
    ...trip.expenses.map((e) => e.date),
    ...trip.poolDeposits.map((d) => d.date),
  ]
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  if (dates.length === 0) return '';
  const fmt = (iso: string) => {
    const dt = new Date(`${iso}T00:00:00`);
    return Number.isNaN(dt.getTime())
      ? iso
      : dt.toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' });
  };
  const first = dates[0];
  const last = dates[dates.length - 1];
  return first === last ? fmt(first) : `${fmt(first)} - ${fmt(last)}`;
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
  const marginX = 15;
  const contentWidth = pageWidth - marginX * 2; // 180

  const memberNameById: Record<string, string> = { 'Common Pool': 'Common Pool' };
  for (const m of trip.members) memberNameById[m.id] = m.name;

  // =========================================================================
  // PAGE 1 BRAND MASTHEAD (BIG LOGO + CLICKABLE APP LINK + FEEDBACK REQUEST)
  // =========================================================================
  doc.setFillColor(...TEAL_DARK);
  doc.rect(0, 0, pageWidth, 3.5, 'F');

  const brandBoxY = 10;
  const brandBoxH = 25;
  doc.setFillColor(...TEAL_DEEP);
  doc.roundedRect(marginX, brandBoxY, contentWidth, brandBoxH, 3.2, 3.2, 'F');

  // Vector Logo + Comparative Big App Name
  const logoSize = 15;
  const logoX = marginX + 5;
  const logoY = brandBoxY + 5;
  drawTripLedgerVectorLogo(doc, logoX, logoY, logoSize);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(255, 255, 255);
  doc.text('TripLedger', logoX + logoSize + 4.5, brandBoxY + 13.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...TEAL_MINT);
  doc.text(
    'Offline Group & Family Expense Settlement Report',
    logoX + logoSize + 4.5,
    brandBoxY + 19.5,
  );

  // Make Logo + Big App Name area clickable to Website
  doc.link(logoX, logoY, 82, logoSize, { url: SITE_URL });

  // Right-side Website Link CTA Button inside masthead
  const siteBtnW = 54;
  const siteBtnH = 10;
  const siteBtnX = marginX + contentWidth - siteBtnW - 4.5;
  const siteBtnY = brandBoxY + 7.5;
  doc.setFillColor(15, 118, 110);
  doc.setDrawColor(...TEAL_MINT);
  doc.setLineWidth(0.35);
  doc.roundedRect(siteBtnX, siteBtnY, siteBtnW, siteBtnH, 2.2, 2.2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(255, 255, 255);
  doc.text('Open TripLedger Web ->', siteBtnX + siteBtnW / 2, siteBtnY + 4.4, {
    align: 'center',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(...TEAL_MINT);
  doc.text(SITE_DISPLAY, siteBtnX + siteBtnW / 2, siteBtnY + 8.1, {
    align: 'center',
  });
  doc.link(siteBtnX, siteBtnY, siteBtnW, siteBtnH, { url: SITE_URL });

  // Directly below Masthead: Clickable Feedback Request Strip
  const fbBoxY = brandBoxY + brandBoxH + 3.5;
  const fbBoxH = 11.5;
  doc.setFillColor(...TEAL_SOFT);
  doc.setDrawColor(...TEAL_BORDER);
  doc.setLineWidth(0.35);
  doc.roundedRect(marginX, fbBoxY, contentWidth, fbBoxH, 2.4, 2.4, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...SLATE_900);
  doc.text('Share Feedback:', marginX + 4.5, fbBoxY + 5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...SLATE_700);
  doc.text(
    'Found TripLedger helpful? Tell us what to improve next ->',
    marginX + 31.5,
    fbBoxY + 5,
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...TEAL_DARK);
  const fbLinkLabel = `Open Feedback Form (${FEEDBACK_DISPLAY})`;
  doc.textWithLink(fbLinkLabel, marginX + 4.5, fbBoxY + 9.3, { url: FEEDBACK_URL });
  const fbLinkW = doc.getTextWidth(fbLinkLabel);
  doc.setDrawColor(...TEAL_DARK);
  doc.setLineWidth(0.25);
  doc.line(marginX + 4.5, fbBoxY + 9.9, marginX + 4.5 + fbLinkW, fbBoxY + 9.9);
  // Also make the entire feedback bar clickable for mobile PDF tap ease
  doc.link(marginX, fbBoxY, contentWidth, fbBoxH, { url: FEEDBACK_URL });

  // =========================================================================
  // TRIP TITLE & METADATA HEADER
  // =========================================================================
  let y = fbBoxY + fbBoxH + 9;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...TEAL_DARK);
  doc.text('FINAL TRIP EXPENSE & SETTLEMENT SUMMARY', marginX, y);

  y += 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18.5);
  doc.setTextColor(...SLATE_900);
  doc.text(pdfSafeText(trip.tripName || 'Trip Report'), marginX, y);

  const generatedAt = new Date().toLocaleString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const dateSpan = getDateSpanLabel(trip);
  const metaParts = [
    `${analytics.activeLeadsCount} Family Leads`,
    `${analytics.defaultTotalTravellers} Travellers`,
    `${trip.expenses.length} Bills`,
    ...(dateSpan ? [dateSpan] : []),
    `Generated ${generatedAt}`,
  ];

  y += 5.8;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_500);
  doc.text(pdfSafeText(metaParts.join('  |  ')), marginX, y);

  y += 4;
  doc.setDrawColor(...SLATE_200);
  doc.setLineWidth(0.35);
  doc.line(marginX, y, pageWidth - marginX, y);
  y += 7;

  // =========================================================================
  // SECTION 1: SPACIOUS EXECUTIVE SUMMARY KPI CARDS (2 x 3 GRID)
  // =========================================================================
  const cardGap = 4.5;
  const cardW = (contentWidth - cardGap * 2) / 3;
  const cardH = 22.5;

  const kpis: Array<{
    label: string;
    value: string;
    sub: string;
    accent: [number, number, number];
  }> = [
    {
      label: 'Total Trip Expense',
      value: formatPdfAmount(analytics.totalTripExpense, trip.currency),
      sub: `${trip.expenses.length} bills | ${formatPdfAmount(analytics.directOutOfPocket, trip.currency)} direct`,
      accent: SLATE_900,
    },
    {
      label: 'Avg Per-Person Cost',
      value: formatPdfAmount(analytics.avgPerPersonCost, trip.currency),
      sub: `Across ${analytics.defaultTotalTravellers} travellers (${analytics.activeLeadsCount} leads)`,
      accent: TEAL_DARK,
    },
    {
      label: 'Common Pool Collected',
      value: formatPdfAmount(analytics.totalPoolCollected, trip.currency),
      sub: `${trip.poolDeposits.length} deposits | ${formatPdfAmount(analytics.paidFromPool, trip.currency)} spent`,
      accent: [2, 132, 199],
    },
    {
      label: 'Remaining Pool Cash',
      value: formatPdfAmount(analytics.remainingPoolCash, trip.currency),
      sub:
        round2(analytics.remainingPoolCash) < 0
          ? 'Pool overdrawn (needs top-up)'
          : 'Unspent cash held in pool',
      accent: round2(analytics.remainingPoolCash) < 0 ? ROSE_700 : TEAL_DARK,
    },
    {
      label: 'Settled So Far',
      value: formatPdfAmount(analytics.totalSettledSoFar, trip.currency),
      sub: `${analytics.settledTransferItems.length} completed transfer(s)`,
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
    doc.roundedRect(x, cy, cardW, cardH, 2.5, 2.5, 'FD');

    // Top subtle accent bar
    doc.setFillColor(...kpi.accent);
    doc.roundedRect(x + 3.5, cy + 2.8, 10, 1.1, 0.5, 0.5, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(...SLATE_500);
    doc.text(pdfSafeText(kpi.label), x + 3.5, cy + 7.8);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(...kpi.accent);
    doc.text(pdfSafeText(kpi.value), x + 3.5, cy + 14.2);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...SLATE_500);
    doc.text(pdfSafeText(kpi.sub), x + 3.5, cy + 19.3, { maxWidth: cardW - 7 });
  });

  y += cardH * 2 + cardGap + 10;

  // =========================================================================
  // SECTION 2: VISUALIZATIONS (FUNDING + SETTLEMENT BARS + DONUT + PAID/SHARE)
  // =========================================================================
  const activeCategories = analytics.categorySummaries
    .filter((c) => c.totalSpent > 0)
    .slice()
    .sort((a, b) => b.totalSpent - a.totalSpent);

  if (
    analytics.totalTripExpense > 0 ||
    analytics.totalPoolCollected > 0 ||
    analytics.memberSummaries.length > 0
  ) {
    y = ensureSpace(doc, y, 42);
    y = drawSectionHeading(
      doc,
      y,
      'Spend & Balance Visualizations',
      'Funding split, settlement completion, category share donut, and family paid vs. fair share',
    );

    // 2A. Funding Mix + Settlement Progress Bar Card
    const barCardH = 29;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...SLATE_200);
    doc.setLineWidth(0.3);
    doc.roundedRect(marginX, y, contentWidth, barCardH, 2.6, 2.6, 'FD');

    const halfW = (contentWidth - 18) / 2;
    const fx = marginX + 5;
    const sx = marginX + halfW + 13;

    // Left bar: Pool vs Direct Funding
    const poolPaidAmt = Math.max(0, round2(analytics.paidFromPool));
    const directPaidAmt = Math.max(0, round2(analytics.directOutOfPocket));
    const fundTotal = Math.max(1, poolPaidAmt + directPaidAmt);
    const poolPct = Math.round((poolPaidAmt / fundTotal) * 100);
    const directPct = analytics.totalTripExpense > 0 ? 100 - poolPct : 0;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.4);
    doc.setTextColor(...SLATE_900);
    doc.text('How Bills Were Paid', fx, y + 6.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(...SLATE_500);
    doc.text(
      pdfSafeText(
        `Pool ${poolPct}%  |  Direct ${directPct}%`,
      ),
      fx + halfW,
      y + 6.5,
      { align: 'right' },
    );

    doc.setFillColor(...SLATE_100);
    doc.roundedRect(fx, y + 9.2, halfW, 5.2, 1.5, 1.5, 'F');
    if (analytics.totalTripExpense > 0) {
      const pw = (poolPaidAmt / fundTotal) * halfW;
      if (pw > 0.5) {
        doc.setFillColor(...TEAL_DARK);
        doc.roundedRect(fx, y + 9.2, pw, 5.2, 1.5, 1.5, 'F');
      }
      const dw = halfW - pw;
      if (dw > 0.5) {
        doc.setFillColor(...SLATE_700);
        doc.roundedRect(fx + pw, y + 9.2, dw, 5.2, 1.5, 1.5, 'F');
      }
    }

    // Legend under funding bar
    doc.setFillColor(...TEAL_DARK);
    doc.circle(fx + 1.5, y + 19.3, 1.3, 'F');
    doc.setFontSize(7.3);
    doc.setTextColor(...SLATE_700);
    doc.text(
      pdfSafeText(`Common Pool: ${formatPdfAmount(poolPaidAmt, trip.currency)}`),
      fx + 4.5,
      y + 20.2,
    );

    doc.setFillColor(...SLATE_700);
    doc.circle(fx + 1.5, y + 24.3, 1.3, 'F');
    doc.text(
      pdfSafeText(`Direct Out-of-Pocket: ${formatPdfAmount(directPaidAmt, trip.currency)}`),
      fx + 4.5,
      y + 25.2,
    );

    // Divider line
    doc.setDrawColor(...SLATE_200);
    doc.line(marginX + contentWidth / 2, y + 4.5, marginX + contentWidth / 2, y + barCardH - 4.5);

    // Right bar: Settlement Completion
    const settledAmt = Math.max(0, round2(analytics.totalSettledSoFar));
    const pendingAmt = Math.max(0, round2(analytics.remainingUnsettledTransfers));
    const totalTransfersAmt = settledAmt + pendingAmt;
    const settledRatio =
      totalTransfersAmt <= 0 ? 1 : Math.min(1, settledAmt / totalTransfersAmt);
    const settledPct = Math.round(settledRatio * 100);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.4);
    doc.setTextColor(...SLATE_900);
    doc.text('Settlement Completion', sx, y + 6.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...(pendingAmt <= 0 ? EMERALD_700 : AMBER_700));
    doc.text(`${settledPct}% Settled`, sx + halfW, y + 6.5, { align: 'right' });

    doc.setFillColor(254, 243, 199); // soft amber background
    doc.roundedRect(sx, y + 9.2, halfW, 5.2, 1.5, 1.5, 'F');
    if (settledRatio > 0) {
      doc.setFillColor(...EMERALD_700);
      doc.roundedRect(sx, y + 9.2, Math.max(3, settledRatio * halfW), 5.2, 1.5, 1.5, 'F');
    }

    doc.setFillColor(...EMERALD_700);
    doc.circle(sx + 1.5, y + 19.3, 1.3, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.3);
    doc.setTextColor(...SLATE_700);
    doc.text(
      pdfSafeText(`Settled Transfers: ${formatPdfAmount(settledAmt, trip.currency)}`),
      sx + 4.5,
      y + 20.2,
    );

    doc.setFillColor(...AMBER_500);
    doc.circle(sx + 1.5, y + 24.3, 1.3, 'F');
    doc.text(
      pdfSafeText(`Remaining Pending: ${formatPdfAmount(pendingAmt, trip.currency)}`),
      sx + 4.5,
      y + 25.2,
    );

    y += barCardH + 7;

    // 2B. Side-by-Side Donut Chart Card & Paid vs Fair Share Card
    const donutSlices = (() => {
      if (activeCategories.length <= 6) return activeCategories;
      const top5 = activeCategories.slice(0, 5);
      const rest = activeCategories.slice(5);
      const restSpent = rest.reduce((s, c) => s + c.totalSpent, 0);
      const restAvg = rest.reduce((s, c) => s + c.avgPerPerson, 0);
      const restPct = rest.reduce((s, c) => s + c.percentOfTotal, 0);
      return [
        ...top5,
        {
          category: `Other (${rest.length})`,
          totalSpent: restSpent,
          avgPerPerson: restAvg,
          percentOfTotal: restPct,
        },
      ];
    })();

    const maxMembersVisible = Math.min(analytics.memberSummaries.length, 10);
    const donutCardNeedH = Math.max(66, 46 + donutSlices.length * 6.5);
    const memberCardNeedH = Math.max(66, 18 + maxMembersVisible * 9.2);
    const dualCardH = Math.max(donutCardNeedH, memberCardNeedH);

    y = ensureSpace(doc, y, dualCardH + 6);

    const cardColGap = 6;
    const leftW = (contentWidth - cardColGap) * 0.48;
    const rightW = contentWidth - cardColGap - leftW;
    const leftX = marginX;
    const rightX = marginX + leftW + cardColGap;

    // Left Card: Category Spend Donut Chart + Legend
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...SLATE_200);
    doc.setLineWidth(0.3);
    doc.roundedRect(leftX, y, leftW, dualCardH, 2.6, 2.6, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...SLATE_900);
    doc.text('Category Spend Share', leftX + 5, y + 7.5);

    if (donutSlices.length === 0 || analytics.totalTripExpense <= 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...SLATE_500);
      doc.text('No expenses recorded yet.', leftX + 5, y + 18);
    } else {
      const cx = leftX + leftW / 2;
      const cy = y + 29;
      const outerR = 16.5;
      const innerR = 9.5;
      let startDeg = 0;

      donutSlices.forEach((cs, idx) => {
        const sweep =
          idx === donutSlices.length - 1
            ? 360 - startDeg
            : (cs.totalSpent / Math.max(1, analytics.totalTripExpense)) * 360;
        const color = CHART_PALETTE[idx % CHART_PALETTE.length];
        drawDonutWedge(doc, cx, cy, outerR, innerR, startDeg, startDeg + sweep, color);
        startDeg += sweep;
      });

      // Center Total inside Donut Hole
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.2);
      doc.setTextColor(...SLATE_500);
      doc.text('TOTAL', cx, cy - 1.2, { align: 'center' });
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.4);
      doc.setTextColor(...SLATE_900);
      doc.text(
        pdfSafeText(formatPdfAmount(analytics.totalTripExpense, trip.currency)),
        cx,
        cy + 3.2,
        { align: 'center' },
      );

      // Clean Color Legend below Donut
      let legY = y + 51;
      donutSlices.forEach((cs, idx) => {
        const color = CHART_PALETTE[idx % CHART_PALETTE.length];
        const pct = (cs.percentOfTotal * 100).toFixed(1);
        doc.setFillColor(...color);
        doc.roundedRect(leftX + 5, legY - 2.6, 2.8, 2.8, 0.6, 0.6, 'F');

        const label =
          cs.category.length > 20 ? `${cs.category.slice(0, 18)}..` : cs.category;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(...SLATE_900);
        doc.text(pdfSafeText(label), leftX + 9.5, legY);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.3);
        doc.setTextColor(...SLATE_700);
        doc.text(
          pdfSafeText(`${formatPdfAmount(cs.totalSpent, trip.currency)} (${pct}%)`),
          leftX + leftW - 5,
          legY,
          { align: 'right' },
        );
        legY += 6.2;
      });
    }

    // Right Card: Family Paid vs. Fair Share Comparison
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...SLATE_200);
    doc.setLineWidth(0.3);
    doc.roundedRect(rightX, y, rightW, dualCardH, 2.6, 2.6, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...SLATE_900);
    doc.text('Paid vs. Fair Share', rightX + 5, y + 7.5);

    // Legend top-right of card
    doc.setFillColor(...SLATE_700);
    doc.roundedRect(rightX + rightW - 36, y + 5.2, 2.8, 2.5, 0.5, 0.5, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...SLATE_500);
    doc.text('Paid', rightX + rightW - 32, y + 7.3);

    doc.setFillColor(...TEAL_DARK);
    doc.roundedRect(rightX + rightW - 21, y + 5.2, 2.8, 2.5, 0.5, 0.5, 'F');
    doc.text('Share', rightX + rightW - 17, y + 7.3);

    const maxMemberVal = Math.max(
      1,
      ...analytics.memberSummaries.map((m) =>
        Math.max(m.totalPaid, m.actualFamilyShare),
      ),
    );
    const barW = rightW - 10;
    let ry = y + 14.5;

    for (const ms of analytics.memberSummaries.slice(0, 10)) {
      const mName =
        ms.member.name.length > 20
          ? `${ms.member.name.slice(0, 18)}..`
          : ms.member.name;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.6);
      doc.setTextColor(...SLATE_900);
      doc.text(
        pdfSafeText(`${mName} (${ms.member.defaultHeadcount}h)`),
        rightX + 5,
        ry,
      );

      const remText = formatPdfAmount(ms.remainingBalance, trip.currency, true);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.4);
      if (round2(ms.remainingBalance) > 0) doc.setTextColor(...EMERALD_700);
      else if (round2(ms.remainingBalance) < 0) doc.setTextColor(...ROSE_700);
      else doc.setTextColor(...SLATE_500);
      doc.text(pdfSafeText(remText), rightX + rightW - 5, ry, { align: 'right' });

      // Paid track + bar
      doc.setFillColor(...SLATE_100);
      doc.roundedRect(rightX + 5, ry + 1.5, barW, 1.8, 0.6, 0.6, 'F');
      const paidW = Math.max(1.8, (ms.totalPaid / maxMemberVal) * barW);
      doc.setFillColor(...SLATE_700);
      doc.roundedRect(rightX + 5, ry + 1.5, paidW, 1.8, 0.6, 0.6, 'F');

      // Share track + bar
      doc.setFillColor(...SLATE_100);
      doc.roundedRect(rightX + 5, ry + 3.8, barW, 1.8, 0.6, 0.6, 'F');
      const shareW = Math.max(1.8, (ms.actualFamilyShare / maxMemberVal) * barW);
      doc.setFillColor(...TEAL_DARK);
      doc.roundedRect(rightX + 5, ry + 3.8, shareW, 1.8, 0.6, 0.6, 'F');

      ry += 9.1;
    }

    y += dualCardH + 11;
  }

  // =========================================================================
  // SECTION 3: MEMBER-WISE FINAL LEDGER TABLE
  // =========================================================================
  y = drawSectionHeading(
    doc,
    y,
    'Member-Wise Final Balance Ledger',
    'Remaining = Total Paid (Pool + Direct) - Actual Family Share + Settled Transfers',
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
    showHead: 'everyPage',
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.7,
      cellPadding: 2.7,
      textColor: SLATE_900,
      lineColor: SLATE_200,
      lineWidth: 0.25,
    },
    headStyles: {
      fillColor: TEAL_DARK,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.5,
      cellPadding: 2.9,
    },
    footStyles: {
      fillColor: SLATE_50,
      textColor: SLATE_900,
      fontStyle: 'bold',
      fontSize: 7.7,
    },
    alternateRowStyles: {
      fillColor: [251, 253, 254],
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 8 },
      1: { cellWidth: 28, fontStyle: 'bold' },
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

  y = (doc.lastAutoTable?.finalY ?? y) + 11;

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
    y = ensureSpace(doc, y, 16);
    doc.setFillColor(...TEAL_SOFT);
    doc.setDrawColor(...TEAL_BORDER);
    doc.roundedRect(marginX, y, contentWidth, 12.5, 2.4, 2.4, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(...TEAL_DARK);
    doc.text(
      'All family balances and Common Pool funds are 100% settled.',
      marginX + 5,
      y + 7.6,
    );
    y += 20;
  } else {
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      showHead: 'everyPage',
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 8.1,
        cellPadding: 2.9,
        textColor: SLATE_900,
        lineColor: SLATE_200,
        lineWidth: 0.25,
      },
      headStyles: {
        fillColor: SLATE_900,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        cellPadding: 3,
      },
      alternateRowStyles: {
        fillColor: [251, 253, 254],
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
    y = (doc.lastAutoTable?.finalY ?? y) + 11;
  }

  // =========================================================================
  // SECTION 5: CATEGORY-WISE BREAKDOWN TABLE
  // =========================================================================
  if (activeCategories.length > 0) {
    y = drawSectionHeading(doc, y, 'Category-Wise Expense Breakdown');
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      showHead: 'everyPage',
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 8.1,
        cellPadding: 2.8,
        textColor: SLATE_900,
        lineColor: SLATE_200,
        lineWidth: 0.25,
      },
      headStyles: {
        fillColor: TEAL_DARK,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        cellPadding: 3,
      },
      footStyles: {
        fillColor: SLATE_50,
        textColor: SLATE_900,
        fontStyle: 'bold',
      },
      alternateRowStyles: {
        fillColor: [251, 253, 254],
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
    y = (doc.lastAutoTable?.finalY ?? y) + 11;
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
      showHead: 'everyPage',
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 7.7,
        cellPadding: 2.5,
        textColor: SLATE_900,
        lineColor: SLATE_200,
        lineWidth: 0.25,
      },
      headStyles: {
        fillColor: SLATE_900,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        cellPadding: 2.8,
      },
      footStyles: {
        fillColor: SLATE_50,
        textColor: SLATE_900,
        fontStyle: 'bold',
      },
      alternateRowStyles: {
        fillColor: [251, 253, 254],
      },
      columnStyles: {
        0: { halign: 'center', cellWidth: 8 },
        1: { cellWidth: 21 },
        3: { cellWidth: 27 },
        4: { cellWidth: 25 },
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
    y = (doc.lastAutoTable?.finalY ?? y) + 11;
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
      showHead: 'everyPage',
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 7.9,
        cellPadding: 2.6,
        textColor: SLATE_900,
        lineColor: SLATE_200,
        lineWidth: 0.25,
      },
      headStyles: {
        fillColor: TEAL_DARK,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        cellPadding: 2.8,
      },
      footStyles: {
        fillColor: SLATE_50,
        textColor: SLATE_900,
        fontStyle: 'bold',
      },
      alternateRowStyles: {
        fillColor: [251, 253, 254],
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
    y = (doc.lastAutoTable?.finalY ?? y) + 12;
  }

  // =========================================================================
  // SEPARATE END CARD: GENERATED WITH TRIPLEDGER + CLICKABLE LINKS
  // =========================================================================
  y = ensureSpace(doc, y, 34);
  const endCardH = 26;
  doc.setFillColor(...SLATE_50);
  doc.setDrawColor(...SLATE_300);
  doc.setLineWidth(0.35);
  doc.roundedRect(marginX, y, contentWidth, endCardH, 3, 3, 'FD');

  // Top accent strip inside end card
  doc.setFillColor(...TEAL_DARK);
  doc.roundedRect(marginX, y, contentWidth, 1.8, 1, 1, 'F');

  const endLogoSize = 11.5;
  const endLogoX = marginX + 5.5;
  const endLogoY = y + 7.2;
  drawTripLedgerVectorLogo(doc, endLogoX, endLogoY, endLogoSize);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...SLATE_900);
  doc.text('Generated with TripLedger', endLogoX + endLogoSize + 4.5, y + 11.6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...SLATE_500);
  doc.text(
    '100% Verified Local Calculations  |  Offline Group & Family Expense Tracker',
    endLogoX + endLogoSize + 4.5,
    y + 16.5,
  );

  // Bottom row of end card: Clickable Site Link + Feedback Link
  const endLinkY = y + 21.8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...TEAL_DARK);
  doc.textWithLink(SITE_DISPLAY, endLogoX + endLogoSize + 4.5, endLinkY, {
    url: SITE_URL,
  });

  const endFbText = 'Share Feedback (Google Form) ->';
  const endFbX = marginX + contentWidth - 5.5;
  doc.text(endFbText, endFbX, endLinkY, { align: 'right' });
  const endFbW = doc.getTextWidth(endFbText);
  doc.link(endFbX - endFbW, endLinkY - 3.5, endFbW, 5, { url: FEEDBACK_URL });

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
    doc.textWithLink('TripLedger', marginX, pageHeight - 8.5, { url: SITE_URL });
    const tlWidth = doc.getTextWidth('TripLedger');
    doc.text(
      pdfSafeText(`  |  ${trip.tripName}  |  100% Verified Local Calculation`),
      marginX + tlWidth,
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
