import * as XLSX from 'xlsx';
import {
  DEFAULT_CATEGORIES,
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
import { createId } from './storage';
import { exportBinaryFile } from './nativeBridge';

function colLetter(zeroBasedIndex: number): string {
  return XLSX.utils.encode_col(zeroBasedIndex);
}

function setCell(
  ws: XLSX.WorkSheet,
  r1: number, // 1-indexed row
  c0: number, // 0-indexed col
  cell: XLSX.CellObject,
) {
  const addr = XLSX.utils.encode_cell({ r: r1 - 1, c: c0 });
  ws[addr] = cell;
}

function finalizeSheet(
  ws: XLSX.WorkSheet,
  maxRow1: number,
  maxCol0: number,
  colWidths: number[],
) {
  ws['!ref'] = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: maxRow1 - 1, c: maxCol0 },
  });
  ws['!cols'] = colWidths.map((wch) => ({ wch }));
}

function strCell(v: string): XLSX.CellObject {
  return { t: 's', v };
}

function numCell(v: number, fmt?: string): XLSX.CellObject {
  const cell: XLSX.CellObject = { t: 'n', v };
  if (fmt) cell.z = fmt;
  return cell;
}

function formulaNumCell(f: string, v: number, fmt?: string): XLSX.CellObject {
  const cleanF = f.startsWith('=') ? f.slice(1) : f;
  const cell: XLSX.CellObject = { t: 'n', f: cleanF, v };
  if (fmt) cell.z = fmt;
  return cell;
}

function formulaStrCell(f: string, v: string): XLSX.CellObject {
  const cleanF = f.startsWith('=') ? f.slice(1) : f;
  return { t: 's', f: cleanF, v };
}

export function buildTripWorkbook(trip: TripState): XLSX.WorkBook {
  const analytics = computeTripAnalytics(trip);
  const currencyFmt = `"${trip.currency}"#,##0.00`;
  const pctFmt = '0.0%';
  const tripUpper = trip.tripName.trim().toUpperCase() || 'TRIP';

  const wb = XLSX.utils.book_new();

  // =========================================================================
  // TAB 1: Settings
  // =========================================================================
  const ws1: XLSX.WorkSheet = {};
  setCell(
    ws1,
    1,
    0,
    strCell(
      `${tripUpper} — MASTER LISTS: MEMBERS, FAMILY HEADCOUNT & EXPENSE CATEGORIES`,
    ),
  );
  setCell(ws1, 2, 0, strCell('Currency'));
  setCell(ws1, 2, 1, strCell(trip.currency));

  // Members Table Header (Row 4)
  setCell(ws1, 4, 0, strCell('Sr.'));
  setCell(ws1, 4, 1, strCell('Member Name (Up to 20 Slots)'));
  setCell(ws1, 4, 2, strCell('Default Family Headcount'));

  // Categories Table Header (Row 4)
  setCell(ws1, 4, 4, strCell('Sr.'));
  setCell(ws1, 4, 5, strCell('Expense Category (Up to 20 Slots)'));

  // Auto-Synced Paid By Header (Row 4)
  setCell(ws1, 4, 7, strCell('Paid By Options (Auto-Synced)'));
  setCell(ws1, 5, 7, strCell('Common Pool'));

  for (let i = 0; i < MAX_SLOTS; i++) {
    const r = 5 + i;
    const member = trip.members[i];
    setCell(ws1, r, 0, numCell(i + 1));
    setCell(ws1, r, 1, strCell(member ? member.name : ''));
    if (member) {
      setCell(ws1, r, 2, numCell(member.defaultHeadcount));
    } else {
      setCell(ws1, r, 2, strCell(''));
    }

    const cat = trip.categories[i];
    setCell(ws1, r, 4, numCell(i + 1));
    setCell(ws1, r, 5, strCell(cat ?? ''));

    // H6:H25
    setCell(
      ws1,
      6 + i,
      7,
      formulaStrCell(`IF(B${r}="","",B${r})`, member ? member.name : ''),
    );
  }

  // Row 25 Summary
  setCell(ws1, 25, 0, strCell('TOTAL'));
  setCell(
    ws1,
    25,
    1,
    formulaStrCell(
      'COUNTA(B5:B24)&" Active Leads"',
      `${analytics.activeLeadsCount} Active Leads`,
    ),
  );
  setCell(
    ws1,
    25,
    2,
    formulaNumCell('SUM(C5:C24)', analytics.defaultTotalTravellers),
  );

  finalizeSheet(ws1, 25, 7, [8, 28, 24, 4, 8, 28, 4, 28]);
  XLSX.utils.book_append_sheet(wb, ws1, 'Settings');

  // =========================================================================
  // TAB 2: Pool Contributions
  // =========================================================================
  const ws2: XLSX.WorkSheet = {};
  setCell(ws2, 1, 0, strCell(`${tripUpper} — COMMON POOL CONTRIBUTIONS`));
  setCell(ws2, 4, 0, strCell('Sr.'));
  setCell(ws2, 4, 1, strCell('Date (YYYY-MM-DD)'));
  setCell(ws2, 4, 2, strCell('Member Name'));
  setCell(ws2, 4, 3, strCell('Amount Contributed'));
  setCell(ws2, 4, 4, strCell('Payment Mode'));
  setCell(ws2, 4, 5, strCell('Notes / Remarks'));

  const memberById: Record<string, MemberSlot> = {};
  for (const m of trip.members) {
    memberById[m.id] = m;
  }

  const maxPool = Math.max(MAX_POOL_ROWS, Math.min(61, trip.poolDeposits.length));
  for (let i = 0; i < maxPool; i++) {
    const r = 5 + i;
    const dep = trip.poolDeposits[i];
    setCell(ws2, r, 0, numCell(i + 1));
    if (dep) {
      setCell(ws2, r, 1, strCell(dep.date));
      setCell(ws2, r, 2, strCell(memberById[dep.memberId]?.name ?? ''));
      setCell(ws2, r, 3, numCell(round2(dep.amount), currencyFmt));
      setCell(ws2, r, 4, strCell(dep.paymentMode));
      setCell(ws2, r, 5, strCell(dep.notes));
    }
  }
  setCell(ws2, 66, 0, strCell('TOTAL'));
  setCell(
    ws2,
    66,
    3,
    formulaNumCell('SUM(D5:D65)', round2(analytics.totalPoolCollected), currencyFmt),
  );

  finalizeSheet(ws2, 66, 5, [8, 18, 24, 20, 22, 32]);
  XLSX.utils.book_append_sheet(wb, ws2, 'Pool Contributions');

  // =========================================================================
  // TAB 3: Common Expense Log
  // =========================================================================
  const ws3: XLSX.WorkSheet = {};
  setCell(
    ws3,
    1,
    0,
    strCell(`${tripUpper} — COMMON EXPENSE LOG & SPLIT MATRIX`),
  );

  setCell(ws3, 4, 0, strCell('Sr.'));
  setCell(ws3, 4, 1, strCell('Date (YYYY-MM-DD)'));
  setCell(ws3, 4, 2, strCell('Category'));
  setCell(ws3, 4, 3, strCell('Expense Description'));
  setCell(ws3, 4, 4, strCell('Amount'));
  setCell(ws3, 4, 5, strCell('Paid By'));
  setCell(ws3, 4, 6, strCell('Notes / Bill Ref'));
  setCell(ws3, 4, 7, strCell('Total Heads (This Bill)'));

  for (let i = 0; i < MAX_SLOTS; i++) {
    const member = trip.members[i];
    setCell(
      ws3,
      4,
      8 + i,
      formulaStrCell(
        `IF(Settings!B${5 + i}="","",Settings!B${5 + i})`,
        member ? member.name : '',
      ),
    );
    setCell(ws3, 4, 28 + i, strCell(`Share_${i + 1}`));
  }

  for (let idx = 0; idx < MAX_EXPENSE_ROWS; idx++) {
    const r = 5 + idx;
    const ec = analytics.expensesComputed[idx];
    setCell(ws3, r, 0, numCell(idx + 1));

    // Build formula for H{r}: sum of participating heads across 20 member slots
    const headTerms: string[] = [];
    for (let i = 0; i < MAX_SLOTS; i++) {
      const partCol = colLetter(8 + i);
      const sRow = 5 + i;
      headTerms.push(
        `IF(Settings!$B$${sRow}="",0,IF(${partCol}${r}="",Settings!$C$${sRow},${partCol}${r}))`,
      );
    }
    const hFormula = `IF(E${r}="",0,${headTerms.join('+')})`;

    if (ec) {
      const exp = ec.expense;
      const paidByName =
        exp.paidBy === 'Common Pool'
          ? 'Common Pool'
          : memberById[exp.paidBy]?.name ?? 'Common Pool';

      setCell(ws3, r, 1, strCell(exp.date));
      setCell(ws3, r, 2, strCell(exp.category));
      setCell(ws3, r, 3, strCell(exp.description));
      setCell(ws3, r, 4, numCell(round2(exp.amount), currencyFmt));
      setCell(ws3, r, 5, strCell(paidByName));
      setCell(ws3, r, 6, strCell(exp.notes));
      setCell(ws3, r, 7, formulaNumCell(hFormula, ec.totalHeads));

      for (let i = 0; i < MAX_SLOTS; i++) {
        const member = trip.members[i];
        const partCol = colLetter(8 + i);
        const sRow = 5 + i;

        if (member && exp.isPartialSplit) {
          const heads = ec.participatingHeadsByMember[member.id] ?? 0;
          setCell(ws3, r, 8 + i, numCell(heads));
        }

        const shareVal = member ? round2(ec.sharesByMember[member.id] ?? 0) : 0;
        const shareFormula = `IF(OR(E${r}="",Settings!$B$${sRow}="",H${r}=0),0,E${r}*(IF(${partCol}${r}="",Settings!$C$${sRow},${partCol}${r})/H${r}))`;
        setCell(
          ws3,
          r,
          28 + i,
          formulaNumCell(shareFormula, shareVal, currencyFmt),
        );
      }
    } else {
      setCell(ws3, r, 7, formulaNumCell(hFormula, 0));
      for (let i = 0; i < MAX_SLOTS; i++) {
        const partCol = colLetter(8 + i);
        const sRow = 5 + i;
        const shareFormula = `IF(OR(E${r}="",Settings!$B$${sRow}="",H${r}=0),0,E${r}*(IF(${partCol}${r}="",Settings!$C$${sRow},${partCol}${r})/H${r}))`;
        setCell(ws3, r, 28 + i, formulaNumCell(shareFormula, 0, currencyFmt));
      }
    }
  }

  const ws3Widths = [
    7, 14, 22, 28, 15, 20, 22, 22,
    ...Array(20).fill(14),
    ...Array(20).fill(14),
  ];
  finalizeSheet(ws3, 105, 47, ws3Widths);
  XLSX.utils.book_append_sheet(wb, ws3, 'Common Expense Log');

  // =========================================================================
  // TAB 4: Expense & Summary
  // =========================================================================
  const ws4: XLSX.WorkSheet = {};
  setCell(ws4, 1, 0, strCell(`${tripUpper} — EXPENSE & SUMMARY`));

  // Top KPIs
  setCell(ws4, 4, 1, strCell('Active Member Leads'));
  setCell(
    ws4,
    4,
    2,
    formulaNumCell('COUNTA(Settings!B5:B24)', analytics.activeLeadsCount),
  );
  setCell(ws4, 5, 1, strCell('Default Total Travellers'));
  setCell(
    ws4,
    5,
    2,
    formulaNumCell('Settings!C25', analytics.defaultTotalTravellers),
  );
  setCell(ws4, 6, 1, strCell('Total Trip Expense'));
  setCell(
    ws4,
    6,
    2,
    formulaNumCell(
      "SUM('Common Expense Log'!E5:E104)",
      round2(analytics.totalTripExpense),
      currencyFmt,
    ),
  );
  setCell(ws4, 7, 1, strCell('Avg Per-Person Cost'));
  setCell(
    ws4,
    7,
    2,
    formulaNumCell(
      'IF(C5=0,0,C6/C5)',
      round2(analytics.avgPerPersonCost),
      currencyFmt,
    ),
  );

  setCell(ws4, 4, 5, strCell('Total Common Pool Collected'));
  setCell(
    ws4,
    4,
    6,
    formulaNumCell(
      "SUM('Pool Contributions'!D5:D65)",
      round2(analytics.totalPoolCollected),
      currencyFmt,
    ),
  );
  setCell(ws4, 5, 5, strCell('Paid Directly from Common Pool'));
  setCell(
    ws4,
    5,
    6,
    formulaNumCell(
      'SUMIF(\'Common Expense Log\'!F5:F104,"Common Pool",\'Common Expense Log\'!E5:E104)',
      round2(analytics.paidFromPool),
      currencyFmt,
    ),
  );
  setCell(ws4, 6, 5, strCell('Remaining Cash in Common Pool'));
  setCell(
    ws4,
    6,
    6,
    formulaNumCell('G4-G5', round2(analytics.remainingPoolCash), currencyFmt),
  );
  setCell(ws4, 7, 5, strCell('Direct Out-of-Pocket by Members'));
  setCell(
    ws4,
    7,
    6,
    formulaNumCell('C6-G5', round2(analytics.directOutOfPocket), currencyFmt),
  );

  // Section 1 — Member-Wise Summary
  setCell(ws4, 9, 0, strCell('Section 1 — Member-Wise Summary'));
  setCell(ws4, 10, 0, strCell('Sr.'));
  setCell(ws4, 10, 1, strCell('Member Name'));
  setCell(ws4, 10, 2, strCell('Default Family Count'));
  setCell(ws4, 10, 3, strCell('Pool Contribution'));
  setCell(ws4, 10, 4, strCell('Direct Expense Paid'));
  setCell(ws4, 10, 5, strCell('Total Paid'));
  setCell(ws4, 10, 6, strCell('Actual Family Share'));
  setCell(ws4, 10, 7, strCell('Net Balance (+Credit / -Due)'));

  for (let i = 0; i < MAX_SLOTS; i++) {
    const r = 11 + i;
    const sRow = 5 + i;
    const shareCol = colLetter(28 + i); // AC..AV
    const ms = analytics.memberSummaries[i];

    setCell(ws4, r, 0, numCell(i + 1));
    setCell(
      ws4,
      r,
      1,
      formulaStrCell(
        `IF(Settings!B${sRow}="","",Settings!B${sRow})`,
        ms ? ms.member.name : '',
      ),
    );
    if (ms) {
      setCell(
        ws4,
        r,
        2,
        formulaNumCell(
          `IF(B${r}="","",Settings!C${sRow})`,
          ms.member.defaultHeadcount,
        ),
      );
    } else {
      setCell(
        ws4,
        r,
        2,
        formulaStrCell(`IF(B${r}="","",Settings!C${sRow})`, ''),
      );
    }
    setCell(
      ws4,
      r,
      3,
      formulaNumCell(
        `IF(B${r}="",0,SUMIF('Pool Contributions'!$C$5:$C$65,B${r},'Pool Contributions'!$D$5:$D$65))`,
        ms ? round2(ms.poolContribution) : 0,
        currencyFmt,
      ),
    );
    setCell(
      ws4,
      r,
      4,
      formulaNumCell(
        `IF(B${r}="",0,SUMIF('Common Expense Log'!$F$5:$F$104,B${r},'Common Expense Log'!$E$5:$E$104))`,
        ms ? round2(ms.directExpensePaid) : 0,
        currencyFmt,
      ),
    );
    setCell(
      ws4,
      r,
      5,
      formulaNumCell(
        `D${r}+E${r}`,
        ms ? round2(ms.totalPaid) : 0,
        currencyFmt,
      ),
    );
    setCell(
      ws4,
      r,
      6,
      formulaNumCell(
        `IF(B${r}="",0,SUM('Common Expense Log'!${shareCol}5:${shareCol}104))`,
        ms ? round2(ms.actualFamilyShare) : 0,
        currencyFmt,
      ),
    );
    setCell(
      ws4,
      r,
      7,
      formulaNumCell(
        `F${r}-G${r}`,
        ms ? round2(ms.initialNetBalance) : 0,
        currencyFmt,
      ),
    );
  }

  // Row 31 TOTAL
  const sumPool = analytics.memberSummaries.reduce((s, m) => s + m.poolContribution, 0);
  const sumDirect = analytics.memberSummaries.reduce((s, m) => s + m.directExpensePaid, 0);
  const sumTotalPaid = analytics.memberSummaries.reduce((s, m) => s + m.totalPaid, 0);
  const sumShare = analytics.memberSummaries.reduce((s, m) => s + m.actualFamilyShare, 0);
  const sumNet = analytics.memberSummaries.reduce((s, m) => s + m.initialNetBalance, 0);

  setCell(ws4, 31, 0, strCell('TOTAL'));
  setCell(ws4, 31, 1, strCell(''));
  setCell(ws4, 31, 2, formulaNumCell('SUM(C11:C30)', analytics.defaultTotalTravellers));
  setCell(ws4, 31, 3, formulaNumCell('SUM(D11:D30)', round2(sumPool), currencyFmt));
  setCell(ws4, 31, 4, formulaNumCell('SUM(E11:E30)', round2(sumDirect), currencyFmt));
  setCell(ws4, 31, 5, formulaNumCell('SUM(F11:F30)', round2(sumTotalPaid), currencyFmt));
  setCell(ws4, 31, 6, formulaNumCell('SUM(G11:G30)', round2(sumShare), currencyFmt));
  setCell(ws4, 31, 7, formulaNumCell('SUM(H11:H30)', round2(sumNet), currencyFmt));

  // Section 2 — Category-Wise Breakdown
  setCell(ws4, 33, 0, strCell('Section 2 — Category-Wise Breakdown'));
  setCell(ws4, 34, 0, strCell('Sr.'));
  setCell(ws4, 34, 1, strCell('Expense Category'));
  setCell(ws4, 34, 2, strCell('Total Spent'));
  setCell(ws4, 34, 3, strCell('Avg Per-Person'));
  setCell(ws4, 34, 4, strCell('% of Total Expense'));

  for (let i = 0; i < MAX_SLOTS; i++) {
    const r = 35 + i;
    const sRow = 5 + i;
    const cs = analytics.categorySummaries[i];

    setCell(ws4, r, 0, numCell(i + 1));
    setCell(
      ws4,
      r,
      1,
      formulaStrCell(
        `IF(Settings!F${sRow}="","",Settings!F${sRow})`,
        cs ? cs.category : '',
      ),
    );
    setCell(
      ws4,
      r,
      2,
      formulaNumCell(
        `IF(B${r}="",0,SUMIF('Common Expense Log'!$C$5:$C$104,B${r},'Common Expense Log'!$E$5:$E$104))`,
        cs ? round2(cs.totalSpent) : 0,
        currencyFmt,
      ),
    );
    setCell(
      ws4,
      r,
      3,
      formulaNumCell(
        `IF(OR(B${r}="",$C$5=0),0,C${r}/$C$5)`,
        cs ? round2(cs.avgPerPerson) : 0,
        currencyFmt,
      ),
    );
    setCell(
      ws4,
      r,
      4,
      formulaNumCell(
        `IF(OR(B${r}="",$C$6=0),0,C${r}/$C$6)`,
        cs ? cs.percentOfTotal : 0,
        pctFmt,
      ),
    );
  }

  finalizeSheet(ws4, 54, 7, [8, 28, 22, 18, 20, 30, 22, 26]);
  XLSX.utils.book_append_sheet(wb, ws4, 'Expense & Summary');

  // =========================================================================
  // TAB 5: Settlement & Live Report
  // =========================================================================
  const ws5: XLSX.WorkSheet = {};
  setCell(ws5, 1, 0, strCell(`${tripUpper} — SETTLEMENT & LIVE REPORT`));

  // Top KPIs
  setCell(ws5, 4, 1, strCell('Total Trip Expense'));
  setCell(
    ws5,
    4,
    2,
    formulaNumCell(
      "='Expense & Summary'!C6",
      round2(analytics.totalTripExpense),
      currencyFmt,
    ),
  );
  setCell(ws5, 5, 1, strCell('Avg Per-Person Cost'));
  setCell(
    ws5,
    5,
    2,
    formulaNumCell(
      "='Expense & Summary'!C7",
      round2(analytics.avgPerPersonCost),
      currencyFmt,
    ),
  );

  setCell(ws5, 4, 4, strCell('Total Amount Settled So Far'));
  setCell(
    ws5,
    4,
    5,
    formulaNumCell(
      'SUMIF(F35:F54,"Paid / Settled",E35:E54)',
      round2(analytics.totalSettledSoFar),
      currencyFmt,
    ),
  );
  setCell(ws5, 5, 4, strCell('Remaining Unsettled Transfers'));
  setCell(
    ws5,
    5,
    5,
    formulaNumCell(
      'SUMIF(F35:F54,"Pending",E35:E54)',
      round2(analytics.remainingUnsettledTransfers),
      currencyFmt,
    ),
  );

  setCell(ws5, 4, 7, strCell('Default Total Travellers'));
  setCell(
    ws5,
    4,
    8,
    formulaNumCell("='Expense & Summary'!C5", analytics.defaultTotalTravellers),
  );
  setCell(ws5, 5, 7, strCell('Remaining Common Pool Cash'));
  setCell(
    ws5,
    5,
    8,
    formulaNumCell(
      "='Expense & Summary'!G6",
      round2(analytics.remainingPoolCash),
      currencyFmt,
    ),
  );

  // Section A — Member Payment Status & Live Balance
  setCell(ws5, 7, 0, strCell('Section A — Member Payment Status & Live Balance'));
  setCell(ws5, 8, 0, strCell('Sr.'));
  setCell(ws5, 8, 1, strCell('Member Name'));
  setCell(ws5, 8, 2, strCell('Default Family Count'));
  setCell(ws5, 8, 3, strCell('Total Paid'));
  setCell(ws5, 8, 4, strCell('Actual Family Share'));
  setCell(ws5, 8, 5, strCell('Initial Net Balance'));
  setCell(ws5, 8, 6, strCell('Initial Status'));
  setCell(ws5, 8, 7, strCell('Settled via Transfers'));
  setCell(ws5, 8, 8, strCell('Remaining Balance (+To Receive / -Due)'));
  setCell(ws5, 8, 9, strCell('Live Settlement Status'));

  for (let i = 0; i < MAX_SLOTS; i++) {
    const r = 9 + i;
    const sumRow = 11 + i;
    const ms = analytics.memberSummaries[i];

    setCell(ws5, r, 0, numCell(i + 1));
    setCell(
      ws5,
      r,
      1,
      formulaStrCell(
        `'Expense & Summary'!B${sumRow}`,
        ms ? ms.member.name : '',
      ),
    );
    if (ms) {
      setCell(
        ws5,
        r,
        2,
        formulaNumCell(`'Expense & Summary'!C${sumRow}`, ms.member.defaultHeadcount),
      );
    } else {
      setCell(ws5, r, 2, formulaStrCell(`'Expense & Summary'!C${sumRow}`, ''));
    }
    setCell(
      ws5,
      r,
      3,
      formulaNumCell(
        `'Expense & Summary'!F${sumRow}`,
        ms ? round2(ms.totalPaid) : 0,
        currencyFmt,
      ),
    );
    setCell(
      ws5,
      r,
      4,
      formulaNumCell(
        `'Expense & Summary'!G${sumRow}`,
        ms ? round2(ms.actualFamilyShare) : 0,
        currencyFmt,
      ),
    );
    setCell(
      ws5,
      r,
      5,
      formulaNumCell(
        `'Expense & Summary'!H${sumRow}`,
        ms ? round2(ms.initialNetBalance) : 0,
        currencyFmt,
      ),
    );
    setCell(
      ws5,
      r,
      6,
      formulaStrCell(
        `IF(B${r}="","",IF(ROUND(F${r},2)>0,"PAID EXTRA (WILL RECEIVE)",IF(ROUND(F${r},2)<0,"PAID LESS (OWES MONEY)","SETTLED")))`,
        ms ? ms.initialStatus : '',
      ),
    );
    setCell(
      ws5,
      r,
      7,
      formulaNumCell(
        `IF(B${r}="",0,SUMIFS($E$35:$E$54,$B$35:$B$54,B${r},$F$35:$F$54,"Paid / Settled")-SUMIFS($E$35:$E$54,$C$35:$C$54,B${r},$F$35:$F$54,"Paid / Settled"))`,
        ms ? round2(ms.settledViaTransfers) : 0,
        currencyFmt,
      ),
    );
    setCell(
      ws5,
      r,
      8,
      formulaNumCell(
        `F${r}+H${r}`,
        ms ? round2(ms.remainingBalance) : 0,
        currencyFmt,
      ),
    );
    setCell(
      ws5,
      r,
      9,
      formulaStrCell(
        `IF(B${r}="","",IF(ROUND(I${r},2)>0,"TO RECEIVE "&TEXT(ROUND(I${r},2),"#,##0.00"),IF(ROUND(I${r},2)<0,"DUE TO PAY "&TEXT(ABS(ROUND(I${r},2)),"#,##0.00"),"SETTLED")))`,
        ms ? ms.liveStatusLabel : '',
      ),
    );
  }

  // Row 29 TOTAL
  const sumSettled = analytics.memberSummaries.reduce((s, m) => s + m.settledViaTransfers, 0);
  const sumRem = analytics.memberSummaries.reduce((s, m) => s + m.remainingBalance, 0);

  setCell(ws5, 29, 0, strCell('TOTAL'));
  setCell(ws5, 29, 1, strCell(''));
  setCell(ws5, 29, 2, formulaNumCell('SUM(C9:C28)', analytics.defaultTotalTravellers));
  setCell(ws5, 29, 3, formulaNumCell('SUM(D9:D28)', round2(sumTotalPaid), currencyFmt));
  setCell(ws5, 29, 4, formulaNumCell('SUM(E9:E28)', round2(sumShare), currencyFmt));
  setCell(ws5, 29, 5, formulaNumCell('SUM(F9:F28)', round2(sumNet), currencyFmt));
  setCell(ws5, 29, 6, strCell(''));
  setCell(ws5, 29, 7, formulaNumCell('SUM(H9:H28)', round2(sumSettled), currencyFmt));
  setCell(ws5, 29, 8, formulaNumCell('SUM(I9:I28)', round2(sumRem), currencyFmt));
  setCell(ws5, 29, 9, strCell(''));

  // Section B — Automatic Who-Pays-Whom Transfer Plan (Rows 35-54)
  setCell(ws5, 33, 0, strCell('Section B — Automatic Who-Pays-Whom Transfer Plan'));
  setCell(ws5, 34, 0, strCell('Transfer #'));
  setCell(ws5, 34, 1, strCell('From Member (Payer)'));
  setCell(ws5, 34, 2, strCell('To Member (Receiver)'));
  setCell(ws5, 34, 3, strCell('Transfer Instruction'));
  setCell(ws5, 34, 4, strCell('Amount to Transfer'));
  setCell(ws5, 34, 5, strCell('Payment Status'));
  setCell(ws5, 34, 6, strCell('Payment Mode'));
  setCell(ws5, 34, 7, strCell('Date Paid'));
  setCell(ws5, 34, 8, strCell('Remarks / UPI Ref'));

  for (let i = 0; i < MAX_SLOTS; i++) {
    const r = 35 + i;
    const t = analytics.allTransfers[i];
    setCell(ws5, r, 0, numCell(i + 1));
    if (t) {
      setCell(ws5, r, 1, strCell(t.fromName));
      setCell(ws5, r, 2, strCell(t.toName));
      setCell(
        ws5,
        r,
        3,
        formulaStrCell(
          `IF(OR(B${r}="",C${r}=""),"",B${r}&" ➜ pays ${trip.currency}"&TEXT(E${r},"#,##0.00")&" to "&C${r})`,
          `${t.fromName} ➜ pays ${trip.currency}${formatAmountFixed2(t.amount)} to ${t.toName}`,
        ),
      );
      setCell(ws5, r, 4, numCell(round2(t.amount), currencyFmt));
      setCell(ws5, r, 5, strCell(t.status));
      setCell(ws5, r, 6, strCell(t.settledRecord?.paymentMode ?? ''));
      setCell(ws5, r, 7, strCell(t.settledRecord?.datePaid ?? ''));
      setCell(ws5, r, 8, strCell(t.settledRecord?.remarks ?? ''));
    }
  }

  finalizeSheet(ws5, 54, 9, [11, 24, 24, 38, 20, 20, 26, 20, 28, 28]);
  XLSX.utils.book_append_sheet(wb, ws5, 'Settlement & Live Report');

  return wb;
}

export async function exportTripExcel(
  trip: TripState,
  mode: 'download' | 'share' = 'download',
): Promise<'shared' | 'downloaded'> {
  const wb = buildTripWorkbook(trip);
  const data = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  const safeName =
    trip.tripName
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'TripLedger';
  const filename = `${safeName}_Expense_Report.xlsx`;

  return exportBinaryFile(
    new Uint8Array(data),
    filename,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    mode,
    `${trip.tripName} — Expense Report`,
    `5-tab expense workbook for ${trip.tripName}`,
  );
}

function getCellValue(ws: XLSX.WorkSheet | undefined, r1: number, c0: number): unknown {
  if (!ws) return undefined;
  const addr = XLSX.utils.encode_cell({ r: r1 - 1, c: c0 });
  const cell = ws[addr];
  return cell ? cell.v : undefined;
}

function getCellString(ws: XLSX.WorkSheet | undefined, r1: number, c0: number): string {
  const val = getCellValue(ws, r1, c0);
  if (val === undefined || val === null) return '';
  return String(val).trim();
}

function getCellNumber(ws: XLSX.WorkSheet | undefined, r1: number, c0: number): number | null {
  const val = getCellValue(ws, r1, c0);
  if (val === undefined || val === null || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const cleaned = String(val).replace(/[^0-9.-]/g, '');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function parseExcelDate(ws: XLSX.WorkSheet | undefined, r1: number, c0: number): string {
  const val = getCellValue(ws, r1, c0);
  if (val === undefined || val === null || val === '') return todayISO();
  if (typeof val === 'number' && val > 20000 && val < 90000) {
    const parsed = XLSX.SSF.parse_date_code(val);
    if (parsed) {
      const y = String(parsed.y).padStart(4, '0');
      const m = String(parsed.m).padStart(2, '0');
      const d = String(parsed.d).padStart(2, '0');
      return `${y}-${m}-${d}`;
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

function findSheet(wb: XLSX.WorkBook, exactName: string, fallbackIdx: number): XLSX.WorkSheet | undefined {
  if (wb.Sheets[exactName]) return wb.Sheets[exactName];
  const lower = exactName.toLowerCase();
  const matchedName = wb.SheetNames.find(
    (name) => name.toLowerCase() === lower || name.toLowerCase().includes(lower.split(' ')[0]),
  );
  if (matchedName) return wb.Sheets[matchedName];
  const fbName = wb.SheetNames[fallbackIdx];
  return fbName ? wb.Sheets[fbName] : undefined;
}

export async function importTripFromExcel(file: File): Promise<TripState> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });

  const ws1 = findSheet(wb, 'Settings', 0);
  const ws2 = findSheet(wb, 'Pool Contributions', 1);
  const ws3 = findSheet(wb, 'Common Expense Log', 2);
  const ws5 = findSheet(wb, 'Settlement & Live Report', 4);

  if (!ws1) {
    throw new Error('Could not find the Settings tab in this Excel workbook.');
  }

  // Parse Trip Name from A1
  const rawTitle = getCellString(ws1, 1, 0);
  let tripName = rawTitle.split('—')[0]?.split('- MASTER')[0]?.trim() || '';
  if (!tripName) {
    tripName = file.name.replace(/\.(xlsx|xls)$/i, '').replace(/_Expense_Report$/i, '') || 'Imported Trip';
  } else {
    // Convert all-caps title back to readable title case if entirely uppercase
    if (tripName === tripName.toUpperCase() && /[A-Z]/.test(tripName)) {
      tripName = tripName
        .toLowerCase()
        .replace(/\b\w/g, (ch) => ch.toUpperCase());
    }
  }

  // Parse Currency from B2 or number format
  let currency = getCellString(ws1, 2, 1);
  if (!currency || currency.length > 5) {
    // Check cell format on ws3 E5 or ws2 D5
    const sampleCell = ws3?.['E5'] || ws2?.['D5'];
    const fmt = sampleCell?.z ? String(sampleCell.z) : '';
    const m = fmt.match(/"([^"]+)"/);
    currency = m?.[1] || '₹';
  }

  // Parse Members (Rows 5-24)
  const members: MemberSlot[] = [];
  const memberByNameLower: Record<string, MemberSlot> = {};
  for (let i = 0; i < MAX_SLOTS; i++) {
    const r = 5 + i;
    const name = getCellString(ws1, r, 1);
    if (name && !name.toLowerCase().includes('active leads')) {
      const head = getCellNumber(ws1, r, 2);
      const slot: MemberSlot = {
        id: createId('mem'),
        name,
        defaultHeadcount: head !== null && head > 0 ? Math.round(head) : 1,
      };
      members.push(slot);
      memberByNameLower[name.toLowerCase()] = slot;
    }
  }

  // Parse Categories (Rows 5-24)
  const categories: string[] = [];
  for (let i = 0; i < MAX_SLOTS; i++) {
    const r = 5 + i;
    const cat = getCellString(ws1, r, 5);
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
      const added: MemberSlot = { id: createId('mem'), name: clean, defaultHeadcount: 1 };
      members.push(added);
      memberByNameLower[clean.toLowerCase()] = added;
      return added;
    }
    return null;
  };

  // Parse Pool Contributions (Rows 5-65)
  const poolDeposits: PoolDeposit[] = [];
  if (ws2) {
    for (let r = 5; r <= 65; r++) {
      const sr = getCellString(ws2, r, 0).toUpperCase();
      if (sr === 'TOTAL') break;
      const memberName = getCellString(ws2, r, 2);
      const amount = getCellNumber(ws2, r, 3);
      if (memberName && amount !== null && amount > 0) {
        const member = ensureMember(memberName);
        if (member) {
          poolDeposits.push({
            id: createId('dep'),
            date: parseExcelDate(ws2, r, 1),
            memberId: member.id,
            amount: round2(amount),
            paymentMode: getCellString(ws2, r, 4) || 'UPI / GPay / PhonePe',
            notes: getCellString(ws2, r, 5),
          });
        }
      }
    }
  }

  // Parse Common Expense Log (Rows 5-104)
  const expenses: TripExpense[] = [];
  if (ws3) {
    // Map I4:AB4 column indices to member slots
    const colMemberMap: Array<MemberSlot | null> = [];
    for (let i = 0; i < MAX_SLOTS; i++) {
      const headerName = getCellString(ws3, 4, 8 + i);
      if (headerName) {
        colMemberMap[i] = ensureMember(headerName);
      } else {
        colMemberMap[i] = members[i] ?? null;
      }
    }

    for (let r = 5; r <= 104; r++) {
      const sr = getCellString(ws3, r, 0).toUpperCase();
      if (sr === 'TOTAL') break;

      const description = getCellString(ws3, r, 3);
      const amount = getCellNumber(ws3, r, 4);
      if (!description && (amount === null || amount === 0)) continue;

      const category = getCellString(ws3, r, 2) || categories[0] || 'Miscellaneous';
      if (category && !categories.includes(category) && categories.length < MAX_SLOTS) {
        categories.push(category);
      }

      const paidByRaw = getCellString(ws3, r, 5);
      let paidBy = 'Common Pool';
      if (paidByRaw && paidByRaw.toLowerCase() !== 'common pool') {
        const payer = ensureMember(paidByRaw);
        if (payer) paidBy = payer.id;
      }

      // Check partial splits across I..AB
      let hasExplicitPartial = false;
      const partialHeads: Record<string, number | null> = {};
      for (let i = 0; i < MAX_SLOTS; i++) {
        const mem = colMemberMap[i] ?? members[i];
        if (!mem) continue;
        const val = getCellNumber(ws3, r, 8 + i);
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
        date: parseExcelDate(ws3, r, 1),
        category,
        description: description || category,
        amount: round2(amount ?? 0),
        paidBy,
        notes: getCellString(ws3, r, 6),
        isPartialSplit: hasExplicitPartial,
        partialHeads,
      });
    }
  }

  if (categories.length === 0 && expenses.length === 0) {
    categories.push(...DEFAULT_CATEGORIES);
  }

  // Parse Settled Transfers from Tab 5 Section B (Rows 35-54)
  const settledTransfers: SettledTransfer[] = [];
  if (ws5) {
    for (let r = 35; r <= 54; r++) {
      const status = getCellString(ws5, r, 5).toLowerCase();
      if (!status.includes('paid') && !status.includes('settled')) continue;

      const fromName = getCellString(ws5, r, 1);
      const toName = getCellString(ws5, r, 2);
      const amount = getCellNumber(ws5, r, 4);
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
        paymentMode: getCellString(ws5, r, 6) || 'UPI / GPay / PhonePe',
        datePaid: parseExcelDate(ws5, r, 7),
        remarks: getCellString(ws5, r, 8),
      });
    }
  }

  if (members.length === 0) {
    throw new Error('No active members were found in Settings (rows 5–24).');
  }

  return {
    id: createId('trip'),
    tripName,
    currency,
    members,
    categories,
    poolDeposits,
    expenses,
    settledTransfers,
    updatedAt: new Date().toISOString(),
  };
}
