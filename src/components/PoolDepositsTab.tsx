import React, { useMemo, useState } from 'react';
import { Loader2, Plus, Trash2, Wallet } from 'lucide-react';
import {
  PAYMENT_MODES,
  PoolDeposit,
  TripAnalytics,
  TripState,
} from '../types/trip';
import { formatAmount, round2, todayISO } from '../utils/calculations';
import { createId } from '../utils/storage';
import { BottomSheet } from './BottomSheet';
import { CountUpAmount } from './CountUpAmount';

interface PoolDepositsTabProps {
  trip: TripState;
  analytics: TripAnalytics;
  onSaveDeposit: (deposit: PoolDeposit) => Promise<void> | void;
  onDeleteDeposit: (id: string) => Promise<void> | void;
}

export const PoolDepositsTab: React.FC<PoolDepositsTabProps> = ({
  trip,
  analytics,
  onSaveDeposit,
  onDeleteDeposit,
}) => {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [memberId, setMemberId] = useState(trip.members[0]?.id ?? '');
  const [amount, setAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState(PAYMENT_MODES[0]);
  const [date, setDate] = useState(todayISO());
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);

  const memberNameById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const m of trip.members) map[m.id] = m.name;
    return map;
  }, [trip.members]);

  const sortedDeposits = useMemo(() => {
    return trip.poolDeposits
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [trip.poolDeposits]);

  const openAddDeposit = () => {
    setEditingId(null);
    setMemberId(trip.members[0]?.id ?? '');
    setAmount('');
    setPaymentMode(PAYMENT_MODES[0]);
    setDate(todayISO());
    setNotes('');
    setFormError('');
    setConfirmDelete(false);
    setSheetOpen(true);
  };

  const openEditDeposit = (dep: PoolDeposit) => {
    setEditingId(dep.id);
    setMemberId(dep.memberId);
    setAmount(String(dep.amount));
    setPaymentMode(dep.paymentMode || PAYMENT_MODES[0]);
    setDate(dep.date);
    setNotes(dep.notes);
    setFormError('');
    setConfirmDelete(false);
    setSheetOpen(true);
  };

  const submitDeposit = async () => {
    if (saving) return;
    if (!memberId) {
      setFormError('Select a member for this pool deposit.');
      return;
    }
    const cleanAmtStr = amount.trim().replace(/,/g, '');
    const amt = round2(Number(cleanAmtStr));
    if (!cleanAmtStr || !Number.isFinite(amt) || amt <= 0) {
      setFormError('Enter a valid deposit amount greater than 0.');
      return;
    }

    setFormError('');
    setSaving(true);
    try {
      await onSaveDeposit({
        id: editingId ?? createId('dep'),
        memberId,
        amount: amt,
        paymentMode,
        date: date || todayISO(),
        notes: notes.trim(),
      });
      setSheetOpen(false);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Could not save deposit. Please try again.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitDeposit();
  };

  const utilizationPct =
    analytics.totalPoolCollected > 0
      ? Math.min(100, Math.max(0, (analytics.paidFromPool / analytics.totalPoolCollected) * 100))
      : 0;

  return (
    <div className="space-y-5">
      {/* Pool Cash Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div className="dark-aura-card text-white rounded-2xl p-4 sm:p-5">
          <p className="text-xs font-medium text-teal-100/75">
            Pool Collected
          </p>
          <p className="text-lg sm:text-2xl font-bold font-display tracking-tight tabular-nums mt-1.5 truncate">
            <CountUpAmount
              value={analytics.totalPoolCollected}
              currency={trip.currency}
            />
          </p>
        </div>
        <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Spent from Pool
          </p>
          <p className="text-lg sm:text-2xl font-bold font-display tracking-tight tabular-nums text-slate-950 dark:text-white mt-1.5 truncate">
            {formatAmount(analytics.paidFromPool, trip.currency)}
          </p>
        </div>
        <div className="col-span-2 sm:col-span-1 bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/80 dark:border-white/[0.08] shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] p-4 sm:p-5 flex sm:block items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Pool Cash Left
            </p>
            <p
              className={`text-lg sm:text-2xl font-bold font-display tracking-tight tabular-nums sm:mt-1.5 truncate ${
                round2(analytics.remainingPoolCash) < 0
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-teal-700 dark:text-teal-400'
              }`}
            >
              {formatAmount(analytics.remainingPoolCash, trip.currency)}
            </p>
          </div>
          {analytics.totalPoolCollected > 0 && (
            <div className="w-28 sm:w-full sm:mt-2.5 space-y-1 shrink-0">
              <div className="h-1.5 rounded-full bg-slate-100 dark:bg-white/[0.07] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-[width] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    round2(analytics.remainingPoolCash) < 0
                      ? 'bg-rose-600 dark:bg-rose-500'
                      : 'bg-teal-600 dark:bg-teal-400'
                  }`}
                  style={{ width: `${utilizationPct}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums text-right sm:text-left">
                {utilizationPct.toFixed(0)}% used
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Header + Desktop Add Button */}
      <div className="flex items-end justify-between">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
            Common Pool Deposits
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {trip.poolDeposits.length}{' '}
            {trip.poolDeposits.length === 1 ? 'entry' : 'entries'} recorded
          </p>
        </div>
        <button
          type="button"
          onClick={openAddDeposit}
          className="hidden lg:inline-flex min-h-[44px] px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-semibold items-center gap-2 transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>Add Deposit</span>
        </button>
      </div>

      {/* Deposits List */}
      <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] divide-y divide-slate-100 dark:divide-white/[0.06] overflow-hidden">
        {sortedDeposits.length === 0 ? (
          <div className="p-10 text-center space-y-2.5">
            <Wallet className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
            <p className="font-display text-base font-bold text-slate-900 dark:text-white">
              No common pool deposits yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
              Log upfront cash or UPI pool contributions collected from members before or during the trip.
            </p>
            <button
              type="button"
              onClick={openAddDeposit}
              className="mt-2 inline-flex min-h-[44px] px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-semibold items-center gap-1.5 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Add First Deposit</span>
            </button>
          </div>
        ) : (
          sortedDeposits.map((dep) => (
            <button
              key={dep.id}
              type="button"
              data-press="subtle"
              onClick={() => openEditDeposit(dep)}
              className="w-full text-left p-4 sm:px-5 hover:bg-slate-50 dark:hover:bg-white/[0.04] active:bg-slate-100/70 dark:active:bg-white/[0.07] transition-colors flex items-center justify-between gap-3"
            >
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-semibold text-slate-950 dark:text-white truncate">
                  {memberNameById[dep.memberId] ?? 'Unknown Member'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {dep.date} · {dep.paymentMode}
                  {dep.notes ? ` · ${dep.notes}` : ''}
                </p>
              </div>
              <span className="text-base font-bold font-display tabular-nums text-teal-700 dark:text-teal-400 shrink-0">
                +{formatAmount(dep.amount, trip.currency)}
              </span>
            </button>
          ))
        )}
      </div>

      {/* Mobile Floating Action Button */}
      <button
        type="button"
        onClick={openAddDeposit}
        className="lg:hidden fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] right-4 z-30 min-h-[50px] px-5 rounded-2xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 active:scale-[0.97] text-white shadow-lg shadow-teal-950/20 flex items-center gap-2 text-sm font-semibold transition-all whitespace-nowrap"
      >
        <Plus className="w-5 h-5" />
        <span>Add Deposit</span>
      </button>

      {/* Add / Edit Deposit Sheet */}
      <BottomSheet
        open={sheetOpen}
        onClose={() => {
          if (!saving) setSheetOpen(false);
        }}
        title={editingId ? 'Edit Pool Deposit' : 'Add Pool Deposit'}
        subtitle="Record money contributed to the shared Common Pool"
        footer={
          <div className="flex items-center gap-2.5">
            {editingId && !confirmDelete && (
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmDelete(true)}
                aria-label="Delete deposit"
                className="min-h-[48px] min-w-[48px] px-3.5 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 hover:bg-rose-100 dark:hover:bg-rose-500/20 disabled:opacity-50 text-rose-700 dark:text-rose-400 flex items-center justify-center"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            {editingId && confirmDelete ? (
              <div className="flex items-center gap-2 w-full animate-pop-in">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setConfirmDelete(false)}
                  className="flex-1 min-h-[48px] rounded-xl border border-slate-300 dark:border-white/[0.10] bg-white dark:bg-[#192231] disabled:opacity-50 text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    setSaving(true);
                    setFormError('');
                    try {
                      await onDeleteDeposit(editingId);
                      setSheetOpen(false);
                    } catch (err) {
                      setFormError(
                        err instanceof Error ? err.message : 'Could not delete deposit.',
                      );
                    } finally {
                      setSaving(false);
                    }
                  }}
                  className="flex-1 min-h-[48px] rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-2"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{saving ? 'Deleting...' : 'Confirm Delete'}</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => void submitDeposit()}
                className="flex-1 min-h-[48px] rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {saving
                    ? 'Saving...'
                    : editingId
                      ? 'Save Deposit'
                      : 'Add Pool Deposit'}
                </span>
              </button>
            )}
          </div>
        }
      >
        <form
          id="deposit-sheet-form"
          noValidate
          onSubmit={handleSubmit}
          autoComplete="off"
          className="space-y-4"
        >
          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-xs font-medium text-rose-800 dark:text-rose-300">
              {formError}
            </div>
          )}

          <div>
            <label
              htmlFor="dep-member"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Member Name
            </label>
            <select
              id="dep-member"
              value={memberId}
              onChange={(e) => setMemberId(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-white"
            >
              {trip.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="dep-amount"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Amount ({trip.currency})
              </label>
              <input
                id="dep-amount"
                type="number"
                inputMode="decimal"
                autoComplete="off"
                step="0.01"
                min="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-base font-display font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 tabular-nums"
              />
            </div>
            <div>
              <label
                htmlFor="dep-date"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Date
              </label>
              <input
                id="dep-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Payment Mode
            </span>
            <div className="grid grid-cols-2 gap-2">
              {PAYMENT_MODES.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setPaymentMode(mode)}
                  className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                    paymentMode === mode
                      ? 'bg-teal-700 dark:bg-teal-600 text-white border-teal-700 dark:border-teal-500'
                      : 'bg-slate-50 dark:bg-[#192231] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/[0.08] hover:bg-slate-100 dark:hover:bg-[#222D40]'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label
              htmlFor="dep-notes"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Notes / Remarks
            </label>
            <input
              id="dep-notes"
              type="text"
              autoComplete="off"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Initial pool advance"
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500"
            />
          </div>
        </form>
      </BottomSheet>
    </div>
  );
};
