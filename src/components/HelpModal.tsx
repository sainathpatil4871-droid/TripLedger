import React from 'react';
import {
  FileSpreadsheet,
  Receipt,
  SlidersHorizontal,
  User,
  Users,
  Wallet,
  CheckCircle2,
} from 'lucide-react';
import { BottomSheet } from './BottomSheet';

interface HelpModalProps {
  open: boolean;
  onClose: () => void;
}

const HELP_SECTIONS = [
  {
    icon: Users,
    title: '1. Adding a Family Lead & People Under Them',
    body: 'Each entry represents one Lead (1 person) plus anyone travelling under them (spouse, kids, or guests). Set "People under lead" to 0 for a solo traveller (1 total head), or 2 if the lead is bringing 2 family members (1 lead + 2 under = 3 total heads).',
  },
  {
    icon: Wallet,
    title: '2. Recording Common Pool Deposits',
    body: 'If members hand over advance cash or UPI to the trip organizer, record it in the Pool tab. Any bill paid from "Common Pool" automatically deducts from the remaining pool cash.',
  },
  {
    icon: Receipt,
    title: '3. Logging & Splitting Expenses',
    body: 'Tap + Add Expense to log any bill. Choose "Common Pool" or the specific member who paid out of pocket. Keep "Split by Default Family Count" for shared bills, or switch to "Custom Partial Riders" when only some family members participated (set 0 for families who skipped).',
  },
  {
    icon: CheckCircle2,
    title: '4. Overview, Combined Report & Settlements',
    body: 'The Overview tab shows live net balances for every family and calculates the minimum Who-Pays-Whom transfers. Switch to "Combined Report of All" at the top of Overview to view the full trip ledger in one place or copy a text summary. Tap any pending transfer to mark it Paid / Settled.',
  },
  {
    icon: User,
    title: '5. My View (Personal Member Breakdown)',
    body: 'In the My View tab (or the top-right switcher), any member can select their name to see their personal pool deposits, direct payments, incoming/outgoing transfers, and exact share on every bill.',
  },
  {
    icon: FileSpreadsheet,
    title: '6. Offline Storage & 5-Tab Excel Sync',
    body: 'All trip data stays locally on your device—no internet or login is needed. In Settings & Excel (or the top-right .xlsx button), you can download or share a formula-ready 5-tab Excel workbook or import an existing .xls/.xlsx file anytime.',
  },
];

export const HelpModal: React.FC<HelpModalProps> = ({ open, onClose }) => {
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="How to Use TripLedger"
      subtitle="Quick guide for trip organizers and members"
      footer={
        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[48px] rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold transition-colors"
        >
          Got It
        </button>
      }
    >
      <div className="space-y-3.5">
        {HELP_SECTIONS.map((sec) => {
          const Icon = sec.icon;
          return (
            <div
              key={sec.title}
              className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-4 flex items-start gap-3"
            >
              <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 border border-teal-200/70 flex items-center justify-center shrink-0 mt-0.5">
                <Icon className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-slate-900">
                  {sec.title}
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed mt-1">
                  {sec.body}
                </p>
              </div>
            </div>
          );
        })}

        <div className="rounded-xl border border-slate-200 bg-white p-4 flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0 mt-0.5">
            <SlidersHorizontal className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-900">
              Need to start fresh or change headcounts?
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed mt-1">
              Open Settings &amp; Excel to add, rename, or remove leads and categories anytime—all splits and summaries recalculate automatically.
            </p>
          </div>
        </div>
      </div>
    </BottomSheet>
  );
};
