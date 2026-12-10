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
  'Settings',
  'Pool Contributions',
  'Common Expense Log',
  'Expense & Summary',
  'Settlement & Live Report',
] as const;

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

async function googleFetchJson<T>(
  url: string,
  accessToken: string,
  init: RequestInit = {},
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });

  if (res.status === 401) {
    clearAccessToken();
    throw new GoogleAuthExpiredError();
  }

  if (!res.ok) {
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
      gridProperties?: { rowCount?: number; columnCount?: number };
    };
  }>;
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

  return {
    safeCurrency,
    poolTotalRow,
    expLastDataRow,
    transferLastRow,
    data: [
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

async function ensureFiveTabsAndSize(
  spreadsheetId: string,
  accessToken: string,
  minPoolRows: number,
  minExpenseRows: number,
  minTransferRows: number,
): Promise<{
  title: string;
  sheetIdByTitle: Record<string, number>;
}> {
  const meta = await googleFetchJson<SheetMetadataResponse>(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,properties.title,sheets.properties`,
    accessToken,
    { method: 'GET' },
  );

  const existingByTitle: Record<
    string,
    { sheetId: number; rowCount: number; columnCount: number }
  > = {};
  for (const s of meta.sheets ?? []) {
    const t = s.properties?.title;
    const id = s.properties?.sheetId;
    if (t && typeof id === 'number') {
      existingByTitle[t] = {
        sheetId: id,
        rowCount: s.properties?.gridProperties?.rowCount ?? 1000,
        columnCount: s.properties?.gridProperties?.columnCount ?? 26,
      };
    }
  }

  const requiredSpecs: Array<{
    title: string;
    rows: number;
    cols: number;
  }> = [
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
            gridProperties: {
              rowCount: spec.rows,
              columnCount: spec.cols,
            },
          },
        },
      });
    } else if (
      existing.rowCount < spec.rows ||
      existing.columnCount < spec.cols
    ) {
      requests.push({
        updateSheetProperties: {
          properties: {
            sheetId: existing.sheetId,
            gridProperties: {
              rowCount: Math.max(existing.rowCount, spec.rows),
              columnCount: Math.max(existing.columnCount, spec.cols),
            },
          },
          fields: 'gridProperties(rowCount,columnCount)',
        },
      });
    }
  }

  if (requests.length > 0) {
    await googleFetchJson(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({ requests }),
      },
    );
    const refreshed = await googleFetchJson<SheetMetadataResponse>(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}?fields=properties.title,sheets.properties`,
      accessToken,
      { method: 'GET' },
    );
    const map: Record<string, number> = {};
    for (const s of refreshed.sheets ?? []) {
      if (s.properties?.title && typeof s.properties.sheetId === 'number') {
        map[s.properties.title] = s.properties.sheetId;
      }
    }
    return {
      title: refreshed.properties?.title || 'TripLedger Sheet',
      sheetIdByTitle: map,
    };
  }

  const map: Record<string, number> = {};
  for (const [k, v] of Object.entries(existingByTitle)) {
    map[k] = v.sheetId;
  }
  return {
    title: meta.properties?.title || 'TripLedger Sheet',
    sheetIdByTitle: map,
  };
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
  const { title, sheetIdByTitle } = await ensureFiveTabsAndSize(
    spreadsheetId,
    accessToken,
    built.poolTotalRow,
    built.expLastDataRow,
    built.transferLastRow,
  );

  // Clear existing 5-tab ranges cleanly so deletions/edits leave zero stale rows
  await googleFetchJson(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        ranges: [
          `${quoteSheetTab('Settings')}!A1:H30`,
          `${quoteSheetTab('Pool Contributions')}!A1:F${Math.max(80, built.poolTotalRow + 5)}`,
          `${quoteSheetTab('Common Expense Log')}!A1:AV${Math.max(115, built.expLastDataRow + 5)}`,
          `${quoteSheetTab('Expense & Summary')}!A1:H60`,
          `${quoteSheetTab('Settlement & Live Report')}!A1:J${Math.max(65, built.transferLastRow + 5)}`,
        ],
      }),
    },
  );

  // Write all 5 tabs atomically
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

  // Apply formatting & optional spreadsheet title update
  const styleRequests: Array<Record<string, unknown>> = [];
  if (options.updateTitle && trip.tripName.trim()) {
    styleRequests.push({
      updateSpreadsheetProperties: {
        properties: { title: `${trip.tripName.trim()} — TripLedger` },
        fields: 'title',
      },
    });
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
              title: 'Settings',
              sheetId: 0,
              gridProperties: { rowCount: 35, columnCount: 10 },
            },
          },
          {
            properties: {
              title: 'Pool Contributions',
              sheetId: 1,
              gridProperties: { rowCount: 80, columnCount: 8 },
            },
          },
          {
            properties: {
              title: 'Common Expense Log',
              sheetId: 2,
              gridProperties: { rowCount: 120, columnCount: 50 },
            },
          },
          {
            properties: {
              title: 'Expense & Summary',
              sheetId: 3,
              gridProperties: { rowCount: 65, columnCount: 10 },
            },
          },
          {
            properties: {
              title: 'Settlement & Live Report',
              sheetId: 4,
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
