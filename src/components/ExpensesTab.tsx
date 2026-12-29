import React, { useMemo, useState } from 'react';
import {
  Loader2,
  Minus,
  Plus,
  Receipt,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import {
  MAX_SLOTS,
  TripAnalytics,
  TripExpense,
  TripState,
} from '../types/trip';
import { formatAmount, round2, todayISO } from '../utils/calculations';
import { createId } from '../utils/storage';
import { SharedReceiptDraft } from '../utils/sharedReceipt';
import { BottomSheet } from './BottomSheet';
import { SlidingSegmentedControl } from './SlidingSegmentedControl';

interface ExpensesTabProps {
  trip: TripState;
  analytics: TripAnalytics;
  onSaveExpense: (expense: TripExpense) => Promise<void> | void;
  onDeleteExpense: (id: string) => Promise<void> | void;
  onAddCategory?: (category: string) => void;
  openAddRequest: boolean;
  onConsumeAddRequest: () => void;
  sharedReceiptDraft?: SharedReceiptDraft | null;
  onDismissSharedReceipt?: () => void;
}

export const ExpensesTab: React.FC<ExpensesTabProps> = ({
  trip,
  analytics,
  onSaveExpense,
  onDeleteExpense,
  onAddCategory,
  openAddRequest,
  onConsumeAddRequest,
  sharedReceiptDraft,
  onDismissSharedReceipt,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [date, setDate] = useState(todayISO());
  const [category, setCategory] = useState(trip.categories[0] ?? '');
  const [addingCustomCat, setAddingCustomCat] = useState(trip.categories.length === 0);
  const [customCatInput, setCustomCatInput] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [paidBy, setPaidBy] = useState('Common Pool');
  const [notes, setNotes] = useState('');
  const [isPartialSplit, setIsPartialSplit] = useState(false);
  const [partialHeads, setPartialHeads] = useState<Record<string, number>>({});
  const [formError, setFormError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const [receiptHint, setReceiptHint] = useState<{
    status: 'parsing' | 'ready';
    payeeName?: string;
    message: string;
  } | null>(null);
  const descriptionInputRef = React.useRef<HTMLInputElement>(null);
  const handledDraftIdRef = React.useRef<string | null>(null);
  const appliedDraftIdRef = React.useRef<string | null>(null);

  const activeCategoryFilter =
    categoryFilter === 'ALL' || trip.categories.includes(categoryFilter)
      ? categoryFilter
      : 'ALL';

  const openNewExpense = React.useCallback(() => {
    setEditingId(null);
    setDate(todayISO());
    if (trip.categories.length === 0) {
      setCategory('');
      setAddingCustomCat(true);
    } else {
      setCategory(trip.categories[0]);
      setAddingCustomCat(false);
    }
    setCustomCatInput('');
    setDescription('');
    setAmount('');
    setPaidBy('Common Pool');
    setNotes('');
    setIsPartialSplit(false);
    const defaults: Record<string, number> = {};
    for (const m of trip.members) defaults[m.id] = m.defaultHeadcount;
    setPartialHeads(defaults);
    setFormError('');
    setConfirmDelete(false);
    setReceiptHint(null);
    setSheetOpen(true);
  }, [trip.categories, trip.members]);

  React.useEffect(() => {
    if (openAddRequest) {
      openNewExpense();
      onConsumeAddRequest();
    }
  }, [openAddRequest, onConsumeAddRequest, openNewExpense]);

  React.useEffect(() => {
    if (!sharedReceiptDraft) {
      handledDraftIdRef.current = null;
      appliedDraftIdRef.current = null;
      setReceiptHint(null);
      return;
    }

    if (handledDraftIdRef.current !== sharedReceiptDraft.id) {
      handledDraftIdRef.current = sharedReceiptDraft.id;
      appliedDraftIdRef.current = null;
      openNewExpense();
    }

    if (sharedReceiptDraft.status === 'parsing') {
      setFormError('');
      const pct =
        typeof sharedReceiptDraft.progress === 'number' && sharedReceiptDraft.progress > 0
          ? ` (${sharedReceiptDraft.progress}%)`
          : '';
      setReceiptHint({
        status: 'parsing',
        message: `Reading shared UPI receipt on device${pct}...`,
      });
      return;
    }

    if (sharedReceiptDraft.status === 'error') {
      setReceiptHint(null);
      setFormError(
        sharedReceiptDraft.error ||
          'Could not read details from this receipt. Enter the amount manually.',
      );
      return;
    }

    if (
      sharedReceiptDraft.status === 'ready' &&
      sharedReceiptDraft.parsed &&
      appliedDraftIdRef.current !== sharedReceiptDraft.id
    ) {
      appliedDraftIdRef.current = sharedReceiptDraft.id;
      const p = sharedReceiptDraft.parsed;
      if (p.amount !== null && Number.isFinite(p.amount) && p.amount > 0) {
        setAmount(String(p.amount));
      }
      if (p.date) {
        setDate(p.date);
      }
      if (p.notes) {
        setNotes(p.notes);
      }
      if (
        p.suggestedCategory &&
        trip.categories.some(
          (c) => c.toLowerCase() === p.suggestedCategory.toLowerCase(),
        )
      ) {
        const matched = trip.categories.find(
          (c) => c.toLowerCase() === p.suggestedCategory.toLowerCase(),
        );
        if (matched) {
          setCategory(matched);
          setAddingCustomCat(false);
        }
      }
      setFormError('');
      setReceiptHint({
        status: 'ready',
        payeeName: p.payeeName || undefined,
        message:
          p.amount !== null
            ? 'Receipt details prefilled — write the expense name and choose the split.'
            : 'Receipt info added to notes — check amount, write the expense name, and choose the split.',
      });
      window.setTimeout(() => {
        descriptionInputRef.current?.focus();
      }, 120);
    }
  }, [sharedReceiptDraft, openNewExpense, trip.categories]);

  const openEditExpense = (exp: TripExpense) => {
    setEditingId(exp.id);
    setDate(exp.date);
    setCategory(exp.category);
    if (trip.categories.length === 0) {
      setAddingCustomCat(true);
      setCustomCatInput(exp.category);
    } else {
      setAddingCustomCat(false);
      setCustomCatInput('');
    }
    setDescription(exp.description);
    setAmount(String(exp.amount));
    setPaidBy(exp.paidBy);
    setNotes(exp.notes);
    setIsPartialSplit(exp.isPartialSplit);
    const heads: Record<string, number> = {};
    for (const m of trip.members) {
      const custom = exp.partialHeads[m.id];
      heads[m.id] =
        exp.isPartialSplit && custom !== null && custom !== undefined
          ? custom
          : m.defaultHeadcount;
    }
    setPartialHeads(heads);
    setFormError('');
    setConfirmDelete(false);
    setReceiptHint(null);
    setSheetOpen(true);
  };

  const memberNameById = useMemo(() => {
    const map: Record<string, string> = { 'Common Pool': 'Common Pool' };
    for (const m of trip.members) map[m.id] = m.name;
    return map;
  }, [trip.members]);

  const filteredExpenses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return analytics.expensesComputed
      .filter(({ expense }) => {
        if (activeCategoryFilter !== 'ALL' && expense.category !== activeCategoryFilter) {
          return false;
        }
        if (!q) return true;
        const paidByName = (memberNameById[expense.paidBy] ?? '').toLowerCase();
        return (
          expense.description.toLowerCase().includes(q) ||
          expense.category.toLowerCase().includes(q) ||
          expense.notes.toLowerCase().includes(q) ||
          paidByName.includes(q)
        );
      })
      .slice()
      .sort((a, b) => b.expense.date.localeCompare(a.expense.date));
  }, [analytics.expensesComputed, activeCategoryFilter, memberNameById, searchQuery]);

  const activeTotalHeads = useMemo(() => {
    return trip.members.reduce((sum, m) => {
      if (!isPartialSplit) return sum + m.defaultHeadcount;
      return sum + (partialHeads[m.id] ?? m.defaultHeadcount);
    }, 0);
  }, [isPartialSplit, partialHeads, trip.members]);

  const parsedNumericAmount = Number(amount.trim().replace(/,/g, '')) || 0;

  const submitExpense = async () => {
    if (saving) return;
    const cleanDesc = description.trim();
    const cleanAmtStr = amount.trim().replace(/,/g, '');
    const amt = round2(Number(cleanAmtStr));
    if (!cleanAmtStr || !Number.isFinite(amt) || amt <= 0) {
      setFormError('Enter a valid expense amount greater than 0.');
      return;
    }
    if (isPartialSplit && activeTotalHeads <= 0) {
      setFormError('At least 1 participating head is required to split the bill.');
      return;
    }

    const partialMap: Record<string, number | null> = {};
    if (isPartialSplit) {
      for (const m of trip.members) {
        const raw = partialHeads[m.id] ?? 0;
        partialMap[m.id] = Math.max(0, Math.min(m.defaultHeadcount, raw));
      }
    }

    const isCustomEntry = addingCustomCat || trip.categories.length === 0;
    const chosenCategory = isCustomEntry
      ? customCatInput.trim()
      : category || trip.categories[0] || '';

    if (!chosenCategory) {
      setFormError('Enter a category name for this expense.');
      return;
    }

    setFormError('');
    setSaving(true);
    try {
      await onSaveExpense({
        id: editingId ?? createId('exp'),
        date: date || todayISO(),
        category: chosenCategory,
        description: cleanDesc,
        amount: amt,
        paidBy: paidBy || 'Common Pool',
        notes: notes.trim(),
        isPartialSplit,
        partialHeads: partialMap,
      });
      setSheetOpen(false);
      setReceiptHint(null);
      onDismissSharedReceipt?.();
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Could not save expense. Please check your connection and try again.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitExpense();
  };

  const handlePartialDelta = (memberId: string, maxHeads: number, delta: number) => {
    setPartialHeads((prev) => {
      const current = prev[memberId] ?? 0;
      return {
        ...prev,
        [memberId]: Math.max(0, Math.min(maxHeads, current + delta)),
      };
    });
  };

  const handleSetAllPartial = (useDefault: boolean) => {
    const next: Record<string, number> = {};
    for (const m of trip.members) {
      next[m.id] = useDefault ? m.defaultHeadcount : 0;
    }
    setPartialHeads(next);
  };

  return (
    <div className="space-y-5">
      {/* Header + Search + Desktop Add Action */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            autoComplete="off"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search bills, notes, or payer..."
            className="w-full min-h-[46px] pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-white/[0.10] bg-white dark:bg-[#131A26] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-700/20 dark:focus:ring-teal-400/25 focus:border-teal-700 dark:focus:border-teal-400"
          />
        </div>

        <button
          type="button"
          onClick={openNewExpense}
          className="hidden lg:inline-flex min-h-[46px] px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-semibold items-center gap-2 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Add Expense</span>
        </button>
      </div>

      {/* Category Filter Strip */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar -mx-3.5 px-3.5 lg:mx-0 lg:px-0 pb-1">
        <button
          type="button"
          onClick={() => setCategoryFilter('ALL')}
          className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold border whitespace-nowrap shrink-0 transition-colors ${
            activeCategoryFilter === 'ALL'
              ? 'bg-slate-900 dark:bg-teal-600 text-white border-slate-900 dark:border-teal-500'
              : 'bg-white dark:bg-[#131A26] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/[0.08] hover:bg-slate-50 dark:hover:bg-[#192231]'
          }`}
        >
          All ({trip.expenses.length})
        </button>
        {trip.categories.map((cat) => {
          const count = trip.expenses.filter((e) => e.category === cat).length;
          if (count === 0 && activeCategoryFilter !== cat) return null;
          const active = activeCategoryFilter === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold border whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-slate-900 dark:bg-teal-600 text-white border-slate-900 dark:border-teal-500'
                  : 'bg-white dark:bg-[#131A26] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/[0.08] hover:bg-slate-50 dark:hover:bg-[#192231]'
              }`}
            >
              {cat} ({count})
            </button>
          );
        })}
      </div>

      {/* Expense List */}
      <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] divide-y divide-slate-100 dark:divide-white/[0.06] overflow-hidden">
        {filteredExpenses.length === 0 ? (
          <div className="p-10 text-center space-y-2.5">
            <Receipt className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
            <p className="font-display text-base font-bold text-slate-900 dark:text-white">
              {trip.expenses.length === 0
                ? 'No trip expenses logged yet'
                : 'No expenses match your filter'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {trip.expenses.length === 0
                ? 'Tap + Add Expense to record your first group or partial bill.'
                : 'Try clearing the search query or switching category.'}
            </p>
          </div>
        ) : (
          filteredExpenses.map(({ expense, totalHeads }) => {
            const paidByName = memberNameById[expense.paidBy] ?? 'Common Pool';
            return (
              <button
                key={expense.id}
                type="button"
                data-press="subtle"
                onClick={() => openEditExpense(expense)}
                className="w-full text-left p-4 sm:px-5 hover:bg-slate-50/90 dark:hover:bg-white/[0.04] active:bg-slate-100/70 dark:active:bg-white/[0.07] transition-colors flex items-start justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <span className="block text-sm font-semibold text-slate-950 dark:text-white truncate">
                    {expense.description || expense.category}
                  </span>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {expense.date} · {expense.category} · Paid by {paidByName}
                  </p>
                  <p className="text-xs font-medium text-teal-800 dark:text-teal-400 tabular-nums">
                    {expense.isPartialSplit
                      ? `Partial Split · ${totalHeads} heads`
                      : `Full Group · ${totalHeads} heads`}
                    {expense.notes ? ` · ${expense.notes}` : ''}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-base font-bold font-display tabular-nums text-slate-950 dark:text-white">
                    {formatAmount(expense.amount, trip.currency)}
                  </span>
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Add / Edit Expense Bottom Sheet */}
      <BottomSheet
        open={sheetOpen}
        onClose={() => {
          if (!saving) {
            setSheetOpen(false);
            setReceiptHint(null);
            onDismissSharedReceipt?.();
          }
        }}
        title={editingId ? 'Edit Expense' : 'Add Trip Expense'}
        subtitle={
          isPartialSplit
            ? `Custom partial split · ${activeTotalHeads} heads`
            : `Full group split · ${activeTotalHeads} default heads`
        }
        footer={
          <div className="flex items-center gap-2.5">
            {editingId && !confirmDelete && (
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmDelete(true)}
                aria-label="Delete expense"
                className="min-h-[48px] min-w-[48px] px-3.5 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 hover:bg-rose-100 dark:hover:bg-rose-500/20 disabled:opacity-50 text-rose-700 dark:text-rose-400 flex items-center justify-center transition-colors"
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
                      await onDeleteExpense(editingId);
                      setSheetOpen(false);
                    } catch (err) {
                      setFormError(
                        err instanceof Error ? err.message : 'Could not delete expense.',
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
                onClick={() => void submitExpense()}
                className="flex-1 min-h-[48px] rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-60 text-white text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {saving
                    ? 'Saving...'
                    : editingId
                      ? 'Save Changes'
                      : 'Save Expense'}
                </span>
              </button>
            )}
          </div>
        }
      >
        <form
          id="expense-sheet-form"
          noValidate
          onSubmit={handleSubmit}
          autoComplete="off"
          className="space-y-4"
        >
          {receiptHint && (
            <div
              className={`p-3 rounded-xl border text-xs font-medium flex items-center gap-2 ${
                receiptHint.status === 'parsing'
                  ? 'bg-slate-50 dark:bg-white/[0.04] border-slate-200 dark:border-white/[0.10] text-slate-700 dark:text-slate-200'
                  : 'bg-teal-50 dark:bg-teal-500/12 border-teal-200/80 dark:border-teal-400/30 text-teal-900 dark:text-teal-200'
              }`}
            >
              {receiptHint.status === 'parsing' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700 dark:text-teal-400 shrink-0" />
              ) : (
                <Receipt className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
              )}
              <span>{receiptHint.message}</span>
            </div>
          )}

          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-xs font-medium text-rose-800 dark:text-rose-300">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="exp-date"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Date
              </label>
              <input
                id="exp-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label
                htmlFor="exp-amount"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Amount ({trip.currency})
              </label>
              <input
                id="exp-amount"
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
          </div>

          <div>
            <label
              htmlFor="exp-desc"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Description{' '}
              <span className="font-normal text-slate-400 dark:text-slate-500">
                (Optional)
              </span>
            </label>
            <input
              ref={descriptionInputRef}
              id="exp-desc"
              type="text"
              autoComplete="off"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                receiptHint?.payeeName
                  ? `e.g., Paid to ${receiptHint.payeeName} — enter expense name`
                  : 'e.g., Highway Toll, Beach Shack Lunch'
              }
              className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 ${
                receiptHint?.status === 'ready' && !description.trim()
                  ? 'border-teal-600 dark:border-teal-400 ring-2 ring-teal-700/15 dark:ring-teal-400/20'
                  : 'border-slate-300 dark:border-white/[0.12]'
              }`}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="exp-cat"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Category
                </label>
                {trip.categories.length > 0 &&
                  trip.categories.length < MAX_SLOTS && (
                    <button
                      type="button"
                      onClick={() => {
                        setAddingCustomCat((prev) => !prev);
                        setCustomCatInput('');
                      }}
                      className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
                    >
                      {addingCustomCat ? 'Choose Existing' : '+ New Category'}
                    </button>
                  )}
              </div>

              {addingCustomCat || trip.categories.length === 0 ? (
                <div className="flex items-center gap-1.5">
                  <input
                    id="exp-cat"
                    type="text"
                    autoComplete="off"
                    autoFocus
                    value={customCatInput}
                    onChange={(e) => setCustomCatInput(e.target.value)}
                    placeholder="e.g., Travel, Stay, Food"
                    className="flex-1 min-w-0 min-h-[44px] px-3 py-2 rounded-xl border border-teal-600 dark:border-teal-400 bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
                  />
                  {onAddCategory && (
                    <button
                      type="button"
                      disabled={!customCatInput.trim()}
                      onClick={() => {
                        const clean = customCatInput.trim();
                        if (!clean) return;
                        onAddCategory(clean);
                        setCategory(clean);
                        setAddingCustomCat(false);
                        setCustomCatInput('');
                      }}
                      className="min-h-[44px] px-3 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-40 text-white text-xs font-semibold shrink-0"
                    >
                      Add
                    </button>
                  )}
                </div>
              ) : (
                <select
                  id="exp-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-white"
                >
                  {(category && !trip.categories.includes(category)
                    ? [category, ...trip.categories]
                    : trip.categories
                  ).map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <label
                htmlFor="exp-paidby"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Paid By
              </label>
              <select
                id="exp-paidby"
                value={paidBy}
                onChange={(e) => setPaidBy(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-white"
              >
                <option value="Common Pool">Common Pool</option>
                {trip.members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="exp-notes"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Notes / Bill Ref (Optional)
            </label>
            <input
              id="exp-notes"
              type="text"
              autoComplete="off"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Receipt #, remarks..."
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500"
            />
          </div>

          {/* Split Mode Segmented Toggle */}
          <div className="pt-2 border-t border-slate-200/80 dark:border-white/[0.08] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <Users className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                Split Method
              </span>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                {activeTotalHeads} participating heads
              </span>
            </div>

            <SlidingSegmentedControl
              ariaLabel="Split Method"
              equalWidth
              variant="sheet"
              value={isPartialSplit ? 'partial' : 'default'}
              onChange={(mode) => setIsPartialSplit(mode === 'partial')}
              buttonClassName="px-2"
              options={[
                { value: 'default', label: 'Split by Default Family Count' },
                { value: 'partial', label: 'Custom Partial Riders' },
              ]}
            />

            {isPartialSplit && (
              <div className="space-y-2.5 animate-panel-enter">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Locked to each family&apos;s headcount (0 to max)
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleSetAllPartial(true)}
                      className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline"
                    >
                      Defaults
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetAllPartial(false)}
                      className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:underline"
                    >
                      Zero All
                    </button>
                  </div>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-white/[0.06] border border-slate-200 dark:border-white/[0.08] rounded-xl overflow-hidden">
                  {trip.members.map((m) => {
                    const count = Math.min(m.defaultHeadcount, partialHeads[m.id] ?? 0);
                    const estShare =
                      activeTotalHeads > 0 && parsedNumericAmount > 0
                        ? parsedNumericAmount * (count / activeTotalHeads)
                        : 0;
                    return (
                      <div
                        key={m.id}
                        className="px-3 py-2 bg-white dark:bg-[#0E141E] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-950 dark:text-white truncate">
                            {m.name}
                          </p>
                          <p className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                            {count}/{m.defaultHeadcount} heads · Est:{' '}
                            {formatAmount(estShare, trip.currency)}
                          </p>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={count <= 0}
                            onClick={() =>
                              handlePartialDelta(m.id, m.defaultHeadcount, -1)
                            }
                            aria-label={`Decrease riders for ${m.name}`}
                            className="min-h-[40px] min-w-[40px] rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-[#192231] hover:bg-slate-100 dark:hover:bg-[#222D40] disabled:opacity-35 flex items-center justify-center text-slate-700 dark:text-slate-200"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="w-9 text-center text-sm font-bold font-display tabular-nums text-slate-950 dark:text-white">
                            {count}
                          </span>
                          <button
                            type="button"
                            disabled={count >= m.defaultHeadcount}
                            onClick={() =>
                              handlePartialDelta(m.id, m.defaultHeadcount, 1)
                            }
                            aria-label={`Increase riders for ${m.name}`}
                            className="min-h-[40px] min-w-[40px] rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-[#192231] hover:bg-slate-100 dark:hover:bg-[#222D40] disabled:opacity-35 flex items-center justify-center text-slate-700 dark:text-slate-200"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </form>
      </BottomSheet>
    </div>
  );
};
