import React from 'react';
import {
  CheckCircle2,
  FileSpreadsheet,
  Receipt,
  SlidersHorizontal,
  User,
  Users,
  Wallet,
} from 'lucide-react';
import { BottomSheet } from './BottomSheet';

interface HelpModalProps {
  open: boolean;
  onClose: () => void;
}

const HELP_SECTIONS = [
  {
    num: '01',
    icon: Users,
    title: 'Adding a Family Lead & People Under Them',
    body: 'Each entry represents one Lead (1 person) plus anyone travelling under them (spouse, kids, or guests). Set "People under lead" to 0 for a solo traveller (1 total head), or 2 if the lead is bringing 2 family members (1 lead + 2 under = 3 total heads).',
  },
  {
    num: '02',
    icon: Wallet,
    title: 'Recording Common Pool Deposits',
    body: 'If members hand over advance cash or UPI to the trip organizer, record it in the Pool tab. Any bill paid from "Common Pool" automatically deducts from the remaining pool cash.',
  },
  {
    num: '03',
    icon: Receipt,
    title: 'Logging & Splitting Expenses',
    body: 'Tap + Add Expense to log any bill. Choose "Common Pool" or the specific member who paid out of pocket. Keep "Split by Default Family Count" for shared bills, or switch to "Custom Partial Riders" when only some family members participated.',
  },
  {
    num: '04',
    icon: CheckCircle2,
    title: 'Overview, Combined Report & Settlements',
    body: 'The Overview tab shows live net balances for every family and calculates the minimum Who-Pays-Whom transfers. Switch to "Combined Report of All" to inspect the full trip ledger, copy a text summary, or export a PDF.',
  },
  {
    num: '05',
    icon: User,
    title: 'My View (Personal Member Breakdown)',
    body: 'In the My View tab (or the top-right switcher), select any member name to inspect their personal pool deposits, direct payments, transfers, and exact share on every bill.',
  },
  {
    num: '06',
    icon: FileSpreadsheet,
    title: 'Offline Storage & 5-Tab Excel Sync',
    body: 'All trip data stays locally on your device—no internet or login is needed. In Settings & Excel (or the top-right .xlsx button), download or share a formula-ready 5-tab Excel workbook or import an existing .xls/.xlsx file.',
  },
];

export const HelpModal: React.FC<HelpModalProps> = ({ open, onClose }) => {
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="How TripLedger Works"
      subtitle="Field guide for group organizers and family leads"
      footer={
        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[48px] rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-sm font-semibold transition-colors"
        >
          Got It
        </button>
      }
    >
      <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
        {HELP_SECTIONS.map((sec) => {
          const Icon = sec.icon;
          return (
            <div
              key={sec.num}
              className="py-3.5 first:pt-1 flex items-start gap-3.5"
            >
              <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-teal-500/10 border border-transparent dark:border-teal-400/15 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0 mt-0.5">
                <Icon className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  <span className="font-mono text-xs text-teal-700 dark:text-teal-400 mr-1.5">
                    {sec.num}.
                  </span>
                  {sec.title}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed mt-1">
                  {sec.body}
                </p>
              </div>
            </div>
          );
        })}

        <div className="py-3.5 last:pb-1 flex items-start gap-3.5">
          <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-slate-300 flex items-center justify-center shrink-0 mt-0.5">
            <SlidersHorizontal className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Need to start fresh or change headcounts?
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed mt-1">
              Open Settings &amp; Excel to add, rename, or remove leads and categories anytime—all splits and summaries recalculate automatically.
            </p>
          </div>
        </div>
      </div>
    </BottomSheet>
  );
};
