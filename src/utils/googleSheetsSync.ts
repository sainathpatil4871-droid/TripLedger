import {
  DEFAULT_CATEGORIES,
  GoogleSheetLink,
  MAX_EXPENSE_ROWS,
  MAX_POOL_ROWS,
  MAX_SLOTS,
  MemberSlot,
  PoolDeposit,
  SettledTransfer,
  TripExpense,
  TripState,
} from '../types/trip';
import {
  computeTripAnalytics,
  formatAmountFixed2,
  round2,
  todayISO,
} from './calculations';
import { clearAccessToken } from './googleAuth';
import { createId } from './storage';

const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3/files';

export const TRIPLEDGER_SHEET_TABS = [
  'Trip Dashboard',
  'Settings',
  'Pool Contributions',
  'Common Expense Log',
  'Expense & Summary',
  'Settlement & Live Report',
] as const;

const DASHBOARD_TAB_NAME = 'Trip Dashboard';
const DASHBOARD_PROTECTION_DESC = 'TripLedger Read-Only Dashboard';
const SHEET_PROTECTION_DESC_PREFIX = 'TripLedger Read-Only';
const TRIPLEDGER_SITE_URL = 'https://tripledger.trip-portal.workers.dev/';
const TRIPLEDGER_SITE_DISPLAY = 'tripledger.trip-portal.workers.dev';
const TRIPLEDGER_FEEDBACK_URL = 'https://forms.gle/Nnpv5G4ggEgiDK4Z9';

export interface RemoteTripSheetFile {
  id: string;
  name: string;
  webViewLink: string;
  modifiedTime?: string;
  tripId?: string;
}

export class GoogleAuthExpiredError extends Error {
  constructor(
    message = 'Google session expired. Tap "Reconnect Google" to resume live sync.',
  ) {
    super(message);
    this.name = 'GoogleAuthExpiredError';
  }
}

export function isValidSpreadsheetId(id: string): boolean {
  return /^[a-zA-Z0-9-_]{10,128}$/.test(id.trim());
}

export function buildCanonicalSheetUrl(spreadsheetId: string): string {
  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId.trim())}/edit`;
}

export function extractSpreadsheetId(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]{10,128})/);
  if (urlMatch?.[1] && isValidSpreadsheetId(urlMatch[1])) {
    return urlMatch[1];
  }

  if (isValidSpreadsheetId(trimmed)) {
    return trimmed;
  }
  return null;
}

export function computeTripContentSignature(trip: TripState): string {
  return JSON.stringify({
    tripName: trip.tripName,
    currency: trip.currency,
    members: trip.members,
    categories: trip.categories,
    poolDeposits: trip.poolDeposits,
    expenses: trip.expenses,
    settledTransfers: trip.settledTransfers,
  });
}

function colLetter(zeroBasedIndex: number): string {
  let n = zeroBasedIndex + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function quoteSheetTab(tabName: string): string {
  return `'${tabName.replace(/'/g, "''")}'`;
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function googleFetchJson<T>(
  url: string,
  accessToken: string,
  init: RequestInit = {},
): Promise<T> {
  const maxAttempts = 3;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        ...init,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          ...(init.headers ?? {}),
        },
      });
    } catch (err) {
      lastError = err;
      const isOnline =
        typeof navigator === 'undefined' ? true : navigator.onLine !== false;
      if (attempt < maxAttempts && isOnline) {
        const backoff = Math.min(4000, 450 * Math.pow(2, attempt - 1));
        await sleepMs(backoff + Math.floor(Math.random() * 250));
        continue;
      }
      throw err;
    }

    if (res.status === 401) {
      clearAccessToken();
      throw new GoogleAuthExpiredError();
    }

    if (!res.ok) {
      if (attempt < maxAttempts && isRetryableStatus(res.status)) {
        const retryAfterRaw = res.headers.get('retry-after');
        const retryAfterSec = retryAfterRaw ? Number(retryAfterRaw) : NaN;
        const waitMs =
          Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? Math.min(6000, retryAfterSec * 1000)
            : Math.min(4000, 500 * Math.pow(2, attempt - 1)) +
              Math.floor(Math.random() * 250);
        await sleepMs(waitMs);
        continue;
      }

      let message = `Google API request failed (${res.status}).`;
      try {
        const errBody = (await res.json()) as {
          error?: { message?: string; status?: string };
        };
        if (errBody?.error?.message) {
          message = errBody.error.message;
        }
      } catch {
        // ignore non-json body
      }
      throw new Error(message);
    }

    if (res.status === 204) {
      return {} as T;
    }
    return (await res.json()) as T;
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Google Sheets request failed after retries.');
}

export async function listAppGoogleSheets(
  accessToken: string,
): Promise<RemoteTripSheetFile[]> {
  const q = encodeURIComponent(
    "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false",
  );
  const fields = encodeURIComponent(
    'files(id,name,webViewLink,modifiedTime,appProperties)',
  );
  const url = `${DRIVE_API_BASE}?q=${q}&orderBy=modifiedTime%20desc&pageSize=30&fields=${fields}`;

  const data = await googleFetchJson<{
    files?: Array<{
      id?: string;
      name?: string;
      webViewLink?: string;
      modifiedTime?: string;
      appProperties?: Record<string, string>;
    }>;
  }>(url, accessToken, { method: 'GET' });

  return (data.files ?? [])
    .filter((f): f is Required<Pick<typeof f, 'id' | 'name'>> & typeof f =>
      Boolean(f.id && isValidSpreadsheetId(f.id) && f.name),
    )
    .map((f) => ({
      id: f.id,
      name: f.name,
      webViewLink: buildCanonicalSheetUrl(f.id),
      modifiedTime: f.modifiedTime,
      tripId: f.appProperties?.tripId,
    }));
}

interface SheetMetadataResponse {
  spreadsheetId: string;
  spreadsheetUrl?: string;
  properties?: { title?: string };
  sheets?: Array<{
    properties?: {
      sheetId?: number;
      title?: string;
      index?: number;
      gridProperties?: { rowCount?: number; columnCount?: number };
    };
    protectedRanges?: Array<{
      protectedRangeId?: number;
      description?: string;
    }>;
    conditionalFormats?: Array<Record<string, unknown>>;
  }>;
}

function escapeFormulaStr(val: string): string {
  return val.replace(/"/g, '""');
}

function formatReadableSyncTimestamp(iso: string): string {
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    return dt.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function buildFiveTabValueRanges(trip: TripState) {
  const analytics = computeTripAnalytics(trip);
  const tripUpper = trip.tripName.trim().toUpperCase() || 'TRIP';
  const safeCurrency = (trip.currency || '₹').replace(/"/g, '').trim() || '₹';

  const memberById: Record<string, MemberSlot> = {};
  for (const m of trip.members) {
    memberById[m.id] = m;
  }

  // -------------------------------------------------------------------------
  // TAB 1: Settings (Rows 1..25, Cols A..H)
  // -------------------------------------------------------------------------
  const ws1Rows: Array<Array<string | number>> = Array.from(
    { length: 25 },
    () => Array(8).fill(''),
  );
  ws1Rows[0][0] = `${tripUpper} — MASTER LISTS: MEMBERS, FAMILY HEADCOUNT & EXPENSE CATEGORIES`;
  ws1Rows[1][0] = 'Currency';
  ws1Rows[1][1] = safeCurrency;

  ws1Rows[3][0] = 'Sr.';
  ws1Rows[3][1] = 'Member Name (Up to 20 Slots)';
  ws1Rows[3][2] = 'Default Family Headcount';
  ws1Rows[3][4] = 'Sr.';
  ws1Rows[3][5] = 'Expense Category (Up to 20 Slots)';
  ws1Rows[3][7] = 'Paid By Options (Auto-Synced)';
  ws1Rows[4][7] = 'Common Pool';

  for (let i = 0; i < MAX_SLOTS; i++) {
    const r = 5 + i; // 1-indexed spreadsheet row
    const idx = r - 1;
    const member = trip.members[i];
    ws1Rows[idx][0] = i + 1;
    ws1Rows[idx][1] = member ? member.name : '';
    ws1Rows[idx][2] = member ? member.defaultHeadcount : '';

    const cat = trip.categories[i];
    ws1Rows[idx][4] = i + 1;
    ws1Rows[idx][5] = cat ?? '';

    // Row 6..25 in Col H -> ws1Rows[5 + i][7]
    if (5 + i < ws1Rows.length) {
      ws1Rows[5 + i][7] = `=IF(B${r}="","",B${r})`;
    }
  }

  ws1Rows[24][0] = 'TOTAL';
  ws1Rows[24][1] = '=COUNTA(B5:B24)&" Active Leads"';
  ws1Rows[24][2] = '=SUM(C5:C24)';

  // -------------------------------------------------------------------------
  // TAB 2: Pool Contributions (Rows 1..66+, Cols A..F)
  // -------------------------------------------------------------------------
  const poolDataSlots = Math.max(MAX_POOL_ROWS + 1, trip.poolDeposits.length);
  const poolLastDataRow = 4 + poolDataSlots; // default 65
  const poolTotalRow = poolLastDataRow + 1; // default 66

  const ws2Rows: Array<Array<string | number>> = Array.from(
    { length: poolTotalRow },
    () => Array(6).fill(''),
  );
  ws2Rows[0][0] = `${tripUpper} — COMMON POOL CONTRIBUTIONS`;
  ws2Rows[3][0] = 'Sr.';
  ws2Rows[3][1] = 'Date (YYYY-MM-DD)';
  ws2Rows[3][2] = 'Member Name';
  ws2Rows[3][3] = 'Amount Contributed';
  ws2Rows[3][4] = 'Payment Mode';
  ws2Rows[3][5] = 'Notes / Remarks';

  for (let i = 0; i < poolDataSlots; i++) {
    const r = 5 + i;
    const idx = r - 1;
    const dep = trip.poolDeposits[i];
    ws2Rows[idx][0] = i + 1;
    if (dep) {
      ws2Rows[idx][1] = dep.date;
      ws2Rows[idx][2] = memberById[dep.memberId]?.name ?? '';
      ws2Rows[idx][3] = round2(dep.amount);
      ws2Rows[idx][4] = dep.paymentMode;
      ws2Rows[idx][5] = dep.notes;
    }
  }
  ws2Rows[poolTotalRow - 1][0] = 'TOTAL';
  ws2Rows[poolTotalRow - 1][3] = `=SUM(D5:D${poolLastDataRow})`;

  // -------------------------------------------------------------------------
  // TAB 3: Common Expense Log (Rows 1..104+, Cols A..AV)
  // -------------------------------------------------------------------------
  const expSlots = Math.max(MAX_EXPENSE_ROWS, trip.expenses.length);
  const expLastDataRow = 4 + expSlots; // default 104

  const ws3Rows: Array<Array<string | number>> = Array.from(
    { length: expLastDataRow },
    () => Array(48).fill(''),
  );
  ws3Rows[0][0] = `${tripUpper} — COMMON EXPENSE LOG & SPLIT MATRIX`;
  ws3Rows[3][0] = 'Sr.';
  ws3Rows[3][1] = 'Date (YYYY-MM-DD)';
  ws3Rows[3][2] = 'Category';
  ws3Rows[3][3] = 'Expense Description';
  ws3Rows[3][4] = 'Amount';
  ws3Rows[3][5] = 'Paid By';
  ws3Rows[3][6] = 'Notes / Bill Ref';
  ws3Rows[3][7] = 'Total Heads (This Bill)';

  for (let i = 0; i < MAX_SLOTS; i++) {
    ws3Rows[3][8 + i] = `=IF(Settings!B${5 + i}="","",Settings!B${5 + i})`;
    ws3Rows[3][28 + i] = `Share_${i + 1}`;
  }

  for (let idx = 0; idx < expSlots; idx++) {
    const r = 5 + idx;
    const rowArr = ws3Rows[r - 1];
    const ec = analytics.expensesComputed[idx];
    rowArr[0] = idx + 1;

    const headTerms: string[] = [];
    for (let i = 0; i < MAX_SLOTS; i++) {
      const partCol = colLetter(8 + i);
      const sRow = 5 + i;
      headTerms.push(
        `IF(Settings!$B$${sRow}="",0,IF(${partCol}${r}="",Settings!$C$${sRow},${partCol}${r}))`,
      );
    }
    const hFormula = `=IF(E${r}="",0,${headTerms.join('+')})`;

    if (ec) {
      const exp = ec.expense;
      const paidByName =
        exp.paidBy === 'Common Pool'
          ? 'Common Pool'
          : memberById[exp.paidBy]?.name ?? 'Common Pool';

      rowArr[1] = exp.date;
      rowArr[2] = exp.category;
      rowArr[3] = exp.description;
      rowArr[4] = round2(exp.amount);
      rowArr[5] = paidByName;
      rowArr[6] = exp.notes;
      rowArr[7] = hFormula;

      for (let i = 0; i < MAX_SLOTS; i++) {
        const member = trip.members[i];
        const partCol = colLetter(8 + i);
        const sRow = 5 + i;

        if (member && exp.isPartialSplit) {
          rowArr[8 + i] = ec.participatingHeadsByMember[member.id] ?? 0;
        }
        rowArr[28 + i] = `=IF(OR(E${r}="",Settings!$B$${sRow}="",H${r}=0),0,E${r}*(IF(${partCol}${r}="",Settings!$C$${sRow},${partCol}${r})/H${r}))`;
      }
    } else {
      rowArr[7] = hFormula;
      for (let i = 0; i < MAX_SLOTS; i++) {
        const partCol = colLetter(8 + i);
        const sRow = 5 + i;
        rowArr[28 + i] = `=IF(OR(E${r}="",Settings!$B$${sRow}="",H${r}=0),0,E${r}*(IF(${partCol}${r}="",Settings!$C$${sRow},${partCol}${r})/H${r}))`;
      }
    }
  }

  // -------------------------------------------------------------------------
  // TAB 4: Expense & Summary (Rows 1..54, Cols A..H)
  // -------------------------------------------------------------------------
  const ws4Rows: Array<Array<string | number>> = Array.from(
    { length: 54 },
    () => Array(8).fill(''),
  );
  ws4Rows[0][0] = `${tripUpper} — EXPENSE & SUMMARY`;

  ws4Rows[3][1] = 'Active Member Leads';
  ws4Rows[3][2] = '=COUNTA(Settings!B5:B24)';
  ws4Rows[4][1] = 'Default Total Travellers';
  ws4Rows[4][2] = '=Settings!C25';
  ws4Rows[5][1] = 'Total Trip Expense';
  ws4Rows[5][2] = `=SUM('Common Expense Log'!E5:E${expLastDataRow})`;
  ws4Rows[6][1] = 'Avg Per-Person Cost';
  ws4Rows[6][2] = '=IF(C5=0,0,C6/C5)';

  ws4Rows[3][5] = 'Total Common Pool Collected';
  ws4Rows[3][6] = `=SUM('Pool Contributions'!D5:D${poolLastDataRow})`;
  ws4Rows[4][5] = 'Paid Directly from Common Pool';
  ws4Rows[4][6] = `=SUMIF('Common Expense Log'!F5:F${expLastDataRow},"Common Pool",'Common Expense Log'!E5:E${expLastDataRow})`;
  ws4Rows[5][5] = 'Remaining Cash in Common Pool';
  ws4Rows[5][6] = '=G4-G5';
  ws4Rows[6][5] = 'Direct Out-of-Pocket by Members';
  ws4Rows[6][6] = '=C6-G5';

  ws4Rows[8][0] = 'Section 1 — Member-Wise Summary';
  ws4Rows[9] = [
    'Sr.',
    'Member Name',
    'Default Family Count',
    'Pool Contribution',
    'Direct Expense Paid',
    'Total Paid',
    'Actual Family Share',
    'Net Balance (+Credit / -Due)',
  ];

  for (let i = 0; i < MAX_SLOTS; i++) {
    const r = 11 + i;
    const sRow = 5 + i;
    const shareCol = colLetter(28 + i);
    const rowArr = ws4Rows[r - 1];
    rowArr[0] = i + 1;
    rowArr[1] = `=IF(Settings!B${sRow}="","",Settings!B${sRow})`;
    rowArr[2] = `=IF(B${r}="","",Settings!C${sRow})`;
    rowArr[3] = `=IF(B${r}="",0,SUMIF('Pool Contributions'!$C$5:$C$${poolLastDataRow},B${r},'Pool Contributions'!$D$5:$D$${poolLastDataRow}))`;
    rowArr[4] = `=IF(B${r}="",0,SUMIF('Common Expense Log'!$F$5:$F$${expLastDataRow},B${r},'Common Expense Log'!$E$5:$E$${expLastDataRow}))`;
    rowArr[5] = `=D${r}+E${r}`;
    rowArr[6] = `=IF(B${r}="",0,SUM('Common Expense Log'!${shareCol}5:${shareCol}${expLastDataRow}))`;
    rowArr[7] = `=F${r}-G${r}`;
  }

  ws4Rows[30] = [
    'TOTAL',
    '',
    '=SUM(C11:C30)',
    '=SUM(D11:D30)',
    '=SUM(E11:E30)',
    '=SUM(F11:F30)',
    '=SUM(G11:G30)',
    '=SUM(H11:H30)',
  ];

  ws4Rows[32][0] = 'Section 2 — Category-Wise Breakdown';
  ws4Rows[33][0] = 'Sr.';
  ws4Rows[33][1] = 'Expense Category';
  ws4Rows[33][2] = 'Total Spent';
  ws4Rows[33][3] = 'Avg Per-Person';
  ws4Rows[33][4] = '% of Total Expense';

  for (let i = 0; i < MAX_SLOTS; i++) {
    const r = 35 + i;
    const sRow = 5 + i;
    const rowArr = ws4Rows[r - 1];
    rowArr[0] = i + 1;
    rowArr[1] = `=IF(Settings!F${sRow}="","",Settings!F${sRow})`;
    rowArr[2] = `=IF(B${r}="",0,SUMIF('Common Expense Log'!$C$5:$C$${expLastDataRow},B${r},'Common Expense Log'!$E$5:$E$${expLastDataRow}))`;
    rowArr[3] = `=IF(OR(B${r}="",$C$5=0),0,C${r}/$C$5)`;
    rowArr[4] = `=IF(OR(B${r}="",$C$6=0),0,C${r}/$C$6)`;
  }

  // -------------------------------------------------------------------------
  // TAB 5: Settlement & Live Report (Rows 1..54, Cols A..J)
  // -------------------------------------------------------------------------
  const transferSlots = Math.max(MAX_SLOTS, analytics.allTransfers.length);
  const transferLastRow = 34 + transferSlots; // default 54
  const ws5Rows: Array<Array<string | number>> = Array.from(
    { length: transferLastRow },
    () => Array(10).fill(''),
  );
  ws5Rows[0][0] = `${tripUpper} — SETTLEMENT & LIVE REPORT`;

  ws5Rows[3][1] = 'Total Trip Expense';
  ws5Rows[3][2] = "='Expense & Summary'!C6";
  ws5Rows[4][1] = 'Avg Per-Person Cost';
  ws5Rows[4][2] = "='Expense & Summary'!C7";

  ws5Rows[3][4] = 'Total Amount Settled So Far';
  ws5Rows[3][5] = `=SUMIF(F35:F${transferLastRow},"Paid / Settled",E35:E${transferLastRow})`;
  ws5Rows[4][4] = 'Remaining Unsettled Transfers';
  ws5Rows[4][5] = `=SUMIF(F35:F${transferLastRow},"Pending",E35:E${transferLastRow})`;

  ws5Rows[3][7] = 'Default Total Travellers';
  ws5Rows[3][8] = "='Expense & Summary'!C5";
  ws5Rows[4][7] = 'Remaining Common Pool Cash';
  ws5Rows[4][8] = "='Expense & Summary'!G6";

  ws5Rows[6][0] = 'Section A — Member Payment Status & Live Balance';
  ws5Rows[7] = [
    'Sr.',
    'Member Name',
    'Default Family Count',
    'Total Paid',
    'Actual Family Share',
    'Initial Net Balance',
    'Initial Status',
    'Settled via Transfers',
    'Remaining Balance (+To Receive / -Due)',
    'Live Settlement Status',
  ];

  for (let i = 0; i < MAX_SLOTS; i++) {
    const r = 9 + i;
    const sumRow = 11 + i;
    const rowArr = ws5Rows[r - 1];
    rowArr[0] = i + 1;
    rowArr[1] = `='Expense & Summary'!B${sumRow}`;
    rowArr[2] = `='Expense & Summary'!C${sumRow}`;
    rowArr[3] = `='Expense & Summary'!F${sumRow}`;
    rowArr[4] = `='Expense & Summary'!G${sumRow}`;
    rowArr[5] = `='Expense & Summary'!H${sumRow}`;
    rowArr[6] = `=IF(B${r}="","",IF(ROUND(F${r},2)>0,"PAID EXTRA (WILL RECEIVE)",IF(ROUND(F${r},2)<0,"PAID LESS (OWES MONEY)","SETTLED")))`;
    rowArr[7] = `=IF(B${r}="",0,SUMIFS($E$35:$E$${transferLastRow},$B$35:$B$${transferLastRow},B${r},$F$35:$F$${transferLastRow},"Paid / Settled")-SUMIFS($E$35:$E$${transferLastRow},$C$35:$C$${transferLastRow},B${r},$F$35:$F$${transferLastRow},"Paid / Settled"))`;
    rowArr[8] = `=F${r}+H${r}`;
    rowArr[9] = `=IF(B${r}="","",IF(ROUND(I${r},2)>0,"TO RECEIVE "&TEXT(ROUND(I${r},2),"#,##0.00"),IF(ROUND(I${r},2)<0,"DUE TO PAY "&TEXT(ABS(ROUND(I${r},2)),"#,##0.00"),"SETTLED")))`;
  }

  ws5Rows[28] = [
    'TOTAL',
    '',
    '=SUM(C9:C28)',
    '=SUM(D9:D28)',
    '=SUM(E9:E28)',
    '=SUM(F9:F28)',
    '',
    '=SUM(H9:H28)',
    '=SUM(I9:I28)',
    '',
  ];

  ws5Rows[32][0] = 'Section B — Automatic Who-Pays-Whom Transfer Plan';
  ws5Rows[33] = [
    'Transfer #',
    'From Member (Payer)',
    'To Member (Receiver)',
    'Transfer Instruction',
    'Amount to Transfer',
    'Payment Status',
    'Payment Mode',
    'Date Paid',
    'Remarks / UPI Ref',
    '',
  ];

  for (let i = 0; i < transferSlots; i++) {
    const r = 35 + i;
    const rowArr = ws5Rows[r - 1];
    const t = analytics.allTransfers[i];
    rowArr[0] = i + 1;
    if (t) {
      rowArr[1] = t.fromName;
      rowArr[2] = t.toName;
      rowArr[3] = `=IF(OR(B${r}="",C${r}=""),"",B${r}&" ➜ pays ${safeCurrency}"&TEXT(E${r},"#,##0.00")&" to "&C${r})`;
      rowArr[4] = round2(t.amount);
      rowArr[5] = t.status;
      rowArr[6] = t.settledRecord?.paymentMode ?? '';
      rowArr[7] = t.settledRecord?.datePaid ?? '';
      rowArr[8] = t.settledRecord?.remarks ?? '';
    }
  }

  // -------------------------------------------------------------------------
  // TAB 0 (FRONT PAGE): Trip Dashboard — Read-Only Live Shareable View
  // Columns A..J (A & J are narrow outer margins; B..I hold clean cards)
  // -------------------------------------------------------------------------
  const dashboardRows: Array<Array<string | number>> = [];
  const pushBlankRow = () => {
    dashboardRows.push(Array(10).fill(''));
  };
  const nextRowNum = () => dashboardRows.length + 1;

  // Row 1: Top canvas spacer
  pushBlankRow();

  // Row 2: Subtle tri-tone architectural accent ribbon
  const accentRibbonRow = nextRowNum();
  pushBlankRow();

  // Row 3: Minimal Editorial Brand Bar — ONLY TripLedger (display serif) + LIVE SYNC status
  const brandTopRow = nextRowNum();
  dashboardRows.push([
    '',
    'TripLedger',
    '',
    '',
    '',
    '',
    '●  LIVE SYNC  ·  READ-ONLY',
    '',
    '',
    '',
  ]);

  // Row 4: Clean White Trip Name Strip + live trip meta right-aligned
  const heroTitleRow = nextRowNum();
  const safeTripTitle = (trip.tripName.trim() || 'Trip Report').slice(0, 80);
  dashboardRows.push([
    '',
    safeTripTitle,
    '',
    '',
    '',
    '',
    `=IFERROR('Expense & Summary'!C4&" Leads  ·  "&'Expense & Summary'!C5&" Travellers  ·  "&Settings!B2,"")`,
    '',
    '',
    '',
  ]);

  // Row 5: Spacer before KPI cards
  pushBlankRow();

  // Rows 5..7: 4 KPI Cards (B:C, D:E, F:G, H:I)
  const kpiLabelRow = nextRowNum();
  dashboardRows.push([
    '',
    'TOTAL TRIP EXPENSE',
    '',
    'AVG PER PERSON',
    '',
    'POOL CASH LEFT',
    '',
    'UNSETTLED TRANSFERS',
    '',
    '',
  ]);

  const kpiValueRow = nextRowNum();
  dashboardRows.push([
    '',
    "=IFERROR('Expense & Summary'!C6,0)",
    '',
    "=IFERROR('Expense & Summary'!C7,0)",
    '',
    "=IFERROR('Expense & Summary'!G6,0)",
    '',
    "=IFERROR('Settlement & Live Report'!F5,0)",
    '',
    '',
  ]);

  const kpiSubRow = nextRowNum();
  dashboardRows.push([
    '',
    `=IFERROR(COUNTA('Common Expense Log'!D5:D${expLastDataRow})&" recorded bills","0 bills")`,
    '',
    `=IFERROR("Across "&'Expense & Summary'!C5&" total heads","")`,
    '',
    `=IFERROR("In: "&TEXT('Expense & Summary'!G4,"#,##0.00")&"  ·  Out: "&TEXT('Expense & Summary'!G5,"#,##0.00"),"")`,
    '',
    `=IF(ROUND(IFERROR('Settlement & Live Report'!F5,0),2)<=0,"All settled ✓",IFERROR("Settled: "&TEXT('Settlement & Live Report'!F4,"#,##0.00"),""))`,
    '',
    '',
  ]);

  // Spacer
  pushBlankRow();

  // Section 1: Who Pays Whom — Transfer Plan
  const tSectionRow = nextRowNum();
  dashboardRows.push([
    '',
    'WHO PAYS WHOM  —  MINIMUM TRANSFER PLAN',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
  ]);

  const tHeaderRow = nextRowNum();
  dashboardRows.push([
    '',
    '#',
    'FROM (PAYER)',
    '',
    'TO (RECEIVER)',
    'AMOUNT',
    'STATUS',
    'PAYMENT MODE',
    'DATE / NOTES',
    '',
  ]);

  const tStartRow = nextRowNum();
  const transferCount = analytics.allTransfers.length;
  let tEmpty = false;
  if (transferCount === 0) {
    tEmpty = true;
    dashboardRows.push([
      '',
      'All member balances are currently settled — no pending transfers.',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
    ]);
  } else {
    for (let k = 0; k < transferCount; k++) {
      const sr = 35 + k;
      dashboardRows.push([
        '',
        `=IF('Settlement & Live Report'!B${sr}="","",'Settlement & Live Report'!A${sr})`,
        `=IF('Settlement & Live Report'!B${sr}="","",'Settlement & Live Report'!B${sr})`,
        '',
        `=IF('Settlement & Live Report'!C${sr}="","",'Settlement & Live Report'!C${sr})`,
        `=IF('Settlement & Live Report'!B${sr}="",0,'Settlement & Live Report'!E${sr})`,
        `=IF('Settlement & Live Report'!B${sr}="","",'Settlement & Live Report'!F${sr})`,
        `=IF('Settlement & Live Report'!B${sr}="","",'Settlement & Live Report'!G${sr})`,
        `=IF('Settlement & Live Report'!B${sr}="","",TRIM('Settlement & Live Report'!H${sr}&IF('Settlement & Live Report'!I${sr}="",""," · "&'Settlement & Live Report'!I${sr})))`,
        '',
      ]);
    }
  }
  const tEndRow = dashboardRows.length;

  const tTotalRow = nextRowNum();
  dashboardRows.push([
    '',
    '',
    'TRANSFER TOTALS',
    '',
    `=IFERROR(COUNTIF(G${tStartRow}:G${tEndRow},"Pending")&" pending  ·  "&COUNTIF(G${tStartRow}:G${tEndRow},"Paid / Settled")&" settled","0 pending")`,
    tEmpty
      ? 0
      : `=IFERROR(SUMIF(G${tStartRow}:G${tEndRow},"Pending",F${tStartRow}:F${tEndRow}),0)`,
    'Pending',
    tEmpty
      ? 0
      : `=IFERROR(SUMIF(G${tStartRow}:G${tEndRow},"Paid / Settled",F${tStartRow}:F${tEndRow}),0)`,
    'Paid / Settled',
    '',
  ]);

  // Spacer
  pushBlankRow();

  // Section 2: Member Balance Summary
  const mSectionRow = nextRowNum();
  dashboardRows.push([
    '',
    'MEMBER BALANCE SUMMARY',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
  ]);

  const mHeaderRow = nextRowNum();
  dashboardRows.push([
    '',
    '#',
    'FAMILY LEAD / MEMBER',
    'HEADS',
    'TOTAL PAID',
    'FAIR SHARE',
    'SETTLED',
    'REMAINING',
    'STATUS',
    '',
  ]);

  const mStartRow = nextRowNum();
  const memberCount = trip.members.length;
  let mEmpty = false;
  if (memberCount === 0) {
    mEmpty = true;
    dashboardRows.push([
      '',
      'No members added yet.',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
    ]);
  } else {
    for (let i = 0; i < memberCount; i++) {
      const sr = 9 + i;
      const dr = nextRowNum();
      dashboardRows.push([
        '',
        `=IFERROR('Settlement & Live Report'!A${sr},"")`,
        `=IFERROR('Settlement & Live Report'!B${sr},"")`,
        `=IFERROR('Settlement & Live Report'!C${sr},0)`,
        `=IFERROR('Settlement & Live Report'!D${sr},0)`,
        `=IFERROR('Settlement & Live Report'!E${sr},0)`,
        `=IFERROR('Settlement & Live Report'!H${sr},0)`,
        `=IFERROR('Settlement & Live Report'!I${sr},0)`,
        `=IF('Settlement & Live Report'!B${sr}="","",IF(ROUND(IFERROR(H${dr},0),2)>0,"To Receive",IF(ROUND(IFERROR(H${dr},0),2)<0,"Due to Pay","Settled")))`,
        '',
      ]);
    }
  }
  const mEndRow = dashboardRows.length;

  const mTotalRow = nextRowNum();
  dashboardRows.push([
    '',
    '',
    'TOTAL',
    mEmpty ? 0 : `=IFERROR(SUM(D${mStartRow}:D${mEndRow}),0)`,
    mEmpty ? 0 : `=IFERROR(SUM(E${mStartRow}:E${mEndRow}),0)`,
    mEmpty ? 0 : `=IFERROR(SUM(F${mStartRow}:F${mEndRow}),0)`,
    mEmpty ? 0 : `=IFERROR(SUM(G${mStartRow}:G${mEndRow}),0)`,
    mEmpty ? 0 : `=IFERROR(SUM(H${mStartRow}:H${mEndRow}),0)`,
    mEmpty
      ? 'Settled'
      : `=IF(ABS(ROUND(H${mTotalRow},2))<=0.05,"Balanced ✓","Check")`,
    '',
  ]);

  // Spacer (Spending by Category removed from dashboard per user preference)
  pushBlankRow();

  // Section 4: Recent Expenses (Latest 10)
  const rSectionRow = nextRowNum();
  const recentExpenseCount = Math.min(10, trip.expenses.length);
  dashboardRows.push([
    '',
    trip.expenses.length > 10
      ? `RECENT EXPENSES  (LATEST 10 OF ${trip.expenses.length})`
      : 'RECENT EXPENSES',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
  ]);

  const rHeaderRow = nextRowNum();
  dashboardRows.push([
    '',
    '#',
    'DESCRIPTION',
    'DATE',
    'CATEGORY',
    'HEADS',
    'AMOUNT',
    'PAID BY',
    'SPLIT TYPE',
    '',
  ]);

  const rStartRow = nextRowNum();
  let rEmpty = false;
  if (recentExpenseCount === 0) {
    rEmpty = true;
    dashboardRows.push([
      '',
      'No expenses recorded yet. Add bills in TripLedger to see them live here.',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
    ]);
  } else {
    const indexedExpenses = trip.expenses.map((exp, origIdx) => ({
      exp,
      origIdx,
    }));
    indexedExpenses.sort((a, b) => {
      const dateCmp = (b.exp.date || '').localeCompare(a.exp.date || '');
      if (dateCmp !== 0) return dateCmp;
      return a.origIdx - b.origIdx;
    });
    const latest = indexedExpenses.slice(0, 10);
    latest.forEach((item, displayIdx) => {
      const expRow = 5 + item.origIdx;
      dashboardRows.push([
        '',
        displayIdx + 1,
        `=IFERROR('Common Expense Log'!D${expRow},"")`,
        `=IFERROR('Common Expense Log'!B${expRow},"")`,
        `=IFERROR('Common Expense Log'!C${expRow},"")`,
        `=IFERROR('Common Expense Log'!H${expRow},0)`,
        `=IFERROR('Common Expense Log'!E${expRow},0)`,
        `=IFERROR('Common Expense Log'!F${expRow},"")`,
        `=IFERROR(IF(COUNT('Common Expense Log'!I${expRow}:AB${expRow})>0,"Partial Split","Full Group"),"Full Group")`,
        '',
      ]);
    });
  }
  const rEndRow = dashboardRows.length;

  let rNoteRow: number | null = null;
  if (trip.expenses.length > 10) {
    rNoteRow = nextRowNum();
    dashboardRows.push([
      '',
      `Showing the latest 10 of ${trip.expenses.length} expenses. Open the "Common Expense Log" tab for the complete ledger.`,
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
    ]);
  }

  // Spacer + Brand Showcase Footer CTA Banner (high-converting advertisement for TripLedger)
  pushBlankRow();
  const footerRow = nextRowNum();
  dashboardRows.push([
    '',
    'TripLedger  ·  Plan, split & settle group trips free.',
    '',
    '',
    '',
    '',
    'Try TripLedger Free  ↗',
    '',
    '',
    '',
  ]);
  const footerMetaRow = nextRowNum();
  dashboardRows.push([
    '',
    'Pool advances, partial headcount splits & minimum Who-Pays-Whom transfers  ·  Share this sheet with "Viewer" access',
    '',
    '',
    '',
    '',
    'Share Feedback / Report Issue  ↗',
    '',
    '',
    '',
  ]);
  pushBlankRow();
  const dashboardTotalRows = dashboardRows.length;

  const dashboardLayout = {
    totalRows: dashboardTotalRows,
    accentRibbonRow,
    brandTopRow,
    heroTitleRow,
    kpiLabelRow,
    kpiValueRow,
    kpiSubRow,
    tSectionRow,
    tHeaderRow,
    tStartRow,
    tEndRow,
    tEmpty,
    tTotalRow,
    mSectionRow,
    mHeaderRow,
    mStartRow,
    mEndRow,
    mEmpty,
    mTotalRow,
    rSectionRow,
    rHeaderRow,
    rStartRow,
    rEndRow,
    rEmpty,
    rNoteRow,
    footerRow,
    footerMetaRow,
  };

  return {
    safeCurrency,
    poolTotalRow,
    expLastDataRow,
    transferLastRow,
    dashboardLayout,
    data: [
      {
        range: `${quoteSheetTab(DASHBOARD_TAB_NAME)}!A1:J${dashboardTotalRows}`,
        values: dashboardRows,
      },
      { range: `${quoteSheetTab('Settings')}!A1:H25`, values: ws1Rows },
      {
        range: `${quoteSheetTab('Pool Contributions')}!A1:F${poolTotalRow}`,
        values: ws2Rows,
      },
      {
        range: `${quoteSheetTab('Common Expense Log')}!A1:AV${expLastDataRow}`,
        values: ws3Rows,
      },
      { range: `${quoteSheetTab('Expense & Summary')}!A1:H54`, values: ws4Rows },
      {
        range: `${quoteSheetTab('Settlement & Live Report')}!A1:J${transferLastRow}`,
        values: ws5Rows,
      },
    ],
  };
}

interface EnsureTabsResult {
  title: string;
  sheetIdByTitle: Record<string, number>;
  unprotectedTabs: Array<{ title: string; sheetId: number }>;
  dashboardConditionalFormatCount: number;
}

async function ensureSixTabsAndSize(
  spreadsheetId: string,
  accessToken: string,
  minDashboardRows: number,
  minPoolRows: number,
  minExpenseRows: number,
  minTransferRows: number,
): Promise<EnsureTabsResult> {
  const fieldsParam =
    'spreadsheetId,properties.title,sheets(properties,protectedRanges(protectedRangeId,description),conditionalFormats)';
  const meta = await googleFetchJson<SheetMetadataResponse>(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}?fields=${encodeURIComponent(fieldsParam)}`,
    accessToken,
    { method: 'GET' },
  );

  const existingByTitle: Record<
    string,
    {
      sheetId: number;
      index: number;
      rowCount: number;
      columnCount: number;
      protectedRanges: Array<{ protectedRangeId?: number; description?: string }>;
      conditionalFormatCount: number;
    }
  > = {};
  for (const s of meta.sheets ?? []) {
    const t = s.properties?.title;
    const id = s.properties?.sheetId;
    if (t && typeof id === 'number') {
      existingByTitle[t] = {
        sheetId: id,
        index: s.properties?.index ?? 0,
        rowCount: s.properties?.gridProperties?.rowCount ?? 1000,
        columnCount: s.properties?.gridProperties?.columnCount ?? 26,
        protectedRanges: s.protectedRanges ?? [],
        conditionalFormatCount: s.conditionalFormats?.length ?? 0,
      };
    }
  }

  const requiredSpecs: Array<{
    title: string;
    rows: number;
    cols: number;
    targetIndex?: number;
    hideGridlines?: boolean;
  }> = [
    {
      title: DASHBOARD_TAB_NAME,
      rows: Math.max(55, minDashboardRows + 6),
      cols: 10,
      targetIndex: 0,
      hideGridlines: true,
    },
    { title: 'Settings', rows: 35, cols: 10 },
    { title: 'Pool Contributions', rows: Math.max(80, minPoolRows + 10), cols: 8 },
    {
      title: 'Common Expense Log',
      rows: Math.max(120, minExpenseRows + 10),
      cols: 50,
    },
    { title: 'Expense & Summary', rows: 65, cols: 10 },
    {
      title: 'Settlement & Live Report',
      rows: Math.max(70, minTransferRows + 10),
      cols: 12,
    },
  ];

  const requests: Array<Record<string, unknown>> = [];
  for (const spec of requiredSpecs) {
    const existing = existingByTitle[spec.title];
    if (!existing) {
      requests.push({
        addSheet: {
          properties: {
            title: spec.title,
            ...(spec.targetIndex !== undefined ? { index: spec.targetIndex } : {}),
            gridProperties: {
              rowCount: spec.rows,
              columnCount: spec.cols,
              ...(spec.hideGridlines ? { hideGridlines: true } : {}),
            },
          },
        },
      });
    } else {
      const propUpdates: Record<string, unknown> = { sheetId: existing.sheetId };
      const fields: string[] = [];

      if (spec.targetIndex !== undefined && existing.index !== spec.targetIndex) {
        propUpdates.index = spec.targetIndex;
        fields.push('index');
      }
      const gridUpdates: Record<string, unknown> = {};
      if (existing.rowCount < spec.rows) {
        gridUpdates.rowCount = spec.rows;
        fields.push('gridProperties.rowCount');
      }
      if (existing.columnCount < spec.cols) {
        gridUpdates.columnCount = spec.cols;
        fields.push('gridProperties.columnCount');
      }
      if (spec.hideGridlines) {
        gridUpdates.hideGridlines = true;
        fields.push('gridProperties.hideGridlines');
      }
      if (Object.keys(gridUpdates).length > 0) {
        propUpdates.gridProperties = gridUpdates;
      }

      if (fields.length > 0) {
        requests.push({
          updateSheetProperties: {
            properties: propUpdates,
            fields: fields.join(','),
          },
        });
      }
    }
  }

  let finalMeta = meta;
  if (requests.length > 0) {
    await googleFetchJson(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({ requests }),
      },
    );
    finalMeta = await googleFetchJson<SheetMetadataResponse>(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}?fields=${encodeURIComponent(fieldsParam)}`,
      accessToken,
      { method: 'GET' },
    );
  }

  const map: Record<string, number> = {};
  const unprotectedTabs: Array<{ title: string; sheetId: number }> = [];
  let dashboardConditionalFormatCount = 0;

  const tripTabSet = new Set<string>(TRIPLEDGER_SHEET_TABS);

  for (const s of finalMeta.sheets ?? []) {
    const t = s.properties?.title;
    const id = s.properties?.sheetId;
    if (t && typeof id === 'number') {
      map[t] = id;
      if (t === DASHBOARD_TAB_NAME) {
        dashboardConditionalFormatCount = s.conditionalFormats?.length ?? 0;
      }
      if (tripTabSet.has(t)) {
        const hasProtection = (s.protectedRanges ?? []).some(
          (pr) =>
            pr.description === DASHBOARD_PROTECTION_DESC ||
            (typeof pr.description === 'string' &&
              pr.description.startsWith(SHEET_PROTECTION_DESC_PREFIX)),
        );
        if (!hasProtection) {
          unprotectedTabs.push({ title: t, sheetId: id });
        }
      }
    }
  }

  return {
    title: finalMeta.properties?.title || 'TripLedger Sheet',
    sheetIdByTitle: map,
    unprotectedTabs,
    dashboardConditionalFormatCount,
  };
}

type DashboardLayoutMeta = ReturnType<typeof buildFiveTabValueRanges>['dashboardLayout'];

function buildDashboardFormattingRequests(
  sheetId: number,
  layout: DashboardLayoutMeta,
  safeCurrency: string,
  existingConditionalFormatCount: number,
): Array<Record<string, unknown>> {
  const currencyPattern = `"${safeCurrency}"#,##0.00`;
  const signedCurrencyPattern = `+"${safeCurrency}"#,##0.00;-"${safeCurrency}"#,##0.00;"${safeCurrency}"0.00`;

  // TripLedger Signature Coastal Teal & Deep Slate Showcase Palette
  const canvasBg = { red: 0.945, green: 0.961, blue: 0.976 }; // #F1F5F9 cool app canvas
  const whiteBg = { red: 1, green: 1, blue: 1 };
  const deepSlate = { red: 0.059, green: 0.090, blue: 0.165 }; // #0F172A masthead & CTA dark
  const slateBar = { red: 0.118, green: 0.161, blue: 0.231 }; // #1E293B secondary dark bar
  const midnightSlate = { red: 0.043, green: 0.075, blue: 0.141 }; // #0B1324 deep luxury masthead
  const glassSlate = { red: 0.086, green: 0.133, blue: 0.220 }; // #162238 secondary pill button
  const glassBorder = { red: 0.278, green: 0.333, blue: 0.412 }; // #475569 subtle glass border
  const tealHero = { red: 0.059, green: 0.463, blue: 0.431 }; // #0F766E signature TripLedger teal
  const tealBright = { red: 0.078, green: 0.722, blue: 0.651 }; // #14B8A6 electric teal highlight
  const tealGlowBorder = { red: 0.176, green: 0.831, blue: 0.749 }; // #2DD4BF crisp highlight frame
  const tealDark = { red: 0.067, green: 0.369, blue: 0.349 }; // #115E59 deep teal accent
  const tealSoftBg = { red: 0.941, green: 0.992, blue: 0.980 }; // #F0FDFA whisper teal tint
  const mintText = { red: 0.800, green: 0.984, blue: 0.945 }; // #CCFBF1 crisp mint label
  const mintLink = { red: 0.369, green: 0.918, blue: 0.831 }; // #5EEAD4 bright seafoam tagline/link
  const sunGold = { red: 0.961, green: 0.620, blue: 0.043 }; // #F59E0B warm sun accent stripe
  const metaSlate = { red: 0.580, green: 0.639, blue: 0.722 }; // #94A3B8 subtle hero micro-caption
  const emeraldLine = { red: 0.063, green: 0.725, blue: 0.506 }; // #10B981 live status pill border
  const oceanAccent = { red: 0.008, green: 0.518, blue: 0.780 }; // #0284C7 KPI 2 stripe
  const emeraldAccent = { red: 0.020, green: 0.588, blue: 0.412 }; // #059669 KPI 3 stripe
  const emeraldInk = { red: 0.016, green: 0.471, blue: 0.341 }; // #047857 KPI 3 value
  const amberAccent = { red: 0.851, green: 0.467, blue: 0.024 }; // #D97706 KPI 4 stripe
  const amberInk = { red: 0.706, green: 0.325, blue: 0.035 }; // #B45309 KPI 4 value

  const tableHeaderBg = { red: 0.973, green: 0.980, blue: 0.988 }; // #F8FAFC
  const zebraBg = { red: 0.973, green: 0.980, blue: 0.988 }; // #F8FAFC
  const greenBg = { red: 0.925, green: 0.992, blue: 0.961 }; // #ECFDF5
  const greenText = { red: 0.024, green: 0.373, blue: 0.275 }; // #065F46
  const amberBg = { red: 1, green: 0.984, blue: 0.922 }; // #FFFBEB
  const amberText = { red: 0.573, green: 0.251, blue: 0.055 }; // #92400E
  const redBg = { red: 0.996, green: 0.949, blue: 0.949 }; // #FEF2F2
  const redText = { red: 0.600, green: 0.106, blue: 0.106 }; // #991B1B
  const slatePillBg = { red: 0.945, green: 0.961, blue: 0.976 }; // #F1F5F9
  const slatePillText = { red: 0.200, green: 0.255, blue: 0.333 }; // #334155

  const bodyInk = { red: 0.118, green: 0.161, blue: 0.231 }; // #1E293B
  const headerInk = { red: 0.278, green: 0.333, blue: 0.412 }; // #475569
  const mutedInk = { red: 0.392, green: 0.455, blue: 0.545 }; // #64748B
  const footerMuted = { red: 0.796, green: 0.835, blue: 0.882 }; // #CBD5E1
  const cardBorder = { red: 0.886, green: 0.910, blue: 0.941 }; // #E2E8F0
  const medBorder = { red: 0.796, green: 0.835, blue: 0.882 }; // #CBD5E1

  const thinBorder = { style: 'SOLID', color: cardBorder };
  const medRule = { style: 'SOLID', color: medBorder };
  const tealRule = { style: 'SOLID', color: tealHero };
  const tealMedium = { style: 'SOLID_MEDIUM', color: tealHero };
  const tealThick = { style: 'SOLID_THICK', color: tealHero };
  const tealDouble = { style: 'DOUBLE', color: tealHero };
  const noneBorder = { style: 'NONE' };

  const requests: Array<Record<string, unknown>> = [];
  const totalRows = Math.max(layout.totalRows + 2, 46);

  const range = (r1: number, r2: number, c0: number, c1: number) => ({
    sheetId,
    startRowIndex: r1 - 1,
    endRowIndex: r2,
    startColumnIndex: c0,
    endColumnIndex: c1,
  });

  const merge = (r1: number, r2: number, c0: number, c1: number) => {
    requests.push({
      mergeCells: {
        range: range(r1, r2, c0, c1),
        mergeType: 'MERGE_ALL',
      },
    });
  };

  const setRowHeight = (r1: number, r2: number, px: number) => {
    requests.push({
      updateDimensionProperties: {
        range: {
          sheetId,
          dimension: 'ROWS',
          startIndex: r1 - 1,
          endIndex: r2,
        },
        properties: { pixelSize: px },
        fields: 'pixelSize',
      },
    });
  };

  const styleCells = (
    r1: number,
    r2: number,
    c0: number,
    c1: number,
    format: Record<string, unknown>,
    fields: string,
  ) => {
    requests.push({
      repeatCell: {
        range: range(r1, r2, c0, c1),
        cell: { userEnteredFormat: format },
        fields: `userEnteredFormat(${fields})`,
      },
    });
  };

  const setBorders = (
    r1: number,
    r2: number,
    c0: number,
    c1: number,
    borders: Record<string, unknown>,
  ) => {
    requests.push({
      updateBorders: {
        range: range(r1, r2, c0, c1),
        ...borders,
      },
    });
  };

  // 1. Delete old conditional format rules cleanly (reverse order)
  for (let i = existingConditionalFormatCount - 1; i >= 0; i--) {
    requests.push({
      deleteConditionalFormatRule: { sheetId, index: i },
    });
  }

  // 2. Clear previous merges & paint clean cool-slate canvas backdrop
  requests.push({
    unmergeCells: { range: range(1, Math.max(totalRows, 100), 0, 10) },
  });
  styleCells(
    1,
    totalRows,
    0,
    10,
    {
      backgroundColor: canvasBg,
      textFormat: {
        fontFamily: 'Roboto',
        fontSize: 9,
        foregroundColor: bodyInk,
        bold: false,
      },
      verticalAlignment: 'MIDDLE',
      horizontalAlignment: 'LEFT',
      wrapStrategy: 'CLIP',
      padding: { top: 4, bottom: 4, left: 10, right: 10 },
    },
    'backgroundColor,textFormat,verticalAlignment,horizontalAlignment,wrapStrategy,padding',
  );
  setBorders(1, totalRows, 0, 10, {
    top: noneBorder,
    bottom: noneBorder,
    left: noneBorder,
    right: noneBorder,
    innerHorizontal: noneBorder,
    innerVertical: noneBorder,
  });

  // 3. Balanced column widths (square TL emblem col B + crisp header buttons + airy tables)
  const colWidths = [28, 58, 208, 112, 152, 140, 148, 148, 168, 28];
  colWidths.forEach((px, idx) => {
    requests.push({
      updateDimensionProperties: {
        range: {
          sheetId,
          dimension: 'COLUMNS',
          startIndex: idx,
          endIndex: idx + 1,
        },
        properties: { pixelSize: px },
        fields: 'pixelSize',
      },
    });
  });

  // 4. Signature TripLedger Teal tab color, hidden gridlines, full mobile scroll
  requests.push({
    updateSheetProperties: {
      properties: {
        sheetId,
        tabColorStyle: { rgbColor: tealHero },
        gridProperties: {
          hideGridlines: true,
          frozenRowCount: 0,
        },
      },
      fields: 'tabColorStyle,gridProperties(hideGridlines,frozenRowCount)',
    },
  });

  // 5. Clean Minimal Header: Tri-Tone Ribbon · Playfair Display TripLedger + LIVE SYNC · Trip Name Strip
  setRowHeight(1, 1, 14);
  setRowHeight(layout.accentRibbonRow, layout.accentRibbonRow, 5);
  setRowHeight(layout.brandTopRow, layout.brandTopRow, 74);
  setRowHeight(layout.heroTitleRow, layout.heroTitleRow, 48);

  // Row 2: Tri-tone architectural accent ribbon
  merge(layout.accentRibbonRow, layout.accentRibbonRow, 1, 4);
  merge(layout.accentRibbonRow, layout.accentRibbonRow, 4, 7);
  merge(layout.accentRibbonRow, layout.accentRibbonRow, 7, 9);
  const ribbonBase = {
    textFormat: { fontFamily: 'Montserrat', fontSize: 1 },
    padding: { top: 0, bottom: 0, left: 0, right: 0 },
  };
  styleCells(
    layout.accentRibbonRow,
    layout.accentRibbonRow,
    1,
    4,
    { backgroundColor: tealBright, ...ribbonBase },
    'backgroundColor,textFormat,padding',
  );
  styleCells(
    layout.accentRibbonRow,
    layout.accentRibbonRow,
    4,
    7,
    { backgroundColor: tealHero, ...ribbonBase },
    'backgroundColor,textFormat,padding',
  );
  styleCells(
    layout.accentRibbonRow,
    layout.accentRibbonRow,
    7,
    9,
    { backgroundColor: sunGold, ...ribbonBase },
    'backgroundColor,textFormat,padding',
  );

  // Row 3: Deep Midnight Slate Brand Bar — TripLedger (Playfair Display) + ● LIVE SYNC · READ-ONLY ONLY
  merge(layout.brandTopRow, layout.brandTopRow, 1, 6);
  merge(layout.brandTopRow, layout.brandTopRow, 6, 9);

  styleCells(
    layout.brandTopRow,
    layout.brandTopRow,
    1,
    6,
    {
      backgroundColor: midnightSlate,
      textFormat: {
        fontFamily: 'Playfair Display',
        fontSize: 34,
        bold: true,
        foregroundColor: whiteBg,
      },
      horizontalAlignment: 'LEFT',
      verticalAlignment: 'MIDDLE',
      padding: { top: 8, bottom: 8, left: 24, right: 12 },
    },
    'backgroundColor,textFormat,horizontalAlignment,verticalAlignment,padding',
  );
  styleCells(
    layout.brandTopRow,
    layout.brandTopRow,
    6,
    9,
    {
      backgroundColor: midnightSlate,
      textFormat: {
        fontFamily: 'Montserrat',
        fontSize: 10,
        bold: true,
        foregroundColor: mintLink,
      },
      horizontalAlignment: 'RIGHT',
      verticalAlignment: 'MIDDLE',
      padding: { top: 8, bottom: 8, left: 12, right: 24 },
    },
    'backgroundColor,textFormat,horizontalAlignment,verticalAlignment,padding',
  );
  setBorders(layout.brandTopRow, layout.brandTopRow, 1, 9, {
    bottom: { style: 'SOLID_MEDIUM', color: tealBright },
  });

  // Row 4: Clean White Trip Name Strip + live trip meta
  merge(layout.heroTitleRow, layout.heroTitleRow, 1, 6);
  merge(layout.heroTitleRow, layout.heroTitleRow, 6, 9);

  styleCells(
    layout.heroTitleRow,
    layout.heroTitleRow,
    1,
    6,
    {
      backgroundColor: whiteBg,
      textFormat: {
        fontFamily: 'Montserrat',
        fontSize: 18,
        bold: true,
        foregroundColor: midnightSlate,
      },
      verticalAlignment: 'MIDDLE',
      horizontalAlignment: 'LEFT',
      padding: { top: 6, bottom: 6, left: 22, right: 12 },
    },
    'backgroundColor,textFormat,verticalAlignment,horizontalAlignment,padding',
  );
  styleCells(
    layout.heroTitleRow,
    layout.heroTitleRow,
    6,
    9,
    {
      backgroundColor: whiteBg,
      textFormat: {
        fontFamily: 'Roboto',
        fontSize: 9,
        bold: true,
        foregroundColor: mutedInk,
      },
      verticalAlignment: 'MIDDLE',
      horizontalAlignment: 'RIGHT',
      padding: { top: 6, bottom: 6, left: 10, right: 22 },
    },
    'backgroundColor,textFormat,verticalAlignment,horizontalAlignment,padding',
  );
  setBorders(layout.heroTitleRow, layout.heroTitleRow, 1, 9, {
    bottom: medRule,
    right: thinBorder,
  });
  setBorders(layout.heroTitleRow, layout.heroTitleRow, 1, 2, {
    left: tealThick,
  });

  // 6. Four Crisp Elevated Fintech KPI Cards with Colored Top Accent Stripes
  setRowHeight(layout.heroTitleRow + 1, layout.heroTitleRow + 1, 14);
  setRowHeight(layout.kpiLabelRow, layout.kpiLabelRow, 24);
  setRowHeight(layout.kpiValueRow, layout.kpiValueRow, 38);
  setRowHeight(layout.kpiSubRow, layout.kpiSubRow, 24);

  const kpiCards: Array<{
    c0: number;
    c1: number;
    stripe: { red: number; green: number; blue: number };
    valueColor: { red: number; green: number; blue: number };
  }> = [
    { c0: 1, c1: 3, stripe: tealHero, valueColor: deepSlate },
    { c0: 3, c1: 5, stripe: oceanAccent, valueColor: deepSlate },
    { c0: 5, c1: 7, stripe: emeraldAccent, valueColor: emeraldInk },
    { c0: 7, c1: 9, stripe: amberAccent, valueColor: amberInk },
  ];
  kpiCards.forEach(({ c0, c1, stripe, valueColor }) => {
    merge(layout.kpiLabelRow, layout.kpiLabelRow, c0, c1);
    merge(layout.kpiValueRow, layout.kpiValueRow, c0, c1);
    merge(layout.kpiSubRow, layout.kpiSubRow, c0, c1);

    styleCells(
      layout.kpiLabelRow,
      layout.kpiSubRow,
      c0,
      c1,
      {
        backgroundColor: whiteBg,
        padding: { top: 3, bottom: 3, left: 14, right: 12 },
      },
      'backgroundColor,padding',
    );
    styleCells(
      layout.kpiLabelRow,
      layout.kpiLabelRow,
      c0,
      c1,
      {
        textFormat: {
          fontFamily: 'Roboto',
          fontSize: 8,
          bold: true,
          foregroundColor: mutedInk,
        },
        verticalAlignment: 'BOTTOM',
      },
      'textFormat,verticalAlignment',
    );
    styleCells(
      layout.kpiValueRow,
      layout.kpiValueRow,
      c0,
      c1,
      {
        textFormat: {
          fontFamily: 'Roboto',
          fontSize: 17,
          bold: true,
          foregroundColor: valueColor,
        },
        numberFormat: { type: 'CURRENCY', pattern: currencyPattern },
        verticalAlignment: 'MIDDLE',
      },
      'textFormat,numberFormat,verticalAlignment',
    );
    styleCells(
      layout.kpiSubRow,
      layout.kpiSubRow,
      c0,
      c1,
      {
        textFormat: {
          fontFamily: 'Roboto',
          fontSize: 8,
          foregroundColor: mutedInk,
        },
        verticalAlignment: 'TOP',
      },
      'textFormat,verticalAlignment',
    );
    setBorders(layout.kpiLabelRow, layout.kpiSubRow, c0, c1, {
      top: { style: 'SOLID_MEDIUM', color: stripe },
      bottom: medRule,
      left: thinBorder,
      right: thinBorder,
    });
  });

  // Helper: Modern Card Section Header with crisp Coastal Teal left bar
  const styleSectionBanner = (row: number) => {
    setRowHeight(row - 1, row - 1, 16);
    setRowHeight(row, row, 34);
    merge(row, row, 1, 9);
    styleCells(
      row,
      row,
      1,
      9,
      {
        backgroundColor: whiteBg,
        textFormat: {
          fontFamily: 'Roboto',
          fontSize: 10,
          bold: true,
          foregroundColor: deepSlate,
        },
        verticalAlignment: 'MIDDLE',
        horizontalAlignment: 'LEFT',
        padding: { top: 6, bottom: 6, left: 14, right: 12 },
      },
      'backgroundColor,textFormat,verticalAlignment,horizontalAlignment,padding',
    );
    setBorders(row, row, 1, 9, {
      top: thinBorder,
      bottom: thinBorder,
      left: tealThick,
      right: thinBorder,
    });
  };

  const styleTableHeader = (row: number) => {
    setRowHeight(row, row, 28);
    styleCells(
      row,
      row,
      1,
      9,
      {
        backgroundColor: tableHeaderBg,
        textFormat: {
          fontFamily: 'Roboto',
          fontSize: 8,
          bold: true,
          foregroundColor: headerInk,
        },
        verticalAlignment: 'MIDDLE',
        padding: { top: 4, bottom: 4, left: 10, right: 10 },
      },
      'backgroundColor,textFormat,verticalAlignment,padding',
    );
    setBorders(row, row, 1, 9, {
      bottom: medRule,
      left: thinBorder,
      right: thinBorder,
    });
  };

  const styleDataZebra = (startRow: number, endRow: number) => {
    setRowHeight(startRow, endRow, 30);
    for (let r = startRow; r <= endRow; r++) {
      styleCells(
        r,
        r,
        1,
        9,
        {
          backgroundColor: (r - startRow) % 2 === 1 ? zebraBg : whiteBg,
          textFormat: {
            fontFamily: 'Roboto',
            fontSize: 9,
            foregroundColor: bodyInk,
          },
          verticalAlignment: 'MIDDLE',
          padding: { top: 4, bottom: 4, left: 10, right: 10 },
        },
        'backgroundColor,textFormat,verticalAlignment,padding',
      );
    }
    setBorders(startRow, endRow, 1, 9, {
      innerHorizontal: thinBorder,
      bottom: thinBorder,
      left: thinBorder,
      right: thinBorder,
    });
  };

  const styleEmptyMessage = (row: number) => {
    setRowHeight(row, row, 36);
    merge(row, row, 1, 9);
    styleCells(
      row,
      row,
      1,
      9,
      {
        backgroundColor: whiteBg,
        textFormat: {
          fontFamily: 'Roboto',
          fontSize: 9,
          italic: true,
          foregroundColor: mutedInk,
        },
        horizontalAlignment: 'CENTER',
        verticalAlignment: 'MIDDLE',
      },
      'backgroundColor,textFormat,horizontalAlignment,verticalAlignment',
    );
    setBorders(row, row, 1, 9, {
      bottom: thinBorder,
      left: thinBorder,
      right: thinBorder,
    });
  };

  const addStatusRule = (
    r1: number,
    r2: number,
    c0: number,
    c1: number,
    matchText: string,
    bg: { red: number; green: number; blue: number },
    fg: { red: number; green: number; blue: number },
    index: number,
  ) => {
    requests.push({
      addConditionalFormatRule: {
        rule: {
          ranges: [range(r1, r2, c0, c1)],
          booleanRule: {
            condition: {
              type: 'TEXT_EQ',
              values: [{ userEnteredValue: matchText }],
            },
            format: {
              backgroundColor: bg,
              textFormat: { foregroundColor: fg, bold: true },
            },
          },
        },
        index,
      },
    });
  };

  let cfIndex = 0;

  // 7. Section 1: Who Pays Whom
  styleSectionBanner(layout.tSectionRow);
  styleTableHeader(layout.tHeaderRow);
  merge(layout.tHeaderRow, layout.tHeaderRow, 2, 4);
  styleCells(layout.tHeaderRow, layout.tHeaderRow, 1, 2, { horizontalAlignment: 'CENTER' }, 'horizontalAlignment');
  styleCells(layout.tHeaderRow, layout.tHeaderRow, 5, 6, { horizontalAlignment: 'RIGHT' }, 'horizontalAlignment');
  styleCells(layout.tHeaderRow, layout.tHeaderRow, 6, 7, { horizontalAlignment: 'CENTER' }, 'horizontalAlignment');

  if (layout.tEmpty) {
    styleEmptyMessage(layout.tStartRow);
  } else {
    styleDataZebra(layout.tStartRow, layout.tEndRow);
    for (let r = layout.tStartRow; r <= layout.tEndRow; r++) {
      merge(r, r, 2, 4);
    }
    styleCells(layout.tStartRow, layout.tEndRow, 1, 2, { horizontalAlignment: 'CENTER', textFormat: { fontFamily: 'Roboto', fontSize: 9, foregroundColor: mutedInk } }, 'horizontalAlignment,textFormat');
    styleCells(layout.tStartRow, layout.tEndRow, 2, 4, { textFormat: { fontFamily: 'Roboto', fontSize: 9, bold: true, foregroundColor: deepSlate } }, 'textFormat');
    styleCells(layout.tStartRow, layout.tEndRow, 4, 5, { textFormat: { fontFamily: 'Roboto', fontSize: 9, bold: true, foregroundColor: tealHero } }, 'textFormat');
    styleCells(
      layout.tStartRow,
      layout.tEndRow,
      5,
      6,
      {
        horizontalAlignment: 'RIGHT',
        numberFormat: { type: 'CURRENCY', pattern: currencyPattern },
        textFormat: { fontFamily: 'Roboto', fontSize: 9, bold: true, foregroundColor: deepSlate },
      },
      'horizontalAlignment,numberFormat,textFormat',
    );
    styleCells(layout.tStartRow, layout.tEndRow, 6, 7, { horizontalAlignment: 'CENTER' }, 'horizontalAlignment');
    styleCells(layout.tStartRow, layout.tEndRow, 7, 9, { textFormat: { fontFamily: 'Roboto', fontSize: 9, foregroundColor: mutedInk } }, 'textFormat');
    addStatusRule(layout.tStartRow, layout.tEndRow, 6, 7, 'Pending', amberBg, amberText, cfIndex++);
    addStatusRule(layout.tStartRow, layout.tEndRow, 6, 7, 'Paid / Settled', greenBg, greenText, cfIndex++);
  }

  setRowHeight(layout.tTotalRow, layout.tTotalRow, 32);
  merge(layout.tTotalRow, layout.tTotalRow, 2, 4);
  styleCells(
    layout.tTotalRow,
    layout.tTotalRow,
    1,
    9,
    {
      backgroundColor: tealSoftBg,
      textFormat: { fontFamily: 'Roboto', fontSize: 9, bold: true, foregroundColor: deepSlate },
      verticalAlignment: 'MIDDLE',
      padding: { top: 4, bottom: 4, left: 10, right: 10 },
    },
    'backgroundColor,textFormat,verticalAlignment,padding',
  );
  styleCells(
    layout.tTotalRow,
    layout.tTotalRow,
    5,
    6,
    {
      horizontalAlignment: 'RIGHT',
      numberFormat: { type: 'CURRENCY', pattern: currencyPattern },
      textFormat: { fontFamily: 'Roboto', fontSize: 9, bold: true, foregroundColor: amberText },
    },
    'horizontalAlignment,numberFormat,textFormat',
  );
  styleCells(layout.tTotalRow, layout.tTotalRow, 6, 7, { horizontalAlignment: 'CENTER', textFormat: { fontFamily: 'Roboto', fontSize: 8, bold: true, foregroundColor: mutedInk } }, 'horizontalAlignment,textFormat');
  styleCells(
    layout.tTotalRow,
    layout.tTotalRow,
    7,
    8,
    {
      horizontalAlignment: 'RIGHT',
      numberFormat: { type: 'CURRENCY', pattern: currencyPattern },
      textFormat: { fontFamily: 'Roboto', fontSize: 9, bold: true, foregroundColor: greenText },
    },
    'horizontalAlignment,numberFormat,textFormat',
  );
  styleCells(layout.tTotalRow, layout.tTotalRow, 8, 9, { textFormat: { fontFamily: 'Roboto', fontSize: 8, bold: true, foregroundColor: mutedInk } }, 'textFormat');
  setBorders(layout.tTotalRow, layout.tTotalRow, 1, 9, {
    top: tealRule,
    bottom: tealDouble,
    left: thinBorder,
    right: thinBorder,
  });

  // 8. Section 2: Member Balance Summary
  styleSectionBanner(layout.mSectionRow);
  styleTableHeader(layout.mHeaderRow);
  styleCells(layout.mHeaderRow, layout.mHeaderRow, 1, 2, { horizontalAlignment: 'CENTER' }, 'horizontalAlignment');
  styleCells(layout.mHeaderRow, layout.mHeaderRow, 3, 8, { horizontalAlignment: 'RIGHT' }, 'horizontalAlignment');
  styleCells(layout.mHeaderRow, layout.mHeaderRow, 8, 9, { horizontalAlignment: 'CENTER' }, 'horizontalAlignment');

  if (layout.mEmpty) {
    styleEmptyMessage(layout.mStartRow);
  } else {
    styleDataZebra(layout.mStartRow, layout.mEndRow);
    styleCells(layout.mStartRow, layout.mEndRow, 1, 2, { horizontalAlignment: 'CENTER', textFormat: { fontFamily: 'Roboto', fontSize: 9, foregroundColor: mutedInk } }, 'horizontalAlignment,textFormat');
    styleCells(layout.mStartRow, layout.mEndRow, 2, 3, { textFormat: { fontFamily: 'Roboto', fontSize: 9, bold: true, foregroundColor: deepSlate } }, 'textFormat');
    styleCells(
      layout.mStartRow,
      layout.mEndRow,
      3,
      4,
      { horizontalAlignment: 'RIGHT', numberFormat: { type: 'NUMBER', pattern: '#,##0' } },
      'horizontalAlignment,numberFormat',
    );
    styleCells(
      layout.mStartRow,
      layout.mEndRow,
      4,
      7,
      { horizontalAlignment: 'RIGHT', numberFormat: { type: 'CURRENCY', pattern: currencyPattern } },
      'horizontalAlignment,numberFormat',
    );
    styleCells(
      layout.mStartRow,
      layout.mEndRow,
      7,
      8,
      {
        horizontalAlignment: 'RIGHT',
        numberFormat: { type: 'CURRENCY', pattern: signedCurrencyPattern },
        textFormat: { fontFamily: 'Roboto', fontSize: 9, bold: true, foregroundColor: deepSlate },
      },
      'horizontalAlignment,numberFormat,textFormat',
    );
    styleCells(layout.mStartRow, layout.mEndRow, 8, 9, { horizontalAlignment: 'CENTER' }, 'horizontalAlignment');
    addStatusRule(layout.mStartRow, layout.mEndRow, 8, 9, 'To Receive', greenBg, greenText, cfIndex++);
    addStatusRule(layout.mStartRow, layout.mEndRow, 8, 9, 'Due to Pay', redBg, redText, cfIndex++);
    addStatusRule(layout.mStartRow, layout.mEndRow, 8, 9, 'Settled', slatePillBg, slatePillText, cfIndex++);
  }

  setRowHeight(layout.mTotalRow, layout.mTotalRow, 32);
  styleCells(
    layout.mTotalRow,
    layout.mTotalRow,
    1,
    9,
    {
      backgroundColor: tealSoftBg,
      textFormat: { fontFamily: 'Roboto', fontSize: 9, bold: true, foregroundColor: deepSlate },
      verticalAlignment: 'MIDDLE',
      padding: { top: 4, bottom: 4, left: 10, right: 10 },
    },
    'backgroundColor,textFormat,verticalAlignment,padding',
  );
  styleCells(layout.mTotalRow, layout.mTotalRow, 3, 4, { horizontalAlignment: 'RIGHT', numberFormat: { type: 'NUMBER', pattern: '#,##0' } }, 'horizontalAlignment,numberFormat');
  styleCells(layout.mTotalRow, layout.mTotalRow, 4, 8, { horizontalAlignment: 'RIGHT', numberFormat: { type: 'CURRENCY', pattern: currencyPattern } }, 'horizontalAlignment,numberFormat');
  styleCells(layout.mTotalRow, layout.mTotalRow, 8, 9, { horizontalAlignment: 'CENTER', textFormat: { fontFamily: 'Roboto', fontSize: 9, bold: true, foregroundColor: greenText } }, 'horizontalAlignment,textFormat');
  setBorders(layout.mTotalRow, layout.mTotalRow, 1, 9, {
    top: tealRule,
    bottom: tealDouble,
    left: thinBorder,
    right: thinBorder,
  });

  // 9. Section 3: Recent Expenses (Latest 10) — Spending by Category removed per user preference
  styleSectionBanner(layout.rSectionRow);
  styleTableHeader(layout.rHeaderRow);
  styleCells(layout.rHeaderRow, layout.rHeaderRow, 1, 2, { horizontalAlignment: 'CENTER' }, 'horizontalAlignment');
  styleCells(layout.rHeaderRow, layout.rHeaderRow, 3, 4, { horizontalAlignment: 'CENTER' }, 'horizontalAlignment');
  styleCells(layout.rHeaderRow, layout.rHeaderRow, 5, 7, { horizontalAlignment: 'RIGHT' }, 'horizontalAlignment');
  styleCells(layout.rHeaderRow, layout.rHeaderRow, 8, 9, { horizontalAlignment: 'CENTER' }, 'horizontalAlignment');

  if (layout.rEmpty) {
    styleEmptyMessage(layout.rStartRow);
  } else {
    styleDataZebra(layout.rStartRow, layout.rEndRow);
    styleCells(layout.rStartRow, layout.rEndRow, 1, 2, { horizontalAlignment: 'CENTER', textFormat: { fontFamily: 'Roboto', fontSize: 9, foregroundColor: mutedInk } }, 'horizontalAlignment,textFormat');
    styleCells(layout.rStartRow, layout.rEndRow, 2, 3, { textFormat: { fontFamily: 'Roboto', fontSize: 9, bold: true, foregroundColor: deepSlate } }, 'textFormat');
    styleCells(layout.rStartRow, layout.rEndRow, 3, 4, { horizontalAlignment: 'CENTER', textFormat: { fontFamily: 'Roboto', fontSize: 9, foregroundColor: mutedInk }, numberFormat: { type: 'DATE', pattern: 'yyyy-mm-dd' } }, 'horizontalAlignment,textFormat,numberFormat');
    styleCells(layout.rStartRow, layout.rEndRow, 4, 5, { textFormat: { fontFamily: 'Roboto', fontSize: 9, foregroundColor: bodyInk } }, 'textFormat');
    styleCells(layout.rStartRow, layout.rEndRow, 5, 6, { horizontalAlignment: 'RIGHT', numberFormat: { type: 'NUMBER', pattern: '#,##0' } }, 'horizontalAlignment,numberFormat');
    styleCells(
      layout.rStartRow,
      layout.rEndRow,
      6,
      7,
      {
        horizontalAlignment: 'RIGHT',
        numberFormat: { type: 'CURRENCY', pattern: currencyPattern },
        textFormat: { fontFamily: 'Roboto', fontSize: 9, bold: true, foregroundColor: deepSlate },
      },
      'horizontalAlignment,numberFormat,textFormat',
    );
    styleCells(layout.rStartRow, layout.rEndRow, 8, 9, { horizontalAlignment: 'CENTER', textFormat: { fontFamily: 'Roboto', fontSize: 8, bold: true, foregroundColor: slatePillText } }, 'horizontalAlignment,textFormat');
    addStatusRule(layout.rStartRow, layout.rEndRow, 8, 9, 'Partial Split', tealSoftBg, tealHero, cfIndex++);
    addStatusRule(layout.rStartRow, layout.rEndRow, 8, 9, 'Full Group', slatePillBg, slatePillText, cfIndex++);
  }

  if (layout.rNoteRow !== null) {
    setRowHeight(layout.rNoteRow, layout.rNoteRow, 26);
    merge(layout.rNoteRow, layout.rNoteRow, 1, 9);
    styleCells(
      layout.rNoteRow,
      layout.rNoteRow,
      1,
      9,
      {
        backgroundColor: whiteBg,
        textFormat: { fontFamily: 'Roboto', fontSize: 8, italic: true, foregroundColor: mutedInk },
        horizontalAlignment: 'CENTER',
        verticalAlignment: 'MIDDLE',
      },
      'backgroundColor,textFormat,horizontalAlignment,verticalAlignment',
    );
    setBorders(layout.rNoteRow, layout.rNoteRow, 1, 9, {
      bottom: medRule,
      left: thinBorder,
      right: thinBorder,
    });
  }

  // 11. High-Converting TripLedger Brand CTA Footer Banner
  setRowHeight(layout.footerRow - 1, layout.footerRow - 1, 20);
  setRowHeight(layout.footerRow, layout.footerRow, 46);
  merge(layout.footerRow, layout.footerRow, 1, 6);
  merge(layout.footerRow, layout.footerRow, 6, 9);

  styleCells(
    layout.footerRow,
    layout.footerRow,
    1,
    6,
    {
      backgroundColor: deepSlate,
      textFormat: {
        fontFamily: 'Roboto',
        fontSize: 13,
        bold: true,
        foregroundColor: whiteBg,
      },
      horizontalAlignment: 'LEFT',
      verticalAlignment: 'MIDDLE',
      padding: { top: 8, bottom: 8, left: 18, right: 12 },
    },
    'backgroundColor,textFormat,horizontalAlignment,verticalAlignment,padding',
  );
  styleCells(
    layout.footerRow,
    layout.footerRow,
    6,
    9,
    {
      backgroundColor: tealHero,
      textFormat: {
        fontFamily: 'Montserrat',
        fontSize: 11,
        bold: true,
        foregroundColor: whiteBg,
        underline: false,
        link: { uri: TRIPLEDGER_SITE_URL },
      },
      horizontalAlignment: 'CENTER',
      verticalAlignment: 'MIDDLE',
      padding: { top: 8, bottom: 8, left: 12, right: 12 },
    },
    'backgroundColor,textFormat,horizontalAlignment,verticalAlignment,padding',
  );
  setBorders(layout.footerRow, layout.footerRow, 1, 9, {
    top: tealMedium,
  });

  setRowHeight(layout.footerMetaRow, layout.footerMetaRow, 28);
  merge(layout.footerMetaRow, layout.footerMetaRow, 1, 6);
  merge(layout.footerMetaRow, layout.footerMetaRow, 6, 9);
  styleCells(
    layout.footerMetaRow,
    layout.footerMetaRow,
    1,
    6,
    {
      backgroundColor: slateBar,
      textFormat: { fontFamily: 'Roboto', fontSize: 8, foregroundColor: footerMuted },
      horizontalAlignment: 'LEFT',
      verticalAlignment: 'MIDDLE',
      padding: { top: 4, bottom: 4, left: 16, right: 12 },
    },
    'backgroundColor,textFormat,horizontalAlignment,verticalAlignment,padding',
  );
  styleCells(
    layout.footerMetaRow,
    layout.footerMetaRow,
    6,
    9,
    {
      backgroundColor: slateBar,
      textFormat: {
        fontFamily: 'Roboto',
        fontSize: 8,
        bold: true,
        foregroundColor: mintLink,
        underline: true,
        link: { uri: TRIPLEDGER_FEEDBACK_URL },
      },
      horizontalAlignment: 'CENTER',
      verticalAlignment: 'MIDDLE',
      padding: { top: 4, bottom: 4, left: 12, right: 12 },
    },
    'backgroundColor,textFormat,horizontalAlignment,verticalAlignment,padding',
  );
  setBorders(layout.footerMetaRow, layout.footerMetaRow, 1, 9, {
    bottom: { style: 'SOLID', color: deepSlate },
  });
  setRowHeight(layout.footerMetaRow + 1, layout.footerMetaRow + 1, 18);

  return requests;
}

function buildFormattingRequests(
  sheetIdByTitle: Record<string, number>,
  safeCurrency: string,
  poolTotalRow: number,
  expLastDataRow: number,
  transferLastRow: number,
): Array<Record<string, unknown>> {
  const currencyPattern = `"${safeCurrency}"#,##0.00`;
  const tealBg = { red: 0.059, green: 0.463, blue: 0.431 }; // #0F766E
  const softHeaderBg = { red: 0.902, green: 0.957, blue: 0.945 }; // #E6F4F1
  const whiteText = { red: 1, green: 1, blue: 1 };
  const darkText = { red: 0.06, green: 0.09, blue: 0.16 };

  const requests: Array<Record<string, unknown>> = [];

  const addBoldBanner = (sheetId: number, rowIdx: number, colCount: number) => {
    requests.push({
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: rowIdx,
          endRowIndex: rowIdx + 1,
          startColumnIndex: 0,
          endColumnIndex: colCount,
        },
        cell: {
          userEnteredFormat: {
            backgroundColor: tealBg,
            textFormat: { bold: true, fontSize: 11, foregroundColor: whiteText },
          },
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat)',
      },
    });
  };

  const addTableHeader = (sheetId: number, rowIdx: number, colCount: number) => {
    requests.push({
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: rowIdx,
          endRowIndex: rowIdx + 1,
          startColumnIndex: 0,
          endColumnIndex: colCount,
        },
        cell: {
          userEnteredFormat: {
            backgroundColor: softHeaderBg,
            textFormat: { bold: true, foregroundColor: darkText },
          },
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat)',
      },
    });
  };

  const addNumberFormat = (
    sheetId: number,
    startRow: number,
    endRow: number,
    startCol: number,
    endCol: number,
    type: 'CURRENCY' | 'PERCENT',
    pattern: string,
  ) => {
    requests.push({
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: startRow,
          endRowIndex: endRow,
          startColumnIndex: startCol,
          endColumnIndex: endCol,
        },
        cell: {
          userEnteredFormat: {
            numberFormat: { type, pattern },
          },
        },
        fields: 'userEnteredFormat.numberFormat',
      },
    });
  };

  const s1 = sheetIdByTitle['Settings'];
  if (typeof s1 === 'number') {
    addBoldBanner(s1, 0, 8);
    addTableHeader(s1, 3, 8);
    addTableHeader(s1, 24, 3);
  }

  const s2 = sheetIdByTitle['Pool Contributions'];
  if (typeof s2 === 'number') {
    addBoldBanner(s2, 0, 6);
    addTableHeader(s2, 3, 6);
    addTableHeader(s2, poolTotalRow - 1, 6);
    addNumberFormat(s2, 4, poolTotalRow, 3, 4, 'CURRENCY', currencyPattern);
  }

  const s3 = sheetIdByTitle['Common Expense Log'];
  if (typeof s3 === 'number') {
    addBoldBanner(s3, 0, 10);
    addTableHeader(s3, 3, 48);
    addNumberFormat(s3, 4, expLastDataRow, 4, 5, 'CURRENCY', currencyPattern);
    addNumberFormat(s3, 4, expLastDataRow, 28, 48, 'CURRENCY', currencyPattern);
  }

  const s4 = sheetIdByTitle['Expense & Summary'];
  if (typeof s4 === 'number') {
    addBoldBanner(s4, 0, 8);
    addTableHeader(s4, 9, 8);
    addTableHeader(s4, 30, 8);
    addTableHeader(s4, 33, 5);
    addNumberFormat(s4, 5, 7, 2, 3, 'CURRENCY', currencyPattern);
    addNumberFormat(s4, 3, 7, 6, 7, 'CURRENCY', currencyPattern);
    addNumberFormat(s4, 10, 31, 3, 8, 'CURRENCY', currencyPattern);
    addNumberFormat(s4, 34, 54, 2, 4, 'CURRENCY', currencyPattern);
    addNumberFormat(s4, 34, 54, 4, 5, 'PERCENT', '0.0%');
  }

  const s5 = sheetIdByTitle['Settlement & Live Report'];
  if (typeof s5 === 'number') {
    addBoldBanner(s5, 0, 10);
    addTableHeader(s5, 7, 10);
    addTableHeader(s5, 28, 10);
    addTableHeader(s5, 33, 9);
    addNumberFormat(s5, 3, 5, 2, 3, 'CURRENCY', currencyPattern);
    addNumberFormat(s5, 3, 5, 5, 6, 'CURRENCY', currencyPattern);
    addNumberFormat(s5, 4, 5, 8, 9, 'CURRENCY', currencyPattern);
    addNumberFormat(s5, 8, 29, 3, 6, 'CURRENCY', currencyPattern);
    addNumberFormat(s5, 8, 29, 7, 9, 'CURRENCY', currencyPattern);
    addNumberFormat(s5, 34, transferLastRow, 4, 5, 'CURRENCY', currencyPattern);
  }

  return requests;
}

export async function syncTripToGoogleSheet(
  trip: TripState,
  spreadsheetId: string,
  accessToken: string,
  options: { applyFormatting?: boolean; updateTitle?: boolean } = {},
): Promise<{ spreadsheetTitle: string; syncedAt: string }> {
  if (!isValidSpreadsheetId(spreadsheetId)) {
    throw new Error('Invalid Google Spreadsheet ID.');
  }

  const built = buildFiveTabValueRanges(trip);
  const {
    title,
    sheetIdByTitle,
    unprotectedTabs,
    dashboardConditionalFormatCount,
  } = await ensureSixTabsAndSize(
    spreadsheetId,
    accessToken,
    built.dashboardLayout.totalRows,
    built.poolTotalRow,
    built.expLastDataRow,
    built.transferLastRow,
  );

  // CRITICAL: Unmerge Trip Dashboard BEFORE clearing/writing values so Google Sheets never
  // discards new values landing in non-top-left cells of older merged header regions!
  const preDashSheetId = sheetIdByTitle[DASHBOARD_TAB_NAME];
  if (typeof preDashSheetId === 'number') {
    await googleFetchJson(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [
            {
              unmergeCells: {
                range: {
                  sheetId: preDashSheetId,
                  startRowIndex: 0,
                  endRowIndex: Math.max(100, built.dashboardLayout.totalRows + 10),
                  startColumnIndex: 0,
                  endColumnIndex: 10,
                },
              },
            },
          ],
        }),
      },
    );
  }

  // Clear existing 6-tab ranges cleanly so deletions/edits leave zero stale rows
  await googleFetchJson(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        ranges: [
          `${quoteSheetTab(DASHBOARD_TAB_NAME)}!A1:J${Math.max(100, built.dashboardLayout.totalRows + 10)}`,
          `${quoteSheetTab('Settings')}!A1:H30`,
          `${quoteSheetTab('Pool Contributions')}!A1:F${Math.max(80, built.poolTotalRow + 5)}`,
          `${quoteSheetTab('Common Expense Log')}!A1:AV${Math.max(115, built.expLastDataRow + 5)}`,
          `${quoteSheetTab('Expense & Summary')}!A1:H60`,
          `${quoteSheetTab('Settlement & Live Report')}!A1:J${Math.max(65, built.transferLastRow + 5)}`,
        ],
      }),
    },
  );

  // Write all 6 tabs atomically
  await googleFetchJson(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: built.data,
      }),
    },
  );

  // Always refresh the Trip Dashboard layout (its row counts adapt dynamically as members/transfers/categories grow)
  const styleRequests: Array<Record<string, unknown>> = [];
  if (options.updateTitle && trip.tripName.trim()) {
    styleRequests.push({
      updateSpreadsheetProperties: {
        properties: { title: `${trip.tripName.trim()} — TripLedger` },
        fields: 'title',
      },
    });
  }
  const dashSheetId = sheetIdByTitle[DASHBOARD_TAB_NAME];
  if (typeof dashSheetId === 'number') {
    styleRequests.push(
      ...buildDashboardFormattingRequests(
        dashSheetId,
        built.dashboardLayout,
        built.safeCurrency,
        dashboardConditionalFormatCount,
      ),
    );
  }
  if (options.applyFormatting) {
    styleRequests.push(
      ...buildFormattingRequests(
        sheetIdByTitle,
        built.safeCurrency,
        built.poolTotalRow,
        built.expLastDataRow,
        built.transferLastRow,
      ),
    );
  }
  if (styleRequests.length > 0) {
    await googleFetchJson(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({ requests: styleRequests }),
      },
    );
  }

  // Best-effort read-only protection on ALL TripLedger tabs (owner/account holder retains full live-sync edit access)
  if (unprotectedTabs.length > 0) {
    try {
      await googleFetchJson(
        `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
        accessToken,
        {
          method: 'POST',
          body: JSON.stringify({
            requests: unprotectedTabs.map(({ title: tabTitle, sheetId: tabId }) => ({
              addProtectedRange: {
                protectedRange: {
                  range: { sheetId: tabId },
                  description: `${SHEET_PROTECTION_DESC_PREFIX} — ${tabTitle}`,
                  warningOnly: false,
                },
              },
            })),
          }),
        },
      );
    } catch {
      // Non-fatal if caller is not the spreadsheet owner or sheet protection cannot be added
    }
  }

  return {
    spreadsheetTitle: options.updateTitle
      ? `${trip.tripName.trim() || 'Trip'} — TripLedger`
      : title,
    syncedAt: new Date().toISOString(),
  };
}

export async function createFormattedGoogleSheetForTrip(
  trip: TripState,
  accessToken: string,
  ownerEmail?: string,
): Promise<GoogleSheetLink> {
  const sheetTitle = `${trip.tripName.trim() || 'Trip'} — TripLedger`;
  const created = await googleFetchJson<SheetMetadataResponse>(
    SHEETS_API_BASE,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        properties: { title: sheetTitle },
        sheets: [
          {
            properties: {
              title: DASHBOARD_TAB_NAME,
              sheetId: 0,
              index: 0,
              gridProperties: {
                rowCount: 65,
                columnCount: 10,
                hideGridlines: true,
              },
            },
          },
          {
            properties: {
              title: 'Settings',
              sheetId: 1,
              index: 1,
              gridProperties: { rowCount: 35, columnCount: 10 },
            },
          },
          {
            properties: {
              title: 'Pool Contributions',
              sheetId: 2,
              index: 2,
              gridProperties: { rowCount: 80, columnCount: 8 },
            },
          },
          {
            properties: {
              title: 'Common Expense Log',
              sheetId: 3,
              index: 3,
              gridProperties: { rowCount: 120, columnCount: 50 },
            },
          },
          {
            properties: {
              title: 'Expense & Summary',
              sheetId: 4,
              index: 4,
              gridProperties: { rowCount: 65, columnCount: 10 },
            },
          },
          {
            properties: {
              title: 'Settlement & Live Report',
              sheetId: 5,
              index: 5,
              gridProperties: { rowCount: 70, columnCount: 12 },
            },
          },
        ],
      }),
    },
  );

  const spreadsheetId = created.spreadsheetId;
  if (!spreadsheetId || !isValidSpreadsheetId(spreadsheetId)) {
    throw new Error('Google Sheets did not return a valid spreadsheet ID.');
  }

  // Best-effort Drive metadata tagging so Drive recovery lists TripLedger sheets accurately
  try {
    await googleFetchJson(
      `${DRIVE_API_BASE}/${encodeURIComponent(spreadsheetId)}`,
      accessToken,
      {
        method: 'PATCH',
        body: JSON.stringify({
          appProperties: {
            app: 'TripLedger',
            tripId: trip.id.slice(0, 60),
          },
        }),
      },
    );
  } catch {
    // Non-fatal if metadata patch isn't needed
  }

  const syncResult = await syncTripToGoogleSheet(trip, spreadsheetId, accessToken, {
    applyFormatting: true,
  });

  return {
    spreadsheetId,
    spreadsheetUrl: buildCanonicalSheetUrl(spreadsheetId),
    spreadsheetTitle: syncResult.spreadsheetTitle || sheetTitle,
    ownerEmail,
    lastSyncedAt: syncResult.syncedAt,
  };
}

function getMatrixStr(rows: unknown[][], r1: number, c0: number): string {
  const val = rows[r1 - 1]?.[c0];
  if (val === undefined || val === null) return '';
  return String(val).trim();
}

function getMatrixNum(rows: unknown[][], r1: number, c0: number): number | null {
  const val = rows[r1 - 1]?.[c0];
  if (val === undefined || val === null || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const cleaned = String(val).replace(/[^0-9.-]/g, '');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function parseSheetSerialOrIsoDate(val: unknown): string {
  if (val === undefined || val === null || val === '') return todayISO();
  if (typeof val === 'number' && val > 20000 && val < 90000) {
    // Google Sheets / Excel epoch: 1899-12-30 UTC
    const ms = Math.round((val - 25569) * 86400 * 1000);
    const dt = new Date(ms);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toISOString().slice(0, 10);
    }
  }
  const str = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.slice(0, 10);
  }
  const dt = new Date(str);
  if (!Number.isNaN(dt.getTime())) {
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return todayISO();
}

export async function readTripFromGoogleSheet(
  rawIdOrUrl: string,
  accessToken: string,
  ownerEmail?: string,
  existingTripId?: string,
): Promise<TripState> {
  const spreadsheetId = extractSpreadsheetId(rawIdOrUrl);
  if (!spreadsheetId) {
    throw new Error('Enter a valid Google Sheet link or Spreadsheet ID.');
  }

  const meta = await googleFetchJson<SheetMetadataResponse>(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,properties.title,sheets.properties.title`,
    accessToken,
    { method: 'GET' },
  );

  const availableTabs = new Set(
    (meta.sheets ?? [])
      .map((s) => s.properties?.title)
      .filter((t): t is string => Boolean(t)),
  );
  if (!availableTabs.has('Settings')) {
    throw new Error(
      'This Google Sheet does not contain a "Settings" tab in the 5-tab TripLedger format.',
    );
  }

  const rangesToFetch: string[] = [`${quoteSheetTab('Settings')}!A1:H26`];
  if (availableTabs.has('Pool Contributions')) {
    rangesToFetch.push(`${quoteSheetTab('Pool Contributions')}!A1:F150`);
  }
  if (availableTabs.has('Common Expense Log')) {
    rangesToFetch.push(`${quoteSheetTab('Common Expense Log')}!A1:AV250`);
  }
  if (availableTabs.has('Settlement & Live Report')) {
    rangesToFetch.push(`${quoteSheetTab('Settlement & Live Report')}!A1:J100`);
  }

  const query = rangesToFetch
    .map((r) => `ranges=${encodeURIComponent(r)}`)
    .join('&');
  const batch = await googleFetchJson<{
    valueRanges?: Array<{ range?: string; values?: unknown[][] }>;
  }>(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchGet?${query}&valueRenderOption=UNFORMATTED_VALUE`,
    accessToken,
    { method: 'GET' },
  );

  const valuesByTab: Record<string, unknown[][]> = {};
  for (const vr of batch.valueRanges ?? []) {
    const rawRange = vr.range ?? '';
    const tabPart = rawRange.split('!')[0]?.replace(/^'|'$/g, '').replace(/''/g, "'") ?? '';
    if (tabPart) {
      valuesByTab[tabPart] = vr.values ?? [];
    }
  }

  const ws1 = valuesByTab['Settings'] ?? [];
  const ws2 = valuesByTab['Pool Contributions'] ?? [];
  const ws3 = valuesByTab['Common Expense Log'] ?? [];
  const ws5 = valuesByTab['Settlement & Live Report'] ?? [];

  const rawTitle = getMatrixStr(ws1, 1, 0);
  let tripName = rawTitle.split('—')[0]?.split('- MASTER')[0]?.trim() || '';
  if (!tripName) {
    tripName =
      (meta.properties?.title || '')
        .replace(/\s*[—-]\s*TripLedger$/i, '')
        .trim() || 'Linked Google Sheet Trip';
  } else if (tripName === tripName.toUpperCase() && /[A-Z]/.test(tripName)) {
    tripName = tripName
      .toLowerCase()
      .replace(/\b\w/g, (ch) => ch.toUpperCase());
  }

  let currency = getMatrixStr(ws1, 2, 1);
  if (!currency || currency.length > 5) {
    currency = '₹';
  }

  const members: MemberSlot[] = [];
  const memberByNameLower: Record<string, MemberSlot> = {};
  for (let i = 0; i < MAX_SLOTS; i++) {
    const r = 5 + i;
    const name = getMatrixStr(ws1, r, 1);
    if (name && !name.toLowerCase().includes('active leads')) {
      const head = getMatrixNum(ws1, r, 2);
      const slot: MemberSlot = {
        id: createId('mem'),
        name,
        defaultHeadcount: head !== null && head > 0 ? Math.round(head) : 1,
      };
      members.push(slot);
      memberByNameLower[name.toLowerCase()] = slot;
    }
  }

  const categories: string[] = [];
  for (let i = 0; i < MAX_SLOTS; i++) {
    const cat = getMatrixStr(ws1, 5 + i, 5);
    if (cat && !categories.includes(cat)) {
      categories.push(cat);
    }
  }

  const ensureMember = (name: string): MemberSlot | null => {
    const clean = name.trim();
    if (!clean || clean.toLowerCase() === 'common pool') return null;
    const existing = memberByNameLower[clean.toLowerCase()];
    if (existing) return existing;
    if (members.length < MAX_SLOTS) {
      const added: MemberSlot = {
        id: createId('mem'),
        name: clean,
        defaultHeadcount: 1,
      };
      members.push(added);
      memberByNameLower[clean.toLowerCase()] = added;
      return added;
    }
    return null;
  };

  const poolDeposits: PoolDeposit[] = [];
  for (let r = 5; r <= ws2.length; r++) {
    const sr = getMatrixStr(ws2, r, 0).toUpperCase();
    if (sr === 'TOTAL') break;
    const memberName = getMatrixStr(ws2, r, 2);
    const amount = getMatrixNum(ws2, r, 3);
    if (memberName && amount !== null && amount > 0) {
      const member = ensureMember(memberName);
      if (member) {
        poolDeposits.push({
          id: createId('dep'),
          date: parseSheetSerialOrIsoDate(ws2[r - 1]?.[1]),
          memberId: member.id,
          amount: round2(amount),
          paymentMode: getMatrixStr(ws2, r, 4) || 'UPI / GPay / PhonePe',
          notes: getMatrixStr(ws2, r, 5),
        });
      }
    }
  }

  const expenses: TripExpense[] = [];
  if (ws3.length > 0) {
    const colMemberMap: Array<MemberSlot | null> = [];
    for (let i = 0; i < MAX_SLOTS; i++) {
      const headerName = getMatrixStr(ws3, 4, 8 + i);
      colMemberMap[i] = headerName ? ensureMember(headerName) : members[i] ?? null;
    }

    for (let r = 5; r <= ws3.length; r++) {
      const sr = getMatrixStr(ws3, r, 0).toUpperCase();
      if (sr === 'TOTAL') break;

      const description = getMatrixStr(ws3, r, 3);
      const amount = getMatrixNum(ws3, r, 4);
      if (!description && (amount === null || amount === 0)) continue;

      const category =
        getMatrixStr(ws3, r, 2) || categories[0] || 'Miscellaneous';
      if (
        category &&
        !categories.includes(category) &&
        categories.length < MAX_SLOTS
      ) {
        categories.push(category);
      }

      const paidByRaw = getMatrixStr(ws3, r, 5);
      let paidBy = 'Common Pool';
      if (paidByRaw && paidByRaw.toLowerCase() !== 'common pool') {
        const payer = ensureMember(paidByRaw);
        if (payer) paidBy = payer.id;
      }

      let hasExplicitPartial = false;
      const partialHeads: Record<string, number | null> = {};
      for (let i = 0; i < MAX_SLOTS; i++) {
        const mem = colMemberMap[i] ?? members[i];
        if (!mem) continue;
        const val = getMatrixNum(ws3, r, 8 + i);
        if (val !== null) {
          hasExplicitPartial = true;
          partialHeads[mem.id] = Math.max(0, Math.round(val));
        }
      }

      if (hasExplicitPartial) {
        for (const mem of members) {
          if (partialHeads[mem.id] === undefined) {
            partialHeads[mem.id] = mem.defaultHeadcount;
          }
        }
      }

      expenses.push({
        id: createId('exp'),
        date: parseSheetSerialOrIsoDate(ws3[r - 1]?.[1]),
        category,
        description: description || category,
        amount: round2(amount ?? 0),
        paidBy,
        notes: getMatrixStr(ws3, r, 6),
        isPartialSplit: hasExplicitPartial,
        partialHeads,
      });
    }
  }

  if (categories.length === 0 && expenses.length === 0) {
    categories.push(...DEFAULT_CATEGORIES);
  }

  const settledTransfers: SettledTransfer[] = [];
  for (let r = 35; r <= ws5.length; r++) {
    const status = getMatrixStr(ws5, r, 5).toLowerCase();
    if (!status.includes('paid') && !status.includes('settled')) continue;
    const fromName = getMatrixStr(ws5, r, 1);
    const toName = getMatrixStr(ws5, r, 2);
    const amount = getMatrixNum(ws5, r, 4);
    if (!fromName || !toName || amount === null || amount <= 0) continue;

    const fromId =
      fromName.toLowerCase() === 'common pool'
        ? 'Common Pool'
        : ensureMember(fromName)?.id ?? fromName;
    const toId =
      toName.toLowerCase() === 'common pool'
        ? 'Common Pool'
        : ensureMember(toName)?.id ?? toName;

    settledTransfers.push({
      id: createId('set'),
      fromId,
      toId,
      amount: round2(amount),
      paymentMode: getMatrixStr(ws5, r, 6) || 'UPI / GPay / PhonePe',
      datePaid: parseSheetSerialOrIsoDate(ws5[r - 1]?.[7]),
      remarks: getMatrixStr(ws5, r, 8),
    });
  }

  if (members.length === 0) {
    throw new Error('No active members were found in Settings (rows 5–24).');
  }

  const nowIso = new Date().toISOString();
  return {
    id: existingTripId || createId('trip'),
    tripName,
    currency,
    members,
    categories,
    poolDeposits,
    expenses,
    settledTransfers,
    updatedAt: nowIso,
    googleSheet: {
      spreadsheetId,
      spreadsheetUrl: buildCanonicalSheetUrl(spreadsheetId),
      spreadsheetTitle: meta.properties?.title || `${tripName} — TripLedger`,
      ownerEmail,
      lastSyncedAt: nowIso,
    },
  };
}
