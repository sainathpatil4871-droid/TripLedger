import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  Minus,
  Pencil,
  Phone,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  MAX_SLOTS,
  MemberSlot,
  TripAnalytics,
  TripExpense,
  TripState,
} from '../types/trip';
import {
  computeTripAnalytics,
  formatAmount,
  round2,
} from '../utils/calculations';
import { createId } from '../utils/storage';
import { isInrCurrency, isValidUpiId, normalizeUpiId } from '../utils/upi';
import { BottomSheet } from './BottomSheet';

interface LeadsManagerViewProps {
  trip: TripState;
  analytics: TripAnalytics;
  isOwner: boolean;
  onBack: () => void;
  onUpdateTrip: (updater: (prev: TripState) => TripState) => void;
  onAddLeadWithExpenses?: (
    member: MemberSlot,
    updatedExpenses: TripExpense[],
  ) => Promise<void>;
}

export const LeadsManagerView: React.FC<LeadsManagerViewProps> = ({
  trip,
  analytics,
  isOwner,
  onBack,
  onUpdateTrip,
  onAddLeadWithExpenses,
}) => {
  const showUpiFields = isInrCurrency(trip.currency);

  const [showAddForm, setShowAddForm] = useState(false);
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberPhone, setNewMemberPhone] = useState('');
  const [newMemberUpi, setNewMemberUpi] = useState('');
  const [underHeads, setUnderHeads] = useState(0);
  const [excludePreviousExpenses, setExcludePreviousExpenses] = useState(true);

  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [editingMemberName, setEditingMemberName] = useState('');
  const [editingPhoneMemberId, setEditingPhoneMemberId] = useState<string | null>(
    null,
  );
  const [editingPhoneValue, setEditingPhoneValue] = useState('');
  const [editingUpiMemberId, setEditingUpiMemberId] = useState<string | null>(
    null,
  );
  const [editingUpiValue, setEditingUpiValue] = useState('');

  const [pendingDeleteMember, setPendingDeleteMember] =
    useState<MemberSlot | null>(null);
  const [pendingMemberUpdate, setPendingMemberUpdate] = useState<
    | { type: 'add'; member: MemberSlot; excludePrevious: boolean }
    | { type: 'rename'; member: MemberSlot; nextName: string }
    | { type: 'headcount'; member: MemberSlot; nextHeadcount: number }
    | null
  >(null);

  const [memberNotice, setMemberNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const memberSummaryById = new Map(
    analytics.memberSummaries.map((ms) => [ms.member.id, ms] as const),
  );

  // Used only as a safety guard before deleting a lead with unsettled balances.
  // Never shown as a "Pending" status label on lead rows.
  const getMemberSettlementGuard = (
    memberId: string,
    targetAnalytics: TripAnalytics = analytics,
  ) => {
    const ms =
      targetAnalytics === analytics
        ? memberSummaryById.get(memberId)
        : targetAnalytics.memberSummaries.find((s) => s.member.id === memberId);
    const roundedRemaining = ms ? round2(ms.remainingBalance) : 0;
    const hasOpenTransfer = targetAnalytics.pendingTransfers.some(
      (t) => t.fromId === memberId || t.toId === memberId,
    );
    const isUnsettled =
      Math.abs(roundedRemaining) > 0 ||
      (ms !== undefined && ms.liveStatusType !== 'settled') ||
      hasOpenTransfer;
    return { ms, isUnsettled };
  };

  const handleAddMember = () => {
    const clean = newMemberName.trim();
    if (!clean) {
      setMemberNotice({ type: 'error', text: 'Enter a lead name first.' });
      return;
    }
    if (trip.members.length >= MAX_SLOTS) {
      setMemberNotice({
        type: 'error',
        text: `Maximum ${MAX_SLOTS} member slots allowed.`,
      });
      return;
    }
    if (trip.members.some((m) => m.name.toLowerCase() === clean.toLowerCase())) {
      setMemberNotice({
        type: 'error',
        text: `Lead "${clean}" already exists.`,
      });
      return;
    }
    const cleanPhone = newMemberPhone.trim().slice(0, 24);
    const cleanUpi = normalizeUpiId(newMemberUpi);
    if (showUpiFields && cleanUpi && !isValidUpiId(cleanUpi)) {
      setMemberNotice({
        type: 'error',
        text: 'Invalid UPI ID format. Leave it blank or enter like name@okaxis.',
      });
      return;
    }

    const added: MemberSlot = {
      id: createId('mem'),
      name: clean,
      defaultHeadcount: 1 + Math.max(0, underHeads),
      ...(cleanPhone ? { phone: cleanPhone } : {}),
      ...(showUpiFields && cleanUpi
        ? { upiId: cleanUpi, upiVerified: true }
        : {}),
    };
    setMemberNotice(null);
    setPendingMemberUpdate({
      type: 'add',
      member: added,
      excludePrevious: trip.expenses.length > 0 && excludePreviousExpenses,
    });
  };

  const handleSaveMemberName = (member: MemberSlot) => {
    const clean = editingMemberName.trim();
    if (!clean) return;
    if (clean === member.name) {
      setEditingMemberId(null);
      return;
    }
    if (
      trip.members.some(
        (m) => m.id !== member.id && m.name.toLowerCase() === clean.toLowerCase(),
      )
    ) {
      setMemberNotice({
        type: 'error',
        text: `Lead "${clean}" already exists.`,
      });
      return;
    }
    setMemberNotice(null);
    setPendingMemberUpdate({
      type: 'rename',
      member,
      nextName: clean,
    });
  };

  const handleMemberHeadDelta = (member: MemberSlot, delta: number) => {
    const nextHeadcount = Math.max(
      1,
      Math.min(30, member.defaultHeadcount + delta),
    );
    if (nextHeadcount === member.defaultHeadcount) return;
    setMemberNotice(null);
    setPendingMemberUpdate({
      type: 'headcount',
      member,
      nextHeadcount,
    });
  };

  const handleSaveMemberPhone = (member: MemberSlot) => {
    const clean = editingPhoneValue.trim().slice(0, 24);
    onUpdateTrip((prev) => ({
      ...prev,
      members: prev.members.map((m) => {
        if (m.id !== member.id) return m;
        if (!clean) {
          const { phone: _p, ...rest } = m;
          return rest;
        }
        return { ...m, phone: clean };
      }),
    }));
    setEditingPhoneMemberId(null);
    setMemberNotice({
      type: 'success',
      text: clean
        ? `Saved phone number for ${member.name}.`
        : `Cleared phone number for ${member.name}.`,
    });
  };

  const handleSaveMemberUpi = (member: MemberSlot) => {
    const clean = normalizeUpiId(editingUpiValue);
    if (clean && !isValidUpiId(clean)) {
      setMemberNotice({
        type: 'error',
        text: 'Invalid UPI ID format (example: name@okaxis or 9876543210@ybl).',
      });
      return;
    }
    onUpdateTrip((prev) => ({
      ...prev,
      members: prev.members.map((m) => {
        if (m.id !== member.id) return m;
        if (!clean) {
          const { upiId: _u, upiVerified: _v, ...rest } = m;
          return rest;
        }
        return { ...m, upiId: clean, upiVerified: true };
      }),
    }));
    setEditingUpiMemberId(null);
    setMemberNotice({
      type: 'success',
      text: clean
        ? `Saved optional UPI ID for ${member.name}.`
        : `Cleared UPI ID for ${member.name}.`,
    });
  };

  const confirmMemberUpdate = () => {
    if (!pendingMemberUpdate) return;
    const action = pendingMemberUpdate;
    setPendingMemberUpdate(null);

    if (action.type === 'add') {
      if (trip.members.length >= MAX_SLOTS) return;

      const updatedExpenses: TripExpense[] =
        action.excludePrevious && trip.expenses.length > 0
          ? trip.expenses.map((exp) => {
              const nextPartial: Record<string, number | null> = {};
              for (const m of trip.members) {
                if (exp.isPartialSplit) {
                  const custom = exp.partialHeads[m.id];
                  nextPartial[m.id] =
                    custom !== null &&
                    custom !== undefined &&
                    !Number.isNaN(custom)
                      ? Math.max(0, custom)
                      : m.defaultHeadcount;
                } else {
                  nextPartial[m.id] = m.defaultHeadcount;
                }
              }
              nextPartial[action.member.id] = 0;
              return {
                ...exp,
                isPartialSplit: true,
                partialHeads: nextPartial,
              };
            })
          : [];

      if (updatedExpenses.length > 0 && onAddLeadWithExpenses) {
        void onAddLeadWithExpenses(action.member, updatedExpenses).catch(
          (err) => {
            setMemberNotice({
              type: 'error',
              text:
                err instanceof Error
                  ? err.message
                  : 'Lead added, but failed to lock previous expenses.',
            });
          },
        );
      } else {
        onUpdateTrip((prev) => {
          const nextMembers = [...prev.members, action.member];
          if (!action.excludePrevious || prev.expenses.length === 0) {
            return { ...prev, members: nextMembers };
          }
          return {
            ...prev,
            members: nextMembers,
            expenses: prev.expenses.map((exp) => {
              const nextPartial: Record<string, number | null> = {};
              for (const m of prev.members) {
                if (exp.isPartialSplit) {
                  const custom = exp.partialHeads[m.id];
                  nextPartial[m.id] =
                    custom !== null &&
                    custom !== undefined &&
                    !Number.isNaN(custom)
                      ? Math.max(0, custom)
                      : m.defaultHeadcount;
                } else {
                  nextPartial[m.id] = m.defaultHeadcount;
                }
              }
              nextPartial[action.member.id] = 0;
              return {
                ...exp,
                isPartialSplit: true,
                partialHeads: nextPartial,
              };
            }),
          };
        });
      }

      setNewMemberName('');
      setNewMemberPhone('');
      setNewMemberUpi('');
      setUnderHeads(0);
      setExcludePreviousExpenses(true);
      setShowAddForm(false);
      setMemberNotice({
        type: 'success',
        text: action.excludePrevious
          ? `Added "${action.member.name}" (${action.member.defaultHeadcount} ${
              action.member.defaultHeadcount === 1 ? 'head' : 'heads'
            }). Previous ${trip.expenses.length} ${
              trip.expenses.length === 1 ? 'expense was' : 'expenses were'
            } kept unchanged.`
          : `Added "${action.member.name}" (${action.member.defaultHeadcount} ${
              action.member.defaultHeadcount === 1 ? 'head' : 'heads'
            }) and recalculated splits.`,
      });
      return;
    }

    if (action.type === 'rename') {
      onUpdateTrip((prev) => ({
        ...prev,
        members: prev.members.map((m) =>
          m.id === action.member.id ? { ...m, name: action.nextName } : m,
        ),
      }));
      setEditingMemberId(null);
      setMemberNotice({
        type: 'success',
        text: `Renamed "${action.member.name}" to "${action.nextName}".`,
      });
      return;
    }

    if (action.type === 'headcount') {
      onUpdateTrip((prev) => ({
        ...prev,
        members: prev.members.map((m) =>
          m.id === action.member.id
            ? { ...m, defaultHeadcount: action.nextHeadcount }
            : m,
        ),
      }));
      setMemberNotice({
        type: 'success',
        text: `Updated "${action.member.name}" headcount to ${action.nextHeadcount}.`,
      });
    }
  };

  const requestDeleteMember = (member: MemberSlot) => {
    if (trip.members.length <= 1) {
      setMemberNotice({
        type: 'error',
        text: 'At least one active lead is required.',
      });
      return;
    }
    const { ms, isUnsettled } = getMemberSettlementGuard(member.id);
    if (isUnsettled) {
      const msg =
        ms?.liveStatusType === 'due'
          ? `Cannot delete "${member.name}" — unsettled payment due (${formatAmount(Math.abs(ms.remainingBalance), trip.currency)}). Settle their balance first.`
          : ms?.liveStatusType === 'receive'
            ? `Cannot delete "${member.name}" — unsettled refund to receive (${formatAmount(Math.abs(ms.remainingBalance), trip.currency)}). Settle their balance first.`
            : `Cannot delete "${member.name}" — settle all open transfers first.`;
      setMemberNotice({ type: 'error', text: msg });
      return;
    }
    setPendingDeleteMember(member);
  };

  const confirmDeleteMember = () => {
    if (!pendingDeleteMember) return;
    const id = pendingDeleteMember.id;
    const deletedName = pendingDeleteMember.name;
    setPendingDeleteMember(null);

    if (trip.members.length <= 1) return;
    if (getMemberSettlementGuard(id).isUnsettled) return;

    onUpdateTrip((prev) => {
      if (prev.members.length <= 1) return prev;
      if (getMemberSettlementGuard(id, computeTripAnalytics(prev)).isUnsettled) {
        return prev;
      }
      return {
        ...prev,
        members: prev.members.filter((m) => m.id !== id),
        poolDeposits: prev.poolDeposits.filter((d) => d.memberId !== id),
        expenses: prev.expenses.map((exp) => {
          const nextPartial = { ...exp.partialHeads };
          delete nextPartial[id];
          return {
            ...exp,
            paidBy: exp.paidBy === id ? 'Common Pool' : exp.paidBy,
            partialHeads: nextPartial,
          };
        }),
        settledTransfers: prev.settledTransfers.filter(
          (s) => s.fromId !== id && s.toId !== id,
        ),
      };
    });

    setMemberNotice({
      type: 'success',
      text: `Deleted "${deletedName}" and recalculated balances.`,
    });
  };

  const phoneAddedCount = trip.members.filter((m) => Boolean(m.phone)).length;
  const upiAddedCount = trip.members.filter((m) => Boolean(m.upiId)).length;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Page Header */}
      <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-3.5 sm:p-5 space-y-3 sm:space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:text-teal-800 dark:hover:text-teal-300"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Back to Settings</span>
        </button>

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 sm:gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-teal-50 dark:bg-teal-500/15 border border-teal-200/70 dark:border-teal-400/20 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
              <Users className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-xl font-bold text-slate-950 dark:text-white leading-tight">
                Leads &amp; People Under Lead
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                {trip.tripName} ·{' '}
                {isOwner
                  ? `Manage names, headcounts, phone numbers${showUpiFields ? ' & optional UPI IDs' : ''}`
                  : 'View-only — only the trip owner can edit leads'}
              </p>
            </div>
          </div>

          <span className="px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full text-[10px] sm:text-[11px] font-semibold tabular-nums border bg-slate-50 dark:bg-white/[0.06] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/[0.12] shrink-0">
            {trip.members.length}/{MAX_SLOTS}
          </span>
        </div>

        {/* Summary Strip */}
        <div
          className={`grid gap-2 ${
            showUpiFields ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'
          }`}
        >
          <div className="rounded-xl bg-teal-50/70 dark:bg-teal-500/10 border border-teal-200/70 dark:border-teal-400/20 px-3 py-2">
            <p className="text-[10px] font-medium text-teal-800 dark:text-teal-300">
              Leads
            </p>
            <p className="font-display text-lg font-bold tabular-nums text-teal-950 dark:text-teal-100 leading-tight mt-0.5">
              {trip.members.length}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-[#0E141E] border border-slate-200/80 dark:border-white/[0.08] px-3 py-2">
            <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
              Total heads
            </p>
            <p className="font-display text-lg font-bold tabular-nums text-slate-900 dark:text-white leading-tight mt-0.5">
              {analytics.defaultTotalTravellers}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-[#0E141E] border border-slate-200/80 dark:border-white/[0.08] px-3 py-2">
            <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
              Phone added
            </p>
            <p className="font-display text-lg font-bold tabular-nums text-slate-900 dark:text-white leading-tight mt-0.5">
              {phoneAddedCount}
            </p>
          </div>
          {showUpiFields && (
            <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200/70 dark:border-emerald-400/20 px-3 py-2">
              <p className="text-[10px] font-medium text-emerald-800 dark:text-emerald-300">
                UPI added
              </p>
              <p className="font-display text-lg font-bold tabular-nums text-emerald-950 dark:text-emerald-100 leading-tight mt-0.5">
                {upiAddedCount}
              </p>
            </div>
          )}
        </div>
      </div>

      {memberNotice && (
        <div
          className={`flex items-start gap-2.5 p-3 rounded-xl border text-xs font-medium animate-pop-in ${
            memberNotice.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-900 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-800 dark:text-rose-200'
          }`}
        >
          {memberNotice.type === 'success' ? (
            <Check className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{memberNotice.text}</span>
        </div>
      )}

      {/* Owner: Add New Lead Card */}
      {isOwner && (
        <section className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-3.5 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-xs sm:text-sm font-bold text-slate-950 dark:text-white">
                Add a Lead
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {trip.members.length >= MAX_SLOTS
                  ? `Reached maximum ${MAX_SLOTS} slots`
                  : `${MAX_SLOTS - trip.members.length} slots remaining`}
              </p>
            </div>
            <button
              type="button"
              disabled={trip.members.length >= MAX_SLOTS}
              onClick={() => setShowAddForm((prev) => !prev)}
              className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-40 ${
                showAddForm
                  ? 'border border-slate-200 dark:border-white/[0.12] bg-slate-50 dark:bg-[#192231] text-slate-700 dark:text-slate-200'
                  : 'bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white'
              }`}
            >
              {showAddForm ? (
                <span>Close</span>
              ) : (
                <>
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Add Lead</span>
                </>
              )}
            </button>
          </div>

          {showAddForm && (
            <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-[#0E141E] p-3 sm:p-3.5 space-y-2.5 sm:space-y-3">
              <input
                type="text"
                autoComplete="off"
                value={newMemberName}
                onChange={(e) => setNewMemberName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddMember();
                  }
                }}
                placeholder="Lead name (e.g., Suresh)"
                className="w-full min-h-[40px] sm:min-h-[44px] px-3 py-1.5 sm:py-2 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-white placeholder:text-slate-400"
              />

              <input
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={newMemberPhone}
                onChange={(e) => setNewMemberPhone(e.target.value)}
                placeholder="Optional phone number (e.g., 9876543210)"
                className="w-full min-h-[38px] sm:min-h-[40px] px-3 py-1.5 sm:py-2 rounded-xl border border-slate-200 dark:border-white/[0.10] bg-white dark:bg-[#0B0F17] text-xs text-slate-900 dark:text-white placeholder:text-slate-400"
              />

              {showUpiFields && (
                <input
                  type="text"
                  autoComplete="off"
                  value={newMemberUpi}
                  onChange={(e) => setNewMemberUpi(e.target.value)}
                  placeholder="Optional UPI ID (e.g., suresh@okaxis)"
                  className="w-full min-h-[38px] sm:min-h-[40px] px-3 py-1.5 sm:py-2 rounded-xl border border-slate-200 dark:border-white/[0.10] bg-white dark:bg-[#0B0F17] text-xs font-mono text-slate-900 dark:text-white placeholder:text-slate-400 placeholder:font-sans"
                />
              )}

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] sm:text-xs font-semibold text-slate-700 dark:text-slate-300">
                  People under lead
                </span>
                <span className="text-[11px] sm:text-xs font-semibold text-teal-800 dark:text-teal-400 tabular-nums">
                  {underHeads === 0
                    ? '1 Lead = 1 head'
                    : `1 + ${underHeads} = ${1 + underHeads} heads`}
                </span>
              </div>

              <div className="grid grid-cols-5 gap-1.5">
                {[0, 1, 2, 3, 4].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setUnderHeads(preset)}
                    className={`min-h-[36px] sm:min-h-[40px] px-1 rounded-lg sm:rounded-xl text-xs font-semibold border transition-colors ${
                      underHeads === preset
                        ? 'bg-teal-700 dark:bg-teal-600 text-white border-teal-700 dark:border-teal-500'
                        : 'bg-white dark:bg-[#192231] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/[0.08] hover:bg-slate-100'
                    }`}
                  >
                    {preset === 0 ? 'Solo' : `+${preset}`}
                  </button>
                ))}
              </div>

              {trip.expenses.length > 0 && (
                <label className="flex items-start gap-2.5 cursor-pointer select-none rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#0B0F17] p-3">
                  <input
                    type="checkbox"
                    checked={excludePreviousExpenses}
                    onChange={(e) => setExcludePreviousExpenses(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded accent-teal-700 dark:accent-teal-500 shrink-0"
                  />
                  <span className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 leading-snug">
                    <strong className="text-slate-900 dark:text-white">
                      Do not include in previous expenses ({trip.expenses.length})
                    </strong>
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Keeps past splits unchanged — only new expenses added from now on will include this lead.
                    </span>
                  </span>
                </label>
              )}

              <button
                type="button"
                onClick={handleAddMember}
                disabled={trip.members.length >= MAX_SLOTS}
                className="w-full min-h-[40px] sm:min-h-[44px] px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-[#1E293B] dark:hover:bg-[#28354A] disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <UserPlus className="w-4 h-4" />
                <span>
                  Add Lead ({1 + underHeads}{' '}
                  {1 + underHeads === 1 ? 'head' : 'heads'})
                </span>
              </button>
            </div>
          )}
        </section>
      )}

      {/* Full Editable Leads List */}
      <section className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-3.5 sm:p-5 space-y-3">
        <div>
          <h3 className="text-xs sm:text-sm font-bold text-slate-950 dark:text-white">
            All Leads ({trip.members.length})
          </h3>
          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
            {isOwner
              ? 'Tap a lead name or use the controls below to edit details.'
              : 'All registered family leads and headcounts for this trip.'}
          </p>
        </div>

        <ul className="space-y-2.5">
          {trip.members.map((m, idx) => {
            const under = Math.max(0, m.defaultHeadcount - 1);
            const { isUnsettled } = getMemberSettlementGuard(m.id);
            const deleteBlocked = isUnsettled || trip.members.length <= 1;

            return (
              <li
                key={m.id}
                className="rounded-xl bg-slate-50/80 dark:bg-[#0E141E] border border-slate-200/80 dark:border-white/[0.06] p-3 sm:p-3.5 space-y-2.5"
              >
                {/* Name & Headcount Row */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <span className="font-mono text-xs font-semibold text-slate-400 dark:text-slate-500 tabular-nums shrink-0 w-5 pt-0.5">
                      {String(idx + 1).padStart(2, '0')}
                    </span>

                    {editingMemberId === m.id && isOwner ? (
                      <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 flex-1 min-w-0">
                        <input
                          type="text"
                          autoComplete="off"
                          value={editingMemberName}
                          onChange={(e) => setEditingMemberName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveMemberName(m);
                            if (e.key === 'Escape') setEditingMemberId(null);
                          }}
                          autoFocus
                          className="flex-1 min-w-[140px] min-h-[36px] px-2.5 py-1 rounded-lg border border-teal-600 bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-white"
                        />
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleSaveMemberName(m)}
                            className="min-h-[36px] px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingMemberId(null)}
                            className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-[#192231] text-slate-600 dark:text-slate-300 text-xs font-semibold"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={!isOwner}
                        onClick={() => {
                          if (!isOwner) return;
                          setEditingMemberId(m.id);
                          setEditingMemberName(m.name);
                        }}
                        className="text-left min-w-0 group disabled:cursor-default"
                      >
                        <span className="inline-flex items-center gap-1.5 max-w-full">
                          <span className="text-sm font-semibold text-slate-950 dark:text-white truncate">
                            {m.name}
                          </span>
                          {isOwner && (
                            <Pencil className="w-3 h-3 text-slate-400 group-hover:text-teal-700 dark:group-hover:text-teal-400 shrink-0" />
                          )}
                        </span>
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                          {under === 0
                            ? 'Solo lead · 1 head'
                            : `1 lead + ${under} under = ${m.defaultHeadcount} heads`}
                        </span>
                      </button>
                    )}
                  </div>

                  {isOwner && (
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleMemberHeadDelta(m, -1)}
                        aria-label={`Decrease headcount for ${m.name}`}
                        className="min-h-[36px] min-w-[32px] flex items-center justify-center rounded-lg border border-slate-200/80 dark:border-white/[0.08] bg-white dark:bg-[#192231] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#222D40]"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-6 text-center text-xs font-bold font-display tabular-nums text-slate-950 dark:text-white">
                        {m.defaultHeadcount}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleMemberHeadDelta(m, 1)}
                        aria-label={`Increase headcount for ${m.name}`}
                        className="min-h-[36px] min-w-[32px] flex items-center justify-center rounded-lg border border-slate-200/80 dark:border-white/[0.08] bg-white dark:bg-[#192231] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#222D40]"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => requestDeleteMember(m)}
                        aria-disabled={deleteBlocked}
                        aria-label={`Remove ${m.name}`}
                        className={`min-h-[36px] min-w-[32px] ml-0.5 flex items-center justify-center rounded-lg ${
                          deleteBlocked
                            ? 'text-slate-300 dark:text-slate-600 cursor-not-allowed'
                            : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15'
                        }`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Phone & UPI Editable Rows */}
                <div className="pl-7 pt-2 border-t border-slate-200/60 dark:border-white/[0.06] space-y-2">
                  {/* Optional Phone Number Row */}
                  <div className="flex items-center justify-between gap-2">
                    {editingPhoneMemberId === m.id && isOwner ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          handleSaveMemberPhone(m);
                        }}
                        className="flex flex-col sm:flex-row gap-1.5 flex-1 min-w-0"
                      >
                        <input
                          type="tel"
                          inputMode="tel"
                          autoComplete="tel"
                          autoFocus
                          value={editingPhoneValue}
                          onChange={(e) => setEditingPhoneValue(e.target.value)}
                          placeholder="Optional phone (blank clears)"
                          className="flex-1 min-w-0 min-h-[36px] px-2.5 rounded-lg border border-teal-500 bg-white dark:bg-[#0B0F17] text-xs text-slate-900 dark:text-white"
                        />
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="submit"
                            className="flex-1 sm:flex-none min-h-[36px] px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingPhoneMemberId(null)}
                            className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-[#192231] text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5 truncate tabular-nums">
                          <Phone className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
                          {m.phone ? (
                            <span className="text-slate-800 dark:text-slate-200 font-medium">
                              {m.phone}
                            </span>
                          ) : (
                            <span>No phone (optional)</span>
                          )}
                        </span>
                        {isOwner && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPhoneMemberId(m.id);
                              setEditingPhoneValue(m.phone || '');
                            }}
                            className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline shrink-0"
                          >
                            {m.phone ? 'Edit Phone' : '+ Add Phone'}
                          </button>
                        )}
                      </>
                    )}
                  </div>

                  {/* Optional UPI ID Row (INR trips only) */}
                  {showUpiFields && (
                    <div className="flex items-center justify-between gap-2">
                      {editingUpiMemberId === m.id && isOwner ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            handleSaveMemberUpi(m);
                          }}
                          className="flex flex-col sm:flex-row gap-1.5 flex-1 min-w-0"
                        >
                          <input
                            type="text"
                            autoComplete="off"
                            autoFocus
                            value={editingUpiValue}
                            onChange={(e) => setEditingUpiValue(e.target.value)}
                            placeholder="name@okaxis (blank clears)"
                            className="flex-1 min-w-0 min-h-[36px] px-2.5 rounded-lg border border-teal-500 bg-white dark:bg-[#0B0F17] text-xs font-mono text-slate-900 dark:text-white placeholder:font-sans"
                          />
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="submit"
                              className="flex-1 sm:flex-none min-h-[36px] px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingUpiMemberId(null)}
                              className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-[#192231] text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      ) : (
                        <>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5 truncate">
                            <ShieldCheck
                              className={`w-3.5 h-3.5 shrink-0 ${
                                m.upiId
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-slate-400 dark:text-slate-500'
                              }`}
                            />
                            {m.upiId ? (
                              <span className="font-mono text-slate-800 dark:text-slate-200 truncate">
                                {m.upiId}
                              </span>
                            ) : (
                              <span>No UPI ID (optional)</span>
                            )}
                          </span>
                          {isOwner && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingUpiMemberId(m.id);
                                setEditingUpiValue(m.upiId || '');
                              }}
                              className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline shrink-0"
                            >
                              {m.upiId ? 'Edit UPI' : '+ Add UPI'}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Warning Confirmation Sheet for Deleting a Lead */}
      <BottomSheet
        open={Boolean(pendingDeleteMember)}
        onClose={() => setPendingDeleteMember(null)}
        title="Warning: Delete Lead?"
        subtitle={
          pendingDeleteMember
            ? `${pendingDeleteMember.name} · ${pendingDeleteMember.defaultHeadcount} heads`
            : ''
        }
        footer={
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setPendingDeleteMember(null)}
              className="flex-1 min-h-[48px] rounded-xl border border-slate-300 dark:border-white/[0.10] bg-white dark:bg-[#192231] text-slate-800 dark:text-slate-200 text-xs sm:text-sm font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={confirmDeleteMember}
              className="flex-1 min-h-[48px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-semibold"
            >
              Yes, Delete Lead
            </button>
          </div>
        }
      >
        {pendingDeleteMember && (
          <div className="rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 p-4 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <p className="text-xs text-rose-900 dark:text-rose-200 leading-relaxed">
              Removing <strong>{pendingDeleteMember.name}</strong> removes their pool deposits, reassigns their direct expenses to Common Pool, and recalculates everyone&apos;s balance.
            </p>
          </div>
        )}
      </BottomSheet>

      {/* Confirmation Sheet for Updating / Adding a Lead */}
      <BottomSheet
        open={Boolean(pendingMemberUpdate)}
        onClose={() => setPendingMemberUpdate(null)}
        title={
          pendingMemberUpdate?.type === 'add'
            ? 'Confirm Add Lead'
            : pendingMemberUpdate?.type === 'rename'
              ? 'Confirm Update Lead Name'
              : 'Confirm Update Headcount'
        }
        subtitle={pendingMemberUpdate ? pendingMemberUpdate.member.name : ''}
        footer={
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setPendingMemberUpdate(null)}
              className="flex-1 min-h-[48px] rounded-xl border border-slate-300 dark:border-white/[0.10] bg-white dark:bg-[#192231] text-slate-800 dark:text-slate-200 text-xs sm:text-sm font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={confirmMemberUpdate}
              className="flex-1 min-h-[48px] rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold"
            >
              {pendingMemberUpdate?.type === 'add' ? 'Yes, Add Lead' : 'Yes, Update'}
            </button>
          </div>
        }
      >
        {pendingMemberUpdate && (
          <div className="space-y-3">
            <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 p-4 flex items-start gap-3">
              <Users className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <p className="text-xs text-amber-950 dark:text-amber-200 leading-relaxed">
                {pendingMemberUpdate.type === 'add'
                  ? pendingMemberUpdate.excludePrevious
                    ? `Add ${pendingMemberUpdate.member.name} (${pendingMemberUpdate.member.defaultHeadcount} heads) without changing the ${trip.expenses.length} previous expense(s)? Only new expenses will split with them.`
                    : `Add ${pendingMemberUpdate.member.name} (${pendingMemberUpdate.member.defaultHeadcount} heads) and recalculate all Full Group splits?`
                  : pendingMemberUpdate.type === 'rename'
                    ? `Rename "${pendingMemberUpdate.member.name}" to "${pendingMemberUpdate.nextName}" across this trip?`
                    : `Update ${pendingMemberUpdate.member.name}'s headcount from ${pendingMemberUpdate.member.defaultHeadcount} to ${pendingMemberUpdate.nextHeadcount}?`}
              </p>
            </div>

            {pendingMemberUpdate.type === 'add' && trip.expenses.length > 0 && (
              <label className="flex items-start gap-2.5 cursor-pointer select-none rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-[#0E141E] p-3">
                <input
                  type="checkbox"
                  checked={pendingMemberUpdate.excludePrevious}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setExcludePreviousExpenses(checked);
                    setPendingMemberUpdate((prev) =>
                      prev && prev.type === 'add'
                        ? { ...prev, excludePrevious: checked }
                        : prev,
                    );
                  }}
                  className="mt-0.5 w-4 h-4 rounded accent-teal-700 dark:accent-teal-500 shrink-0"
                />
                <span className="text-xs text-slate-700 dark:text-slate-300 leading-snug">
                  <strong>Exclude from previous expenses</strong> (leave past splits untouched)
                </span>
              </label>
            )}
          </div>
        )}
      </BottomSheet>
    </div>
  );
};
