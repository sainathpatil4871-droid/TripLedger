import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Cloud,
  CloudOff,
  Download,
  FileSpreadsheet,
  FolderOpen,
  HelpCircle,
  Loader2,
  LogOut,
  MessageSquarePlus,
  Minus,
  Moon,
  Plus,
  Share2,
  ShieldCheck,
  Sun,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  CloudSyncStatus,
  CURRENCY_OPTIONS,
  DEFAULT_CATEGORIES,
  MAX_CATEGORIES,
  MAX_SLOTS,
  MemberSlot,
  TripAnalytics,
  TripState,
} from '../types/trip';
import {
  computeTripAnalytics,
  formatAmount,
  round2,
} from '../utils/calculations';
import {
  formatGoogleAuthError,
  GoogleSessionSnapshot,
} from '../utils/googleAuth';
import { createKonkanSampleTrip } from '../utils/sampleKonkanTrip';
import { shareTripLedgerSite } from '../utils/shareSiteLink';
import { createId } from '../utils/storage';
import { ThemeMode } from '../utils/theme';
import { isInrCurrency, isValidUpiId, normalizeUpiId } from '../utils/upi';
import { BottomSheet } from './BottomSheet';
import { GoogleSignInButton } from './GoogleSignInButton';
import { LobbyAdminPanel } from './LobbyAdminPanel';
import { LobbyVisitorsView } from './LobbyVisitorsView';
import { SlidingSegmentedControl } from './SlidingSegmentedControl';

interface SettingsSyncTabProps {
  trip: TripState;
  analytics: TripAnalytics;
  theme: ThemeMode;
  googleSession: GoogleSessionSnapshot;
  syncStatus: CloudSyncStatus;
  onGoogleSignIn: () => Promise<void>;
  onGoogleSignOut: () => Promise<void>;
  onPublishToCloud: () => Promise<void>;
  onToggleShowUpiInLobby?: (show: boolean) => Promise<void>;
  onToggleTheme: (nextTheme?: ThemeMode) => void;
  onUpdateTrip: (updater: (prev: TripState) => TripState) => void;
  onReplaceTrip: (next: TripState) => void;
  onBackToAllTrips: () => void;
  onDeleteTrip: () => Promise<void> | void;
  onOpenHelp: () => void;
}

export const SettingsSyncTab: React.FC<SettingsSyncTabProps> = ({
  trip,
  analytics,
  theme,
  googleSession,
  syncStatus,
  onGoogleSignIn,
  onGoogleSignOut,
  onPublishToCloud,
  onToggleShowUpiInLobby,
  onToggleTheme,
  onUpdateTrip,
  onReplaceTrip,
  onBackToAllTrips,
  onDeleteTrip,
  onOpenHelp,
}) => {
  const isCloudTrip = Boolean(trip.cloud);
  const isOwner = !isCloudTrip || trip.cloud?.role === 'owner';
  const showUpiFields = isInrCurrency(trip.currency);

  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberPhone, setNewMemberPhone] = useState('');
  const [newMemberUpi, setNewMemberUpi] = useState('');
  const [underHeads, setUnderHeads] = useState(0);
  const [newCategory, setNewCategory] = useState('');
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [editingMemberName, setEditingMemberName] = useState('');
  const [editingPhoneMemberId, setEditingPhoneMemberId] = useState<string | null>(null);
  const [editingPhoneValue, setEditingPhoneValue] = useState('');
  const [editingUpiMemberId, setEditingUpiMemberId] = useState<string | null>(null);
  const [editingUpiValue, setEditingUpiValue] = useState('');
  const [editingCatIndex, setEditingCatIndex] = useState<number | null>(null);
  const [editingCatName, setEditingCatName] = useState('');
  const [confirmClearCategories, setConfirmClearCategories] = useState(false);
  const [showDeleteWarning, setShowDeleteWarning] = useState(false);
  const [showVisitorsPage, setShowVisitorsPage] = useState(false);
  const [deletingTrip, setDeletingTrip] = useState(false);
  const [deleteTripError, setDeleteTripError] = useState('');
  const [pendingDeleteMember, setPendingDeleteMember] =
    useState<MemberSlot | null>(null);
  const [pendingMemberUpdate, setPendingMemberUpdate] = useState<
    | { type: 'add'; member: MemberSlot }
    | { type: 'rename'; member: MemberSlot; nextName: string }
    | { type: 'headcount'; member: MemberSlot; nextHeadcount: number }
    | null
  >(null);

  const [statusNotice, setStatusNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [memberNotice, setMemberNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [categoryNotice, setCategoryNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [busyExcel, setBusyExcel] = useState(false);
  const [busyCloud, setBusyCloud] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const expenseCountByCategory = new Map<string, number>();
  for (const exp of trip.expenses) {
    expenseCountByCategory.set(
      exp.category,
      (expenseCountByCategory.get(exp.category) ?? 0) + 1,
    );
  }

  const memberSummaryById = new Map(
    analytics.memberSummaries.map((ms) => [ms.member.id, ms] as const),
  );

  const getMemberPendingInfo = (
    memberId: string,
    targetAnalytics: TripAnalytics = analytics,
  ) => {
    const ms =
      targetAnalytics === analytics
        ? memberSummaryById.get(memberId)
        : targetAnalytics.memberSummaries.find((s) => s.member.id === memberId);
    const roundedRemaining = ms ? round2(ms.remainingBalance) : 0;
    const hasPendingTransfer = targetAnalytics.pendingTransfers.some(
      (t) => t.fromId === memberId || t.toId === memberId,
    );
    const hasPending =
      Math.abs(roundedRemaining) > 0 ||
      (ms !== undefined && ms.liveStatusType !== 'settled') ||
      hasPendingTransfer;
    return { ms, roundedRemaining, hasPending };
  };

  const handleDownloadOrShare = async (mode: 'download' | 'share') => {
    setBusyExcel(true);
    setStatusNotice(null);
    try {
      const { exportTripExcel } = await import('../utils/excelWorkbook');
      const outcome = await exportTripExcel(trip, mode);
      setStatusNotice({
        type: 'success',
        text:
          outcome === 'shared'
            ? '5-tab Excel workbook shared.'
            : '5-tab Excel workbook downloaded (.xlsx).',
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        setStatusNotice(null);
      } else {
        setStatusNotice({
          type: 'error',
          text:
            err instanceof Error
              ? err.message
              : 'Could not generate Excel workbook.',
        });
      }
    } finally {
      setBusyExcel(false);
    }
  };

  const handleShareSiteInvite = async () => {
    setStatusNotice(null);
    try {
      const outcome = await shareTripLedgerSite();
      setStatusNotice({
        type: 'success',
        text:
          outcome === 'shared'
            ? 'Formatted TripLedger invitation shared.'
            : 'Formatted TripLedger invitation & link copied to clipboard.',
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        setStatusNotice(null);
      } else {
        setStatusNotice({
          type: 'error',
          text: 'Could not copy or share the TripLedger invite link.',
        });
      }
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusyExcel(true);
    setStatusNotice(null);
    try {
      const { importTripFromExcel } = await import('../utils/excelWorkbook');
      const imported = await importTripFromExcel(file);
      onReplaceTrip(imported);
      setStatusNotice({
        type: 'success',
        text: `Imported "${imported.tripName}" (${imported.members.length} leads, ${imported.expenses.length} expenses).`,
      });
    } catch (err) {
      setStatusNotice({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Failed to parse Excel file.',
      });
    } finally {
      setBusyExcel(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAddMember = () => {
    const clean = newMemberName.trim();
    if (!clean) return;
    if (trip.members.length >= MAX_SLOTS) {
      const msg = `Maximum ${MAX_SLOTS} member slots allowed.`;
      setMemberNotice({ type: 'error', text: msg });
      return;
    }
    if (trip.members.some((m) => m.name.toLowerCase() === clean.toLowerCase())) {
      setMemberNotice({ type: 'error', text: `Member "${clean}" already exists.` });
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
    setPendingMemberUpdate({ type: 'add', member: added });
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

  const applyMemberUpiUpdate = (
    member: MemberSlot,
    rawUpi: string,
  ): { ok: boolean; message: string } => {
    const clean = normalizeUpiId(rawUpi);
    if (clean && !isValidUpiId(clean)) {
      return {
        ok: false,
        message: 'Invalid UPI ID format (example: name@okaxis or 9876543210@ybl).',
      };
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
    return {
      ok: true,
      message: clean
        ? `Saved optional UPI ID for ${member.name}.`
        : `Cleared UPI ID for ${member.name}.`,
    };
  };

  const handleSaveMemberUpi = (member: MemberSlot) => {
    const result = applyMemberUpiUpdate(member, editingUpiValue);
    if (result.ok) {
      setEditingUpiMemberId(null);
    }
    setMemberNotice({
      type: result.ok ? 'success' : 'error',
      text: result.message,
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
      setMemberNotice({ type: 'error', text: `Member "${clean}" already exists.` });
      return;
    }
    setMemberNotice(null);
    setPendingMemberUpdate({
      type: 'rename',
      member,
      nextName: clean,
    });
  };

  const confirmMemberUpdate = () => {
    if (!pendingMemberUpdate) return;
    const action = pendingMemberUpdate;
    setPendingMemberUpdate(null);

    if (action.type === 'add') {
      if (trip.members.length >= MAX_SLOTS) return;
      onUpdateTrip((prev) => ({
        ...prev,
        members: [...prev.members, action.member],
      }));
      setNewMemberName('');
      setNewMemberPhone('');
      setNewMemberUpi('');
      setUnderHeads(0);
      setMemberNotice({
        type: 'success',
        text: `Added "${action.member.name}" (${action.member.defaultHeadcount} ${
          action.member.defaultHeadcount === 1 ? 'head' : 'heads'
        }).`,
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
      setMemberNotice({ type: 'error', text: 'At least one active member is required.' });
      return;
    }
    const { ms, hasPending } = getMemberPendingInfo(member.id);
    if (hasPending) {
      const msg =
        ms?.liveStatusType === 'due'
          ? `Cannot delete "${member.name}" — pending payment due (${formatAmount(Math.abs(ms.remainingBalance), trip.currency)}). Settle their balance first.`
          : ms?.liveStatusType === 'receive'
            ? `Cannot delete "${member.name}" — pending refund to receive (${formatAmount(Math.abs(ms.remainingBalance), trip.currency)}). Settle their balance first.`
            : `Cannot delete "${member.name}" — settle all pending transfers first.`;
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
    const { hasPending } = getMemberPendingInfo(id);
    if (hasPending) return;

    onUpdateTrip((prev) => {
      if (prev.members.length <= 1) return prev;
      if (getMemberPendingInfo(id, computeTripAnalytics(prev)).hasPending) {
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

  const handleAddCategory = () => {
    const clean = newCategory.trim();
    if (!clean) return;
    if (trip.categories.length >= MAX_CATEGORIES) {
      setCategoryNotice({
        type: 'error',
        text: `Maximum ${MAX_CATEGORIES} categories allowed.`,
      });
      return;
    }
    if (trip.categories.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      setCategoryNotice({
        type: 'error',
        text: `Category "${clean}" already exists.`,
      });
      return;
    }
    onUpdateTrip((prev) => ({
      ...prev,
      categories: [...prev.categories, clean],
    }));
    setNewCategory('');
    setCategoryNotice(null);
  };

  const handleSaveCategoryName = (index: number) => {
    const clean = editingCatName.trim();
    const oldName = trip.categories[index];
    if (!clean || !oldName) return;
    onUpdateTrip((prev) => ({
      ...prev,
      categories: prev.categories.map((c, i) => (i === index ? clean : c)),
      expenses: prev.expenses.map((exp) =>
        exp.category === oldName ? { ...exp, category: clean } : exp,
      ),
    }));
    setEditingCatIndex(null);
    setCategoryNotice(null);
  };

  const handleDeleteCategory = (index: number) => {
    const removed = trip.categories[index];
    if (removed === undefined) return;
    const txCount = expenseCountByCategory.get(removed) ?? 0;
    if (txCount > 0) {
      setCategoryNotice({
        type: 'error',
        text: `Cannot delete "${removed}" — ${txCount} expense(s) use this category.`,
      });
      return;
    }
    onUpdateTrip((prev) => ({
      ...prev,
      categories: prev.categories.filter((_, i) => i !== index),
    }));
    setConfirmClearCategories(false);
    setEditingCatIndex(null);
    setCategoryNotice(null);
  };

  const handleClearAllCategories = () => {
    const usedCategories = trip.categories.filter(
      (cat) => (expenseCountByCategory.get(cat) ?? 0) > 0,
    );
    const unusedCount = trip.categories.length - usedCategories.length;
    if (unusedCount === 0) {
      setCategoryNotice({
        type: 'error',
        text: 'Every category has recorded expenses.',
      });
      setConfirmClearCategories(false);
      return;
    }
    onUpdateTrip((prev) => ({
      ...prev,
      categories: prev.categories.filter((cat) =>
        prev.expenses.some((exp) => exp.category === cat),
      ),
    }));
    setConfirmClearCategories(false);
    setEditingCatIndex(null);
    setCategoryNotice({
      type: 'success',
      text: `Cleared ${unusedCount} unused ${unusedCount === 1 ? 'category' : 'categories'}.`,
    });
  };

  const missingGeneralCategories = DEFAULT_CATEGORIES.filter(
    (dc) => !trip.categories.some((tc) => tc.toLowerCase() === dc.toLowerCase()),
  );

  const handleAddGeneralDefaults = () => {
    const available = Math.max(0, MAX_CATEGORIES - trip.categories.length);
    if (available === 0 || missingGeneralCategories.length === 0) return;
    const toAdd = missingGeneralCategories.slice(0, available);
    onUpdateTrip((prev) => ({
      ...prev,
      categories: [...prev.categories, ...toAdd],
    }));
    setCategoryNotice({
      type: 'success',
      text: `Added ${toAdd.length} general categories.`,
    });
  };

  const renderSyncBadge = () => {
    if (!isCloudTrip) {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-100 dark:bg-white/[0.06] text-[10px] sm:text-[11px] font-semibold text-slate-600 dark:text-slate-300 shrink-0">
          Local Only
        </span>
      );
    }
    if (syncStatus.state === 'syncing') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 dark:bg-sky-500/15 border border-sky-200 dark:border-sky-400/30 text-[10px] sm:text-[11px] font-semibold text-sky-800 dark:text-sky-300 shrink-0">
          <Loader2 className="w-3 h-3 animate-spin" />
          <span>Syncing...</span>
        </span>
      );
    }
    if (syncStatus.state === 'offline') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-400/30 text-[10px] sm:text-[11px] font-semibold text-amber-800 dark:text-amber-300 shrink-0">
          <CloudOff className="w-3 h-3" />
          <span>Offline</span>
        </span>
      );
    }
    if (syncStatus.state === 'error') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-400/30 text-[10px] sm:text-[11px] font-semibold text-rose-800 dark:text-rose-300 shrink-0">
          <AlertTriangle className="w-3 h-3" />
          <span>Sync Issue</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-400/25 text-[10px] sm:text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 shrink-0">
        <CheckCircle2 className="w-3 h-3" />
        <span>Cloud Live</span>
      </span>
    );
  };

  if (showVisitorsPage && isCloudTrip && googleSession.user && isOwner) {
    return (
      <LobbyVisitorsView
        trip={trip}
        currentUserId={googleSession.user.uid}
        onBack={() => setShowVisitorsPage(false)}
        onTripMembersUpdated={(nextMembers) =>
          onUpdateTrip((prev) => ({ ...prev, members: nextMembers }))
        }
        onSaveMemberUpi={applyMemberUpiUpdate}
      />
    );
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      {statusNotice && (
        <div
          className={`flex items-start gap-2.5 p-3.5 rounded-xl border text-xs font-medium animate-pop-in ${
            statusNotice.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-900 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-800 dark:text-rose-200'
          }`}
        >
          {statusNotice.type === 'success' ? (
            <Check className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{statusNotice.text}</span>
        </div>
      )}

      {/* Cloud Sync & Live Trip Lobby Card */}
      <section className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-3.5 sm:p-6 space-y-3 sm:space-y-4">
        <div className="flex items-start justify-between gap-2.5 sm:gap-3">
          <div className="flex items-start gap-2.5 sm:gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-teal-50 dark:bg-teal-500/15 border border-teal-200/70 dark:border-teal-400/20 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
              {isCloudTrip ? (
                <Cloud className="w-4 h-4 sm:w-5 sm:h-5" />
              ) : (
                <CloudOff className="w-4 h-4 sm:w-5 sm:h-5" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                <h2 className="font-display text-sm sm:text-lg font-bold text-slate-950 dark:text-white leading-tight">
                  <span className="sm:hidden">Cloud &amp; Lobby</span>
                  <span className="hidden sm:inline">Cloud Sync &amp; Live Trip Lobby</span>
                </h2>
                {renderSyncBadge()}
              </div>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug sm:leading-relaxed">
                {isCloudTrip
                  ? `Synced live · Role: ${
                      trip.cloud?.role === 'owner' ? 'Owner' : 'Co-Editor'
                    }`
                  : 'Keep offline on this device, or sync to share a read-only Live Lobby.'}
              </p>
            </div>
          </div>

          {googleSession.user && (
            <button
              type="button"
              onClick={onGoogleSignOut}
              className="min-h-[32px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-lg sm:rounded-xl border border-slate-200 dark:border-white/[0.10] bg-white dark:bg-[#192231] hover:bg-rose-50 dark:hover:bg-rose-500/15 text-slate-600 dark:text-slate-300 hover:text-rose-700 dark:hover:text-rose-300 text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1 sm:gap-1.5 shrink-0 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Sign Out</span>
              <span className="sm:hidden">Out</span>
            </button>
          )}
        </div>

        {isCloudTrip && googleSession.user ? (
          <LobbyAdminPanel
            trip={trip}
            currentUserId={googleSession.user.uid}
            onTripMembersUpdated={(nextMembers) =>
              onUpdateTrip((prev) => ({ ...prev, members: nextMembers }))
            }
            onOpenVisitors={() => setShowVisitorsPage(true)}
            onNotify={setStatusNotice}
            extraMoreOptions={
              isOwner && showUpiFields ? (
                <label className="flex items-start gap-2 sm:gap-2.5 cursor-pointer select-none rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-[#0E141E] p-3">
                  <input
                    type="checkbox"
                    checked={trip.cloud?.showUpiInLobby !== false}
                    onChange={async (e) => {
                      const next = e.target.checked;
                      try {
                        await onToggleShowUpiInLobby?.(next);
                        setStatusNotice({
                          type: 'success',
                          text: next
                            ? 'Optional UPI payment links are now visible in the shared Lobby.'
                            : 'Hidden UPI payment links inside the shared Lobby.',
                        });
                      } catch (err) {
                        setStatusNotice({
                          type: 'error',
                          text:
                            err instanceof Error
                              ? err.message
                              : 'Could not update setting.',
                        });
                      }
                    }}
                    className="mt-0.5 w-4 h-4 rounded accent-teal-700 dark:accent-teal-500 shrink-0"
                  />
                  <span className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 leading-snug sm:leading-relaxed">
                    <strong>Show optional UPI Pay &amp; QR buttons in Lobby</strong>{' '}
                    (INR trips, only for members who add a UPI ID).
                  </span>
                </label>
              ) : null
            }
          />
        ) : !googleSession.user ? (
          <div className="rounded-xl bg-slate-50 dark:bg-[#0E141E] border border-slate-200/80 dark:border-white/[0.08] p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
            <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 leading-snug sm:leading-relaxed">
              Sign in with Google (basic profile only) to enable Cloud Sync &amp; Live Trip Lobby.
            </p>
            <GoogleSignInButton
              onClick={async () => {
                setBusyCloud(true);
                setStatusNotice(null);
                try {
                  await onGoogleSignIn();
                } catch (err) {
                  setStatusNotice({
                    type: 'error',
                    text: formatGoogleAuthError(err),
                  });
                } finally {
                  setBusyCloud(false);
                }
              }}
              loading={busyCloud}
              className="w-full sm:w-auto shrink-0"
            />
          </div>
        ) : (
          <div className="rounded-xl bg-teal-50/70 dark:bg-teal-500/[0.08] border border-teal-200/80 dark:border-teal-400/20 p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
            <div className="min-w-0">
              <p className="text-[11px] sm:text-xs font-semibold text-teal-950 dark:text-teal-100 truncate">
                {googleSession.user.email}
              </p>
              <p className="text-[11px] text-teal-900/80 dark:text-teal-200/80 mt-0.5 leading-snug">
                Sync to create a live Lobby code &amp; invite co-editors.
              </p>
            </div>
            <button
              type="button"
              disabled={busyCloud}
              onClick={async () => {
                setBusyCloud(true);
                setStatusNotice(null);
                try {
                  await onPublishToCloud();
                  setStatusNotice({
                    type: 'success',
                    text: `"${trip.tripName}" is now synced live in the cloud with an active Trip Lobby.`,
                  });
                } catch (err) {
                  setStatusNotice({
                    type: 'error',
                    text: err instanceof Error ? err.message : 'Cloud sync failed.',
                  });
                } finally {
                  setBusyCloud(false);
                }
              }}
              className="min-h-[38px] sm:min-h-[42px] px-3.5 sm:px-4 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap shrink-0"
            >
              {busyCloud ? (
                <Loader2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 animate-spin" />
              ) : (
                <Cloud className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              )}
              <span className="sm:hidden">Sync &amp; Create Lobby</span>
              <span className="hidden sm:inline">Sync to Cloud &amp; Create Lobby</span>
            </button>
          </div>
        )}
      </section>

      {/* Appearance / Dark Mode Card */}
      <section className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-3.5 sm:p-6 flex items-center justify-between gap-3 sm:gap-4">
        <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-teal-50 dark:bg-teal-500/15 border border-transparent dark:border-teal-400/20 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
            {theme === 'dark' ? (
              <Moon className="w-4 h-4 sm:w-5 sm:h-5" />
            ) : (
              <Sun className="w-4 h-4 sm:w-5 sm:h-5" />
            )}
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-sm sm:text-lg font-bold text-slate-950 dark:text-white leading-tight">
              Appearance
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate sm:whitespace-normal">
              <span className="sm:hidden">Light or dark mode</span>
              <span className="hidden sm:inline">Switch between Light Mode and Dark Mode across the entire app.</span>
            </p>
          </div>
        </div>

        <SlidingSegmentedControl
          ariaLabel="Color theme"
          equalWidth
          variant="sheet"
          value={theme}
          onChange={(next) => onToggleTheme(next)}
          className="w-auto shrink-0"
          buttonClassName="min-h-[34px] sm:min-h-[42px] px-2.5 sm:px-4 py-1.5 sm:py-2 gap-1 sm:gap-1.5 text-xs"
          options={[
            {
              value: 'light',
              label: (
                <>
                  <Sun className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                  <span>Light</span>
                </>
              ),
            },
            {
              value: 'dark',
              label: (
                <>
                  <Moon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                  <span>Dark</span>
                </>
              ),
            },
          ]}
        />
      </section>

      {/* Excel Workbook Export / Import & Danger Actions */}
      <section className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-3.5 sm:p-6 space-y-3 sm:space-y-4">
        <div className="flex items-start justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-sm sm:text-lg font-bold text-slate-950 dark:text-white leading-tight">
              <span className="sm:hidden">Excel &amp; Trip Actions</span>
              <span className="hidden sm:inline">5-Tab Excel Workbook &amp; Actions</span>
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug sm:leading-relaxed">
              Export or import a 5-tab Excel workbook anytime — works offline too.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenHelp}
            className="min-h-[34px] sm:min-h-[40px] px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg sm:rounded-xl border border-slate-200 dark:border-white/[0.10] bg-slate-50 dark:bg-[#192231] hover:bg-slate-100 dark:hover:bg-[#222D40] text-[11px] sm:text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1 sm:gap-1.5 shrink-0 whitespace-nowrap"
          >
            <HelpCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-teal-700 dark:text-teal-400" />
            <span className="sm:hidden">Guide</span>
            <span className="hidden sm:inline">Field Guide</span>
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
          onChange={handleImportFile}
          className="hidden"
        />

        <div className="grid grid-cols-2 gap-2 sm:gap-3">
          <button
            type="button"
            disabled={busyExcel}
            onClick={() => handleDownloadOrShare('download')}
            className="min-h-[40px] sm:min-h-[48px] px-2.5 sm:px-4 py-2 sm:py-3 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 sm:gap-2 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="sm:hidden">Download .xlsx</span>
            <span className="hidden sm:inline">Download Excel (.xlsx)</span>
          </button>

          <button
            type="button"
            disabled={busyExcel}
            onClick={() => handleDownloadOrShare('share')}
            className="min-h-[40px] sm:min-h-[48px] px-2.5 sm:px-4 py-2 sm:py-3 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-[#1E293B] dark:hover:bg-[#28354A] dark:border dark:border-white/[0.10] disabled:opacity-50 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 sm:gap-2 transition-colors whitespace-nowrap"
          >
            <Share2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="sm:hidden">Share .xlsx</span>
            <span className="hidden sm:inline">Share Excel (.xlsx)</span>
          </button>

          {isOwner && (
            <button
              type="button"
              disabled={busyExcel}
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[40px] sm:min-h-[48px] px-2.5 sm:px-4 py-2 sm:py-3 rounded-xl border border-slate-300 dark:border-white/[0.10] bg-white dark:bg-[#192231] hover:bg-slate-50 dark:hover:bg-[#222D40] text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 sm:gap-2 transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              <span className="sm:hidden">Import Excel</span>
              <span className="hidden sm:inline">Import Excel (.xls / .xlsx)</span>
            </button>
          )}

          <button
            type="button"
            onClick={onBackToAllTrips}
            className={`${!isOwner ? 'col-span-2 sm:col-span-1' : ''} min-h-[40px] sm:min-h-[48px] px-2.5 sm:px-4 py-2 sm:py-3 rounded-xl border border-slate-300 dark:border-white/[0.10] bg-slate-50 dark:bg-[#192231] hover:bg-slate-100 dark:hover:bg-[#222D40] text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 sm:gap-2 transition-colors whitespace-nowrap`}
          >
            <FolderOpen className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <span className="sm:hidden">All Trips</span>
            <span className="hidden sm:inline">All Trips / New Trip</span>
          </button>

          <button
            type="button"
            onClick={handleShareSiteInvite}
            className="min-h-[38px] sm:min-h-[46px] px-2.5 sm:px-4 py-1.5 sm:py-2.5 rounded-xl border border-teal-200 dark:border-teal-400/25 bg-teal-50/75 dark:bg-teal-500/10 hover:bg-teal-100/80 dark:hover:bg-teal-500/20 text-teal-900 dark:text-teal-200 text-[11px] sm:text-sm font-semibold flex items-center justify-center gap-1.5 sm:gap-2 transition-colors whitespace-nowrap"
          >
            <Share2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-teal-700 dark:text-teal-300 shrink-0" />
            <span className="sm:hidden">Share App</span>
            <span className="hidden sm:inline">Share App Invite Link</span>
          </button>

          <a
            href="https://forms.gle/Nnpv5G4ggEgiDK4Z9"
            target="_blank"
            rel="noopener noreferrer"
            data-press="button"
            className="min-h-[38px] sm:min-h-[46px] px-2.5 sm:px-4 py-1.5 sm:py-2.5 rounded-xl border border-slate-300 dark:border-white/[0.10] bg-white dark:bg-[#192231] hover:bg-slate-50 dark:hover:bg-[#222D40] text-slate-800 dark:text-slate-100 text-[11px] sm:text-sm font-semibold flex items-center justify-center gap-1.5 sm:gap-2 transition-colors whitespace-nowrap"
          >
            <MessageSquarePlus className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <span className="sm:hidden">Feedback</span>
            <span className="hidden sm:inline">Send Feedback</span>
          </a>

          {isOwner && (
            <button
              type="button"
              onClick={() => {
                setDeleteTripError('');
                setShowDeleteWarning(true);
              }}
              className="col-span-2 min-h-[38px] sm:min-h-[44px] px-4 py-2 sm:py-2.5 rounded-xl border border-rose-200 dark:border-rose-500/25 bg-rose-50/70 dark:bg-rose-500/10 hover:bg-rose-100 dark:hover:bg-rose-500/20 text-rose-800 dark:text-rose-300 text-xs font-semibold flex items-center justify-center gap-1.5 sm:gap-2 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span>Delete This Trip Permanently</span>
            </button>
          )}
        </div>

        <div className="pt-1 flex flex-wrap items-center justify-center gap-x-2.5 sm:gap-x-3 gap-y-1 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
          <a
            href="/privacy.html"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-teal-700 dark:hover:text-teal-400 underline underline-offset-2 transition-colors"
          >
            Privacy Policy
          </a>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
            ·
          </span>
          <a
            href="/terms.html"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-teal-700 dark:hover:text-teal-400 underline underline-offset-2 transition-colors"
          >
            Terms of Service
          </a>
        </div>

        <div className="pt-2.5 sm:pt-3 border-t border-slate-100 dark:border-white/[0.07] flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-2.5">
          <span className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
            Want a ready-to-import 5-lead Konkan Trip workbook?
          </span>
          <button
            type="button"
            disabled={busyExcel}
            onClick={async () => {
              setBusyExcel(true);
              try {
                const { exportTripExcel } = await import('../utils/excelWorkbook');
                await exportTripExcel(createKonkanSampleTrip(), 'download');
                setStatusNotice({
                  type: 'success',
                  text: 'Downloaded Konkan_Trip_Expense_Report.xlsx (5 leads, 15 heads).',
                });
              } finally {
                setBusyExcel(false);
              }
            }}
            className="min-h-[36px] sm:min-h-[40px] px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-xl bg-teal-50 dark:bg-teal-500/15 hover:bg-teal-100 dark:hover:bg-teal-500/25 text-teal-800 dark:text-teal-300 border border-teal-200/80 dark:border-teal-400/25 text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download Konkan Sample (.xlsx)</span>
          </button>
        </div>
      </section>

      {/* Trip Name & Currency */}
      <section className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-3.5 sm:p-6 space-y-3 sm:space-y-4">
        <h2 className="font-display text-sm sm:text-lg font-bold text-slate-950 dark:text-white leading-tight">
          Trip Details
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
          <div>
            <label
              htmlFor="settings-trip-name"
              className="block text-[11px] sm:text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1 sm:mb-1.5"
            >
              Trip Name
            </label>
            <input
              id="settings-trip-name"
              type="text"
              autoComplete="off"
              value={trip.tripName}
              onChange={(e) =>
                onUpdateTrip((prev) => ({ ...prev, tripName: e.target.value }))
              }
              className="w-full min-h-[40px] sm:min-h-[44px] px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-700/20 dark:focus:ring-teal-400/25 focus:border-teal-700 dark:focus:border-teal-400"
            />
          </div>

          <div>
            <span className="block text-[11px] sm:text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1 sm:mb-1.5">
              Currency Symbol
            </span>
            <div className="grid grid-cols-4 sm:flex sm:flex-wrap items-center gap-1.5">
              {CURRENCY_OPTIONS.map((sym) => (
                <button
                  key={sym}
                  type="button"
                  onClick={() =>
                    onUpdateTrip((prev) => ({ ...prev, currency: sym }))
                  }
                  className={`min-h-[38px] sm:min-h-[44px] sm:min-w-[44px] px-2 sm:px-2.5 rounded-lg sm:rounded-xl text-xs sm:text-sm font-semibold border transition-colors ${
                    trip.currency === sym
                      ? 'bg-teal-700 dark:bg-teal-600 text-white border-teal-700 dark:border-teal-500'
                      : 'bg-slate-50 dark:bg-[#192231] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/[0.08] hover:bg-slate-100 dark:hover:bg-[#222D40]'
                  }`}
                >
                  {sym}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Members & Categories Split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 items-start">
        {/* Member / Family CRUD (Owner-only edits for cloud trips) */}
        <section className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-3.5 sm:p-6 space-y-3 sm:space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm sm:text-lg font-bold text-slate-950 dark:text-white leading-tight">
                Leads &amp; People Under Lead
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isOwner
                  ? `Up to ${MAX_SLOTS} slots${showUpiFields ? ' · Optional UPI ID' : ''}`
                  : 'Only the trip owner can edit leads & optional UPI IDs'}
              </p>
            </div>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
              {trip.members.length}/{MAX_SLOTS}
            </span>
          </div>

          {memberNotice && (
            <div
              className={`flex items-start gap-2 p-3 rounded-xl border text-xs font-medium ${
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

          {isOwner && (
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
                  className="w-full min-h-[38px] sm:min-h-[40px] px-3 py-1.5 sm:py-2 rounded-xl border border-slate-200 dark:border-white/[0.10] bg-white dark:bg-[#0B0F17] text-xs font-mono text-slate-900 dark:text-white placeholder:text-slate-400"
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

          {/* Member Rows */}
          <ul className="divide-y divide-slate-100 dark:divide-white/[0.06] border border-slate-200 dark:border-white/[0.08] rounded-xl overflow-hidden">
            {trip.members.map((m, idx) => {
              const under = Math.max(0, m.defaultHeadcount - 1);
              const { ms, hasPending } = getMemberPendingInfo(m.id);
              const deleteBlocked = hasPending || trip.members.length <= 1;
              return (
                <li
                  key={m.id}
                  className="px-3.5 py-2.5 bg-white dark:bg-[#131A26] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span className="font-mono text-xs font-semibold text-slate-400 dark:text-slate-500 tabular-nums shrink-0 w-5">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      {editingMemberId === m.id && isOwner ? (
                        <div className="flex items-center gap-1.5 flex-1 min-w-0">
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
                            className="flex-1 min-w-0 min-h-[36px] px-2.5 py-1 rounded-lg border border-teal-600 bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-white"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveMemberName(m)}
                            className="min-h-[36px] px-2.5 rounded-lg bg-teal-700 text-white text-xs font-semibold"
                          >
                            Save
                          </button>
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
                          className="text-left min-w-0 py-0.5 disabled:cursor-default"
                        >
                          <span className="block text-sm font-medium text-slate-950 dark:text-white truncate">
                            {m.name}
                          </span>
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {under === 0
                              ? 'Solo lead · 1 head'
                              : `1 lead + ${under} under = ${m.defaultHeadcount} heads`}
                            {hasPending && ms && (
                              <span className="text-amber-700 dark:text-amber-400 font-medium">
                                {' · '}Pending
                              </span>
                            )}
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
                          className="min-h-[40px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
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
                          className="min-h-[40px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => requestDeleteMember(m)}
                          aria-disabled={deleteBlocked}
                          aria-label={`Remove ${m.name}`}
                          className={`min-h-[40px] min-w-[34px] flex items-center justify-center rounded-lg ${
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

                  {/* Optional Phone Number row */}
                  <div className="pl-7 flex items-center justify-between gap-2">
                    {editingPhoneMemberId === m.id && isOwner ? (
                      <div className="flex items-center gap-1.5 flex-1 min-w-0">
                        <input
                          type="tel"
                          inputMode="tel"
                          autoComplete="tel"
                          value={editingPhoneValue}
                          onChange={(e) => setEditingPhoneValue(e.target.value)}
                          placeholder="Optional phone (blank clears)"
                          className="flex-1 min-w-0 min-h-[34px] px-2.5 rounded-lg border border-teal-500 bg-white dark:bg-[#0B0F17] text-xs text-slate-900 dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveMemberPhone(m)}
                          className="min-h-[34px] px-2.5 rounded-lg bg-teal-700 text-white text-[11px] font-semibold"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingPhoneMemberId(null)}
                          className="min-h-[34px] px-2 text-[11px] text-slate-500"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                          {m.phone ? (
                            <span className="text-slate-700 dark:text-slate-200">
                              Phone: {m.phone}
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

                  {/* Optional UPI ID row (INR trips only) */}
                  {showUpiFields && (
                    <div className="pl-7 flex items-center justify-between gap-2">
                      {editingUpiMemberId === m.id && isOwner ? (
                        <div className="flex items-center gap-1.5 flex-1 min-w-0">
                          <input
                            type="text"
                            autoComplete="off"
                            value={editingUpiValue}
                            onChange={(e) => setEditingUpiValue(e.target.value)}
                            placeholder="Optional UPI ID (blank clears)"
                            className="flex-1 min-w-0 min-h-[34px] px-2.5 rounded-lg border border-teal-500 bg-white dark:bg-[#0B0F17] text-xs font-mono text-slate-900 dark:text-white"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveMemberUpi(m)}
                            className="min-h-[34px] px-2.5 rounded-lg bg-teal-700 text-white text-[11px] font-semibold"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingUpiMemberId(null)}
                            className="min-h-[34px] px-2 text-[11px] text-slate-500"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1 truncate">
                            {m.upiId ? (
                              <>
                                {m.upiVerified && (
                                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                )}
                                <span className="font-mono text-slate-700 dark:text-slate-200 truncate">
                                  {m.upiId}
                                </span>
                              </>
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
                </li>
              );
            })}
          </ul>
        </section>

        {/* Category Manager */}
        <section className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-3.5 sm:p-6 space-y-3 sm:space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm sm:text-lg font-bold text-slate-950 dark:text-white leading-tight">
                Expense Categories
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Up to {MAX_CATEGORIES} categories
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {trip.categories.length > 0 &&
                (() => {
                  const usedCatsCount = trip.categories.filter(
                    (cat) => (expenseCountByCategory.get(cat) ?? 0) > 0,
                  ).length;
                  const unusedCatsCount = trip.categories.length - usedCatsCount;

                  if (confirmClearCategories && unusedCatsCount > 0) {
                    return (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfirmClearCategories(false)}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/[0.12] bg-slate-50 dark:bg-[#192231] text-[11px] font-semibold"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={handleClearAllCategories}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-semibold"
                        >
                          Confirm Clear
                        </button>
                      </div>
                    );
                  }

                  return (
                    <button
                      type="button"
                      onClick={() => setConfirmClearCategories(true)}
                      disabled={unusedCatsCount === 0}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg border border-rose-200 dark:border-rose-500/25 bg-rose-50/70 dark:bg-rose-500/10 disabled:opacity-40 text-[11px] font-semibold text-rose-700 dark:text-rose-300"
                    >
                      {usedCatsCount > 0 && unusedCatsCount > 0
                        ? 'Clear Unused'
                        : 'Clear All'}
                    </button>
                  );
                })()}
              {missingGeneralCategories.length > 0 &&
                trip.categories.length < MAX_CATEGORIES && (
                  <button
                    type="button"
                    onClick={handleAddGeneralDefaults}
                    className="min-h-[34px] px-2.5 py-1 rounded-lg border border-teal-200 dark:border-teal-400/25 bg-teal-50 dark:bg-teal-500/15 text-[11px] font-semibold text-teal-800 dark:text-teal-300"
                  >
                    + Add General
                  </button>
                )}
            </div>
          </div>

          {categoryNotice && (
            <div
              className={`flex items-start gap-2 p-3 rounded-xl border text-xs font-medium ${
                categoryNotice.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 text-emerald-900 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-500/10 border-rose-200 text-rose-800 dark:text-rose-200'
              }`}
            >
              <span>{categoryNotice.text}</span>
            </div>
          )}

          <div className="flex gap-2">
            <input
              type="text"
              autoComplete="off"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddCategory();
                }
              }}
              placeholder="e.g., Parking, Laundry, Tips"
              className="flex-1 min-h-[40px] sm:min-h-[44px] px-3 py-1.5 sm:py-2 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-white placeholder:text-slate-400"
            />
            <button
              type="button"
              onClick={handleAddCategory}
              disabled={trip.categories.length >= MAX_CATEGORIES}
              className="min-h-[40px] sm:min-h-[44px] px-3.5 sm:px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-[#1E293B] disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Add
            </button>
          </div>

          <ul className="divide-y divide-slate-100 dark:divide-white/[0.06] border border-slate-200 dark:border-white/[0.08] rounded-xl overflow-hidden">
            {trip.categories.map((cat, idx) => {
              const txCount = expenseCountByCategory.get(cat) ?? 0;
              const isInUse = txCount > 0;
              return (
                <li
                  key={`${cat}-${idx}`}
                  className="px-3.5 py-2.5 bg-white dark:bg-[#131A26] flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span className="font-mono text-xs font-semibold text-slate-400 tabular-nums shrink-0 w-5">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    {editingCatIndex === idx ? (
                      <div className="flex items-center gap-1.5 flex-1 min-w-0">
                        <input
                          type="text"
                          value={editingCatName}
                          onChange={(e) => setEditingCatName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveCategoryName(idx);
                            if (e.key === 'Escape') setEditingCatIndex(null);
                          }}
                          autoFocus
                          className="flex-1 min-w-0 min-h-[36px] px-2.5 rounded-lg border border-teal-600 bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveCategoryName(idx)}
                          className="min-h-[36px] px-2.5 rounded-lg bg-teal-700 text-white text-xs font-semibold"
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCatIndex(idx);
                          setEditingCatName(cat);
                        }}
                        className="text-left min-w-0 py-0.5"
                      >
                        <span className="block text-sm font-medium text-slate-950 dark:text-white truncate">
                          {cat}
                        </span>
                        {isInUse && (
                          <span className="block text-[11px] text-slate-500 tabular-nums">
                            {txCount} {txCount === 1 ? 'expense' : 'expenses'}
                          </span>
                        )}
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteCategory(idx)}
                    aria-disabled={isInUse}
                    aria-label={`Delete category ${cat}`}
                    className={`min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg shrink-0 ${
                      isInUse
                        ? 'text-slate-300 dark:text-slate-600 cursor-not-allowed'
                        : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15'
                    }`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      {/* Warning Confirmation Sheet: Hard-Delete Trip Permanently */}
      <BottomSheet
        open={showDeleteWarning}
        onClose={() => {
          if (!deletingTrip) {
            setDeleteTripError('');
            setShowDeleteWarning(false);
          }
        }}
        title="Warning: Permanently Delete Trip?"
        subtitle={trip.tripName}
        footer={
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={deletingTrip}
              onClick={() => {
                setDeleteTripError('');
                setShowDeleteWarning(false);
              }}
              className="flex-1 min-h-[48px] rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#192231] text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-200"
            >
              Keep Trip
            </button>
            <button
              type="button"
              disabled={deletingTrip}
              onClick={async () => {
                setDeletingTrip(true);
                setDeleteTripError('');
                try {
                  await onDeleteTrip();
                  setShowDeleteWarning(false);
                } catch (err) {
                  const msg = err instanceof Error ? err.message : 'Failed to delete trip.';
                  setDeleteTripError(msg);
                  setStatusNotice({
                    type: 'error',
                    text: msg,
                  });
                } finally {
                  setDeletingTrip(false);
                }
              }}
              className="flex-1 min-h-[48px] rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2"
            >
              {deletingTrip && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{deletingTrip ? 'Deleting...' : 'Delete Permanently'}</span>
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          {deleteTripError && (
            <div className="p-3 rounded-xl bg-rose-100 dark:bg-rose-500/20 border border-rose-300 dark:border-rose-500/40 text-xs font-medium text-rose-900 dark:text-rose-100 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{deleteTripError}</span>
            </div>
          )}
          <div className="rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 p-4 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-1.5 text-xs sm:text-sm text-rose-950 dark:text-rose-100 leading-relaxed">
              <p className="font-bold">This action cannot be undone.</p>
              {isCloudTrip ? (
                <p>
                  Deleting <strong>&ldquo;{trip.tripName}&rdquo;</strong> will permanently erase this trip and all its data ({trip.expenses.length} expenses, {trip.poolDeposits.length} pool deposits, {trip.settledTransfers.length} settlements, co-editor invites, and Lobby code <strong>{trip.cloud?.lobbyCode}</strong>) from the cloud database. Nobody will be able to access the Lobby link again.
                </p>
              ) : (
                <p>
                  Deleting <strong>&ldquo;{trip.tripName}&rdquo;</strong> will permanently remove it from this device. Export an Excel (.xlsx) or PDF backup first if you want to keep a copy.
                </p>
              )}
            </div>
          </div>
        </div>
      </BottomSheet>

      {/* Warning Confirmation Sheet for Deleting a Member */}
      <BottomSheet
        open={Boolean(pendingDeleteMember)}
        onClose={() => setPendingDeleteMember(null)}
        title="Warning: Delete Member?"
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
              Yes, Delete Member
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

      {/* Confirmation Sheet for Updating / Adding a Family Member */}
      <BottomSheet
        open={Boolean(pendingMemberUpdate)}
        onClose={() => setPendingMemberUpdate(null)}
        title={
          pendingMemberUpdate?.type === 'add'
            ? 'Confirm Add Family Member'
            : pendingMemberUpdate?.type === 'rename'
              ? 'Confirm Update Member Name'
              : 'Confirm Update Family Headcount'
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
              {pendingMemberUpdate?.type === 'add' ? 'Yes, Add Member' : 'Yes, Update'}
            </button>
          </div>
        }
      >
        {pendingMemberUpdate && (
          <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 p-4 flex items-start gap-3">
            <Users className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <p className="text-xs text-amber-950 dark:text-amber-200 leading-relaxed">
              {pendingMemberUpdate.type === 'add'
                ? `Add ${pendingMemberUpdate.member.name} (${pendingMemberUpdate.member.defaultHeadcount} heads) and recalculate Full Group splits?`
                : pendingMemberUpdate.type === 'rename'
                  ? `Rename "${pendingMemberUpdate.member.name}" to "${pendingMemberUpdate.nextName}" across this trip?`
                  : `Update ${pendingMemberUpdate.member.name}'s headcount from ${pendingMemberUpdate.member.defaultHeadcount} to ${pendingMemberUpdate.nextHeadcount}?`}
            </p>
          </div>
        )}
      </BottomSheet>
    </div>
  );
};
