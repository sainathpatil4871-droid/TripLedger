import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Cloud,
  CloudOff,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  HelpCircle,
  Link2,
  Loader2,
  LogOut,
  MessageSquarePlus,
  Minus,
  Moon,
  Plus,
  RefreshCw,
  Share2,
  Sun,
  Trash2,
  Unlink,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  CURRENCY_OPTIONS,
  DEFAULT_CATEGORIES,
  GoogleSheetLink,
  MAX_SLOTS,
  MemberSlot,
  TripAnalytics,
  TripSheetSyncStatus,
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
import {
  buildCanonicalSheetUrl,
  createFormattedGoogleSheetForTrip,
  extractSpreadsheetId,
  listAppGoogleSheets,
  readTripFromGoogleSheet,
  RemoteTripSheetFile,
  syncTripToGoogleSheet,
} from '../utils/googleSheetsSync';
import { createKonkanSampleTrip } from '../utils/sampleKonkanTrip';
import { shareTripLedgerSite } from '../utils/shareSiteLink';
import { createId } from '../utils/storage';
import { ThemeMode } from '../utils/theme';
import { BottomSheet } from './BottomSheet';
import { GoogleSignInButton } from './GoogleSignInButton';
import { SlidingSegmentedControl } from './SlidingSegmentedControl';

interface SettingsSyncTabProps {
  trip: TripState;
  analytics: TripAnalytics;
  theme: ThemeMode;
  googleSession: GoogleSessionSnapshot;
  syncStatus: TripSheetSyncStatus;
  onGoogleSignIn: () => Promise<{ accessToken: string; userEmail?: string }>;
  onGoogleSignOut: () => Promise<void>;
  onAttachGoogleSheet: (link: GoogleSheetLink) => void;
  onDetachGoogleSheet: () => void;
  onSyncSheetSuccess: (syncedAt: string) => void;
  onToggleTheme: (nextTheme?: ThemeMode) => void;
  onUpdateTrip: (updater: (prev: TripState) => TripState) => void;
  onReplaceTrip: (next: TripState) => void;
  onBackToAllTrips: () => void;
  onDeleteTrip: () => void;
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
  onAttachGoogleSheet,
  onDetachGoogleSheet,
  onSyncSheetSuccess,
  onToggleTheme,
  onUpdateTrip,
  onReplaceTrip,
  onBackToAllTrips,
  onDeleteTrip,
  onOpenHelp,
}) => {
  const [newMemberName, setNewMemberName] = useState('');
  const [underHeads, setUnderHeads] = useState(0);
  const [newCategory, setNewCategory] = useState('');
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [editingMemberName, setEditingMemberName] = useState('');
  const [editingCatIndex, setEditingCatIndex] = useState<number | null>(null);
  const [editingCatName, setEditingCatName] = useState('');
  const [confirmClearCategories, setConfirmClearCategories] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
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

  // Google Sheets Live Sync local state
  const [showSheetsPage, setShowSheetsPage] = useState(false);
  const [busySheet, setBusySheet] = useState(false);
  const [copiedSheetUrl, setCopiedSheetUrl] = useState(false);
  const [existingSheetInput, setExistingSheetInput] = useState('');
  const [driveSheets, setDriveSheets] = useState<RemoteTripSheetFile[]>([]);
  const [loadingDriveSheets, setLoadingDriveSheets] = useState(false);

  useEffect(() => {
    if (showSheetsPage) {
      window.scrollTo({ top: 0, behavior: 'auto' });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    }
  }, [showSheetsPage]);
  const [pendingSheetAction, setPendingSheetAction] = useState<
    | { type: 'create_and_link' }
    | { type: 'manual_push' }
    | { type: 'pull_from_sheet'; spreadsheetId: string; title: string }
    | { type: 'link_existing_push'; spreadsheetId: string; title: string }
    | { type: 'unlink_sheet' }
    | null
  >(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const ensureGoogleToken = async (): Promise<{
    token: string;
    email?: string;
  }> => {
    if (googleSession.accessToken) {
      return {
        token: googleSession.accessToken,
        email: googleSession.user?.email ?? undefined,
      };
    }
    const res = await onGoogleSignIn();
    return { token: res.accessToken, email: res.userEmail };
  };

  const handleLoadDriveSheets = async () => {
    setLoadingDriveSheets(true);
    setStatusNotice(null);
    try {
      const { token } = await ensureGoogleToken();
      const files = await listAppGoogleSheets(token);
      setDriveSheets(files);
    } catch (err) {
      setStatusNotice({
        type: 'error',
        text: formatGoogleAuthError(err),
      });
    } finally {
      setLoadingDriveSheets(false);
    }
  };

  const executePendingSheetAction = async () => {
    if (!pendingSheetAction) return;
    const action = pendingSheetAction;
    setBusySheet(true);
    setStatusNotice(null);
    try {
      if (action.type === 'unlink_sheet') {
        onDetachGoogleSheet();
        setPendingSheetAction(null);
        setShowSheetsPage(false);
        setStatusNotice({
          type: 'success',
          text: 'Unlinked Google Sheet from this trip. Your existing spreadsheet in Google Drive remains untouched.',
        });
        return;
      }

      const { token, email } = await ensureGoogleToken();

      if (action.type === 'create_and_link') {
        const link = await createFormattedGoogleSheetForTrip(trip, token, email);
        onAttachGoogleSheet(link);
        setPendingSheetAction(null);
        setShowSheetsPage(false);
        setStatusNotice({
          type: 'success',
          text: `Created "${link.spreadsheetTitle}" in your Google Drive and enabled live sync.`,
        });
        return;
      }

      if (action.type === 'manual_push') {
        if (!trip.googleSheet?.spreadsheetId) return;
        const result = await syncTripToGoogleSheet(
          trip,
          trip.googleSheet.spreadsheetId,
          token,
          { applyFormatting: true, updateTitle: true },
        );
        onSyncSheetSuccess(result.syncedAt);
        setPendingSheetAction(null);
        setShowSheetsPage(false);
        setStatusNotice({
          type: 'success',
          text: `Synced the Trip Dashboard & all 5 data tabs of "${result.spreadsheetTitle}" to Google Sheets.`,
        });
        return;
      }

      if (action.type === 'link_existing_push') {
        const result = await syncTripToGoogleSheet(
          trip,
          action.spreadsheetId,
          token,
          { applyFormatting: true },
        );
        const link: GoogleSheetLink = {
          spreadsheetId: action.spreadsheetId,
          spreadsheetUrl: buildCanonicalSheetUrl(action.spreadsheetId),
          spreadsheetTitle: result.spreadsheetTitle || action.title,
          ownerEmail: email,
          lastSyncedAt: result.syncedAt,
        };
        onAttachGoogleSheet(link);
        setExistingSheetInput('');
        setPendingSheetAction(null);
        setShowSheetsPage(false);
        setStatusNotice({
          type: 'success',
          text: `Linked & pushed "${trip.tripName}" to "${link.spreadsheetTitle}". Continuous live sync is now active.`,
        });
        return;
      }

      if (action.type === 'pull_from_sheet') {
        const pulled = await readTripFromGoogleSheet(
          action.spreadsheetId,
          token,
          email,
          trip.id,
        );
        pulled.storageMode = trip.storageMode;
        onReplaceTrip(pulled);
        setExistingSheetInput('');
        setPendingSheetAction(null);
        setShowSheetsPage(false);
        setStatusNotice({
          type: 'success',
          text: `Loaded latest trip data from "${pulled.googleSheet?.spreadsheetTitle || action.title}".`,
        });
      }
    } catch (err) {
      setPendingSheetAction(null);
      setStatusNotice({
        type: 'error',
        text: formatGoogleAuthError(err),
      });
    } finally {
      setBusySheet(false);
    }
  };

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
      setStatusNotice({ type: 'error', text: msg });
      return;
    }
    if (trip.members.some((m) => m.name.toLowerCase() === clean.toLowerCase())) {
      const msg = `Member "${clean}" already exists.`;
      setMemberNotice({ type: 'error', text: msg });
      setStatusNotice({ type: 'error', text: msg });
      return;
    }

    const added: MemberSlot = {
      id: createId('mem'),
      name: clean,
      defaultHeadcount: 1 + Math.max(0, underHeads),
    };
    setStatusNotice(null);
    setMemberNotice(null);
    setPendingMemberUpdate({ type: 'add', member: added });
  };

  const handleMemberHeadDelta = (member: MemberSlot, delta: number) => {
    const nextHeadcount = Math.max(
      1,
      Math.min(30, member.defaultHeadcount + delta),
    );
    if (nextHeadcount === member.defaultHeadcount) return;
    setStatusNotice(null);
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
      const msg = `Member "${clean}" already exists.`;
      setMemberNotice({ type: 'error', text: msg });
      setStatusNotice({ type: 'error', text: msg });
      return;
    }
    setStatusNotice(null);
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
      setUnderHeads(0);
      const msg = `Added "${action.member.name}" (${action.member.defaultHeadcount} ${
        action.member.defaultHeadcount === 1 ? 'head' : 'heads'
      }) and recalculated trip splits.`;
      setMemberNotice({ type: 'success', text: msg });
      setStatusNotice({ type: 'success', text: msg });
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
      const msg = `Updated member name from "${action.member.name}" to "${action.nextName}".`;
      setMemberNotice({ type: 'success', text: msg });
      setStatusNotice({ type: 'success', text: msg });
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
      const msg = `Updated "${action.member.name}" headcount from ${action.member.defaultHeadcount} to ${action.nextHeadcount} and recalculated all balances.`;
      setMemberNotice({ type: 'success', text: msg });
      setStatusNotice({ type: 'success', text: msg });
    }
  };

  const requestDeleteMember = (member: MemberSlot) => {
    if (trip.members.length <= 1) {
      const msg = 'At least one active member is required.';
      setMemberNotice({ type: 'error', text: msg });
      setStatusNotice({ type: 'error', text: msg });
      return;
    }
    const { ms, hasPending } = getMemberPendingInfo(member.id);
    if (hasPending) {
      const msg =
        ms?.liveStatusType === 'due'
          ? `Cannot delete "${member.name}" — pending payment due (${formatAmount(Math.abs(ms.remainingBalance), trip.currency)}). Settle their pending balance first.`
          : ms?.liveStatusType === 'receive'
            ? `Cannot delete "${member.name}" — pending refund to receive (${formatAmount(Math.abs(ms.remainingBalance), trip.currency)}). Settle their pending balance first.`
            : `Cannot delete "${member.name}" — a pending settlement exists for this person. Settle all pending transfers first.`;
      setMemberNotice({ type: 'error', text: msg });
      setStatusNotice({ type: 'error', text: msg });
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

    const { ms, hasPending } = getMemberPendingInfo(id);
    if (hasPending) {
      const msg =
        ms?.liveStatusType === 'due'
          ? `Cannot delete "${deletedName}" — pending payment due (${formatAmount(Math.abs(ms.remainingBalance), trip.currency)}). Settle their pending balance first.`
          : ms?.liveStatusType === 'receive'
            ? `Cannot delete "${deletedName}" — pending refund to receive (${formatAmount(Math.abs(ms.remainingBalance), trip.currency)}). Settle their pending balance first.`
            : `Cannot delete "${deletedName}" — a pending settlement exists for this person. Settle all pending transfers first.`;
      setMemberNotice({ type: 'error', text: msg });
      setStatusNotice({ type: 'error', text: msg });
      return;
    }

    onUpdateTrip((prev) => {
      if (prev.members.length <= 1) return prev;
      const latestAnalytics = computeTripAnalytics(prev);
      if (getMemberPendingInfo(id, latestAnalytics).hasPending) {
        return prev;
      }

      const remainingMembers = prev.members.filter((m) => m.id !== id);

      return {
        ...prev,
        members: remainingMembers,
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

    const msg = `Deleted "${deletedName}" and recalculated all balances.`;
    setMemberNotice({ type: 'success', text: msg });
    setStatusNotice({ type: 'success', text: msg });
  };

  const handleAddCategory = () => {
    const clean = newCategory.trim();
    if (!clean) return;
    if (trip.categories.length >= MAX_SLOTS) {
      const msg = `Maximum ${MAX_SLOTS} categories allowed.`;
      setCategoryNotice({ type: 'error', text: msg });
      setStatusNotice({ type: 'error', text: msg });
      return;
    }
    if (trip.categories.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      const msg = `Category "${clean}" already exists.`;
      setCategoryNotice({ type: 'error', text: msg });
      setStatusNotice({ type: 'error', text: msg });
      return;
    }
    onUpdateTrip((prev) => ({
      ...prev,
      categories: [...prev.categories, clean],
    }));
    setNewCategory('');
    setCategoryNotice(null);
    setStatusNotice(null);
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
      const msg = `Cannot delete "${removed}" — ${txCount} expense ${
        txCount === 1 ? 'transaction exists' : 'transactions exist'
      } under this category. Reassign or delete those expenses first.`;
      setCategoryNotice({ type: 'error', text: msg });
      setStatusNotice({ type: 'error', text: msg });
      return;
    }

    onUpdateTrip((prev) => {
      const target = prev.categories[index];
      if (target === undefined) return prev;
      if (prev.expenses.some((exp) => exp.category === target)) {
        return prev;
      }
      return {
        ...prev,
        categories: prev.categories.filter((_, i) => i !== index),
      };
    });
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
      const msg =
        'Cannot clear categories — every category has recorded expense transactions. Reassign or delete those expenses first.';
      setCategoryNotice({ type: 'error', text: msg });
      setStatusNotice({ type: 'error', text: msg });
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

    const msg =
      usedCategories.length > 0
        ? `Cleared ${unusedCount} unused ${
            unusedCount === 1 ? 'category' : 'categories'
          }. Kept ${usedCategories.length} ${
            usedCategories.length === 1 ? 'category' : 'categories'
          } with existing transactions.`
        : 'All categories cleared. Add your own categories below or restore General defaults anytime.';
    setCategoryNotice({ type: 'success', text: msg });
    setStatusNotice({ type: 'success', text: msg });
  };

  const missingGeneralCategories = DEFAULT_CATEGORIES.filter(
    (dc) => !trip.categories.some((tc) => tc.toLowerCase() === dc.toLowerCase()),
  );

  const handleAddGeneralDefaults = () => {
    if (missingGeneralCategories.length === 0) return;
    const available = Math.max(0, MAX_SLOTS - trip.categories.length);
    if (available === 0) {
      const msg = `Maximum ${MAX_SLOTS} categories reached.`;
      setCategoryNotice({ type: 'error', text: msg });
      setStatusNotice({ type: 'error', text: msg });
      return;
    }
    const toAdd = missingGeneralCategories.slice(0, available);
    onUpdateTrip((prev) => ({
      ...prev,
      categories: [...prev.categories, ...toAdd],
    }));
    setConfirmClearCategories(false);
    const msg = `Added ${toAdd.length} general ${toAdd.length === 1 ? 'category' : 'categories'}.`;
    setCategoryNotice({ type: 'success', text: msg });
    setStatusNotice({ type: 'success', text: msg });
  };

  const renderSyncBadge = () => {
    if (!trip.googleSheet) {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-100 dark:bg-white/[0.06] text-[10px] sm:text-[11px] font-semibold text-slate-600 dark:text-slate-300 shrink-0">
          Not Linked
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
    if (syncStatus.state === 'needs_auth') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-400/30 text-[10px] sm:text-[11px] font-semibold text-amber-800 dark:text-amber-300 shrink-0">
          <AlertCircle className="w-3 h-3" />
          <span>Reconnect</span>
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
        <span>Live</span>
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {showSheetsPage ? (
        <div className="max-w-2xl mx-auto space-y-5 animate-fade-in-up">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setShowSheetsPage(false)}
              className="min-h-[40px] -ml-2 px-3 rounded-xl text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-[#192231] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Settings</span>
            </button>
            {renderSyncBadge()}
          </div>

          <div className="space-y-1.5">
            <div className="w-11 h-11 rounded-2xl bg-teal-50 dark:bg-teal-500/15 border border-teal-200/70 dark:border-teal-400/25 text-teal-700 dark:text-teal-300 flex items-center justify-center mb-2">
              {trip.googleSheet ? (
                <Cloud className="w-5 h-5" />
              ) : (
                <CloudOff className="w-5 h-5" />
              )}
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
              {trip.googleSheet
                ? 'Manage Google Sheets Sync'
                : 'Link Google Sheets'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
              Sign in with your Google email to sync <strong>{trip.tripName}</strong> live to your own spreadsheet with a protected read-only <strong>Trip Dashboard</strong> front tab.
            </p>
          </div>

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

          {/* Google Account Card */}
          <section className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-5 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display text-base font-bold text-slate-950 dark:text-white">
                  Google Account
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {googleSession.hasToken
                    ? googleSession.user?.email || 'Connected to Google Drive'
                    : googleSession.user?.email
                      ? `${googleSession.user.email} · Session paused — tap to refresh`
                      : 'Connect your Google email to link, sync, or pull sheets.'}
                </p>
              </div>
              {googleSession.hasToken ? (
                <button
                  type="button"
                  onClick={onGoogleSignOut}
                  className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-white/[0.10] bg-white dark:bg-[#192231] hover:bg-rose-50 dark:hover:bg-rose-500/15 text-slate-600 dark:text-slate-300 hover:text-rose-700 dark:hover:text-rose-300 text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  <GoogleSignInButton
                    onClick={async () => {
                      setBusySheet(true);
                      setStatusNotice(null);
                      try {
                        await onGoogleSignIn();
                      } catch (err) {
                        setStatusNotice({
                          type: 'error',
                          text: formatGoogleAuthError(err),
                        });
                      } finally {
                        setBusySheet(false);
                      }
                    }}
                    loading={busySheet}
                    label={googleSession.user ? 'Refresh Access' : undefined}
                    className="flex-1 sm:flex-none"
                  />
                  {googleSession.user && (
                    <button
                      type="button"
                      onClick={onGoogleSignOut}
                      className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-white/[0.10] bg-white dark:bg-[#192231] hover:bg-rose-50 dark:hover:bg-rose-500/15 text-slate-600 dark:text-slate-300 hover:text-rose-700 dark:hover:text-rose-300 text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign Out</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* Linked Sheet Controls OR Link New / Existing Sheet */}
          {trip.googleSheet ? (
            <section className="bg-white dark:bg-[#131A26] rounded-2xl border border-teal-200/80 dark:border-teal-400/25 p-5 space-y-4">
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-950 dark:text-white truncate">
                  {trip.googleSheet.spreadsheetTitle ||
                    `${trip.tripName} — TripLedger`}
                </p>
                <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {syncStatus.lastSyncedAt || trip.googleSheet.lastSyncedAt
                    ? `Last synced ${new Date(
                        syncStatus.lastSyncedAt ||
                          trip.googleSheet.lastSyncedAt ||
                          '',
                      ).toLocaleString()}`
                    : 'Linked for live sync'}
                  {trip.googleSheet.ownerEmail
                    ? ` · ${trip.googleSheet.ownerEmail}`
                    : ''}
                </p>
                {syncStatus.state === 'error' && syncStatus.message && (
                  <p className="text-[11px] text-rose-700 dark:text-rose-300 mt-1">
                    {syncStatus.message}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <a
                  href={buildCanonicalSheetUrl(trip.googleSheet.spreadsheetId)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[42px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Dashboard</span>
                </a>
                <button
                  type="button"
                  onClick={async () => {
                    const url = buildCanonicalSheetUrl(
                      trip.googleSheet!.spreadsheetId,
                    );
                    try {
                      await navigator.clipboard.writeText(url);
                      setCopiedSheetUrl(true);
                      window.setTimeout(() => setCopiedSheetUrl(false), 2000);
                    } catch {
                      setStatusNotice({
                        type: 'error',
                        text: 'Could not copy link automatically. Use Open Dashboard to copy from the address bar.',
                      });
                    }
                  }}
                  className="min-h-[42px] px-4 rounded-xl border border-teal-300 dark:border-teal-400/35 bg-white dark:bg-[#192231] text-teal-800 dark:text-teal-300 text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  {copiedSheetUrl ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Share Link</span>
                    </>
                  )}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100 dark:border-white/[0.07]">
                <button
                  type="button"
                  disabled={busySheet}
                  onClick={() => setPendingSheetAction({ type: 'manual_push' })}
                  className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#192231] hover:bg-slate-50 dark:hover:bg-[#222D40] text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Push / Resync Sheet</span>
                </button>
                <button
                  type="button"
                  disabled={busySheet}
                  onClick={() =>
                    setPendingSheetAction({
                      type: 'pull_from_sheet',
                      spreadsheetId: trip.googleSheet!.spreadsheetId,
                      title:
                        trip.googleSheet!.spreadsheetTitle ||
                        `${trip.tripName} — TripLedger`,
                    })
                  }
                  className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#192231] hover:bg-slate-50 dark:hover:bg-[#222D40] text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Pull Latest from Sheet</span>
                </button>
                <button
                  type="button"
                  disabled={busySheet}
                  onClick={() => setPendingSheetAction({ type: 'unlink_sheet' })}
                  className="min-h-[40px] px-3.5 rounded-xl border border-rose-200 dark:border-rose-500/25 bg-rose-50/70 dark:bg-rose-500/10 text-rose-800 dark:text-rose-300 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap sm:ml-auto disabled:opacity-50"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  <span>Unlink Sheet</span>
                </button>
              </div>

              <label className="flex items-start gap-2.5 cursor-pointer select-none pt-1">
                <input
                  type="checkbox"
                  checked={
                    (trip.storageMode ?? 'local_and_sheet') === 'local_and_sheet'
                  }
                  onChange={(e) =>
                    onUpdateTrip((prev) => ({
                      ...prev,
                      storageMode: e.target.checked
                        ? 'local_and_sheet'
                        : 'sheet_only',
                    }))
                  }
                  className="mt-0.5 w-4 h-4 rounded accent-teal-700 dark:accent-teal-500 shrink-0"
                />
                <span className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  <strong>Keep offline local copy in this browser</strong> (recommended so edits queue safely while offline).
                </span>
              </label>

              <p className="text-[11px] text-teal-900/80 dark:text-teal-200/80 leading-relaxed rounded-lg bg-teal-50/60 dark:bg-teal-500/[0.08] border border-teal-200/60 dark:border-teal-400/15 px-3 py-2">
                <strong>Share read-only with trip members:</strong> Click <em>Open Dashboard</em> &rarr; <strong>Share</strong> &rarr; <strong>Anyone with the link</strong> &rarr; <strong>Viewer</strong>. All 6 tabs are locked read-only for non-owners.
              </p>
            </section>
          ) : (
            <section className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={busySheet}
                  onClick={() =>
                    setPendingSheetAction({ type: 'create_and_link' })
                  }
                  className="min-h-[44px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-4 h-4 shrink-0" />
                  <span>Create &amp; Link New Sheet</span>
                </button>
                <button
                  type="button"
                  disabled={loadingDriveSheets || busySheet}
                  onClick={handleLoadDriveSheets}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#192231] hover:bg-slate-50 dark:hover:bg-[#222D40] disabled:opacity-50 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  {loadingDriveSheets ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <FolderOpen className="w-4 h-4 shrink-0" />
                  )}
                  <span>Browse My TripLedger Sheets</span>
                </button>
              </div>

              {driveSheets.length > 0 && (
                <div className="space-y-2 pt-1">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    TripLedger Sheets in your Google Drive ({driveSheets.length})
                  </p>
                  <div className="space-y-2">
                    {driveSheets.map((file) => (
                      <div
                        key={file.id}
                        className="rounded-xl border border-slate-200/90 dark:border-white/[0.08] bg-slate-50/70 dark:bg-[#0E141E] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-950 dark:text-white truncate">
                            {file.name}
                          </p>
                          {file.modifiedTime && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              Updated{' '}
                              {new Date(file.modifiedTime).toLocaleDateString(
                                undefined,
                                {
                                  day: 'numeric',
                                  month: 'short',
                                  year: 'numeric',
                                },
                              )}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                          <a
                            href={file.webViewLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Open ${file.name} in Google Sheets`}
                            className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 dark:border-white/[0.10] bg-white dark:bg-[#192231] text-slate-600 dark:text-slate-300 flex items-center justify-center"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                          <button
                            type="button"
                            disabled={busySheet}
                            onClick={() =>
                              setPendingSheetAction({
                                type: 'pull_from_sheet',
                                spreadsheetId: file.id,
                                title: file.name,
                              })
                            }
                            className="min-h-[34px] px-2.5 rounded-lg border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#192231] text-slate-800 dark:text-slate-100 text-[11px] font-semibold"
                          >
                            Pull &amp; Link
                          </button>
                          <button
                            type="button"
                            disabled={busySheet}
                            onClick={() =>
                              setPendingSheetAction({
                                type: 'link_existing_push',
                                spreadsheetId: file.id,
                                title: file.name,
                              })
                            }
                            className="min-h-[34px] px-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-[11px] font-semibold"
                          >
                            Push &amp; Link
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-slate-100 dark:border-white/[0.07] space-y-2.5">
                <input
                  type="text"
                  autoComplete="off"
                  value={existingSheetInput}
                  onChange={(e) => setExistingSheetInput(e.target.value)}
                  placeholder="Paste an existing Google Sheet URL or Spreadsheet ID..."
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                />
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={busySheet || !existingSheetInput.trim()}
                    onClick={() => {
                      const id = extractSpreadsheetId(existingSheetInput);
                      if (!id) {
                        setStatusNotice({
                          type: 'error',
                          text: 'Please paste a valid Google Sheets URL or Spreadsheet ID.',
                        });
                        return;
                      }
                      setPendingSheetAction({
                        type: 'pull_from_sheet',
                        spreadsheetId: id,
                        title: 'Linked Google Sheet',
                      });
                    }}
                    className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#192231] disabled:opacity-40 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Pull Sheet</span>
                  </button>
                  <button
                    type="button"
                    disabled={busySheet || !existingSheetInput.trim()}
                    onClick={() => {
                      const id = extractSpreadsheetId(existingSheetInput);
                      if (!id) {
                        setStatusNotice({
                          type: 'error',
                          text: 'Please paste a valid Google Sheets URL or Spreadsheet ID.',
                        });
                        return;
                      }
                      setPendingSheetAction({
                        type: 'link_existing_push',
                        spreadsheetId: id,
                        title: 'Linked Google Sheet',
                      });
                    }}
                    className="min-h-[40px] px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-[#1E293B] dark:hover:bg-[#28354A] disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>Push &amp; Link</span>
                  </button>
                </div>
              </div>
            </section>
          )}
        </div>
      ) : (
        <>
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

      {/* Appearance / Dark Mode Card */}
      <section className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-500/15 border border-transparent dark:border-teal-400/20 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
            {theme === 'dark' ? (
              <Moon className="w-5 h-5" />
            ) : (
              <Sun className="w-5 h-5" />
            )}
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
              Appearance
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Switch between Light Mode and Dark Mode across the entire app.
            </p>
          </div>
        </div>

        <SlidingSegmentedControl
          ariaLabel="Color theme"
          equalWidth
          variant="sheet"
          value={theme}
          onChange={(next) => onToggleTheme(next)}
          className="w-full sm:w-auto shrink-0"
          buttonClassName="min-h-[42px] px-4 py-2 gap-1.5"
          options={[
            {
              value: 'light',
              label: (
                <>
                  <Sun className="w-4 h-4 shrink-0" />
                  <span>Light</span>
                </>
              ),
            },
            {
              value: 'dark',
              label: (
                <>
                  <Moon className="w-4 h-4 shrink-0" />
                  <span>Dark</span>
                </>
              ),
            },
          ]}
        />
      </section>

      {/* Compact Google Sheets Sync Card — opens dedicated Link / Manage page */}
      <section className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] px-4 py-3.5 sm:px-5 sm:py-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-500/15 border border-teal-200/70 dark:border-teal-400/20 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
              {trip.googleSheet ? (
                <Cloud className="w-4 h-4" />
              ) : (
                <CloudOff className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-display text-sm font-bold text-slate-950 dark:text-white leading-tight truncate">
                  Google Sheets Sync
                </h2>
                {renderSyncBadge()}
              </div>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {trip.googleSheet
                  ? trip.googleSheet.spreadsheetTitle ||
                    trip.googleSheet.ownerEmail ||
                    'Linked for live sync'
                  : 'Sync live & share read-only dashboard'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {trip.googleSheet && (
              <a
                href={buildCanonicalSheetUrl(trip.googleSheet.spreadsheetId)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open Trip Dashboard in Google Sheets"
                className="min-h-[38px] min-w-[38px] rounded-xl border border-slate-200 dark:border-white/[0.10] bg-white dark:bg-[#192231] hover:bg-slate-50 dark:hover:bg-[#222D40] text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            <button
              type="button"
              onClick={() => setShowSheetsPage(true)}
              className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                trip.googleSheet
                  ? 'border border-teal-200 dark:border-teal-400/30 bg-teal-50/70 dark:bg-teal-500/10 hover:bg-teal-100 dark:hover:bg-teal-500/20 text-teal-800 dark:text-teal-300'
                  : 'bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white'
              }`}
            >
              <span>{trip.googleSheet ? 'Manage' : 'Link Now'}</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>
        </div>
      </section>

      {/* Direct Excel Sync Card */}
      <section className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-5 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
              5-Tab Excel Workbook Sync
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
              Offline on-device generation &amp; import with live Excel formulas across Settings, Pool Contributions, Common Expense Log, Expense &amp; Summary, and Settlement &amp; Live Report.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenHelp}
            className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-white/[0.10] bg-slate-50 dark:bg-[#192231] hover:bg-slate-100 dark:hover:bg-[#222D40] text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5 shrink-0 whitespace-nowrap"
          >
            <HelpCircle className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <span>Field Guide</span>
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
          onChange={handleImportFile}
          className="hidden"
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            disabled={busyExcel}
            onClick={() => handleDownloadOrShare('download')}
            className="min-h-[48px] px-4 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>Download Excel (.xlsx)</span>
          </button>

          <button
            type="button"
            disabled={busyExcel}
            onClick={() => handleDownloadOrShare('share')}
            className="min-h-[48px] px-4 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-[#1E293B] dark:hover:bg-[#28354A] dark:border dark:border-white/[0.10] disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <Share2 className="w-4 h-4 shrink-0" />
            <span>Share Excel (.xlsx)</span>
          </button>

          <button
            type="button"
            disabled={busyExcel}
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[48px] px-4 py-3 rounded-xl border border-slate-300 dark:border-white/[0.10] bg-white dark:bg-[#192231] hover:bg-slate-50 dark:hover:bg-[#222D40] text-slate-800 dark:text-slate-100 text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <span>Import Excel (.xls / .xlsx)</span>
          </button>

          <button
            type="button"
            onClick={onBackToAllTrips}
            className="min-h-[48px] px-4 py-3 rounded-xl border border-slate-300 dark:border-white/[0.10] bg-slate-50 dark:bg-[#192231] hover:bg-slate-100 dark:hover:bg-[#222D40] text-slate-800 dark:text-slate-100 text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <FolderOpen className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <span>All Saved Trips / New Trip</span>
          </button>

          <button
            type="button"
            onClick={handleShareSiteInvite}
            className="min-h-[46px] px-4 py-2.5 rounded-xl border border-teal-200 dark:border-teal-400/25 bg-teal-50/75 dark:bg-teal-500/10 hover:bg-teal-100/80 dark:hover:bg-teal-500/20 text-teal-900 dark:text-teal-200 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <Share2 className="w-4 h-4 text-teal-700 dark:text-teal-300 shrink-0" />
            <span>Share App Invite Link</span>
          </button>

          <a
            href="https://forms.gle/Nnpv5G4ggEgiDK4Z9"
            target="_blank"
            rel="noopener noreferrer"
            data-press="button"
            className="min-h-[46px] px-4 py-2.5 rounded-xl border border-slate-300 dark:border-white/[0.10] bg-white dark:bg-[#192231] hover:bg-slate-50 dark:hover:bg-[#222D40] text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <MessageSquarePlus className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <span>Send Feedback</span>
          </a>

          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="sm:col-span-2 min-h-[44px] px-4 py-2.5 rounded-xl border border-rose-200 dark:border-rose-500/25 bg-rose-50/70 dark:bg-rose-500/10 hover:bg-rose-100 dark:hover:bg-rose-500/20 text-rose-800 dark:text-rose-300 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Trash2 className="w-4 h-4" />
              <span>Delete This Trip Permanently</span>
            </button>
          ) : (
            <div className="sm:col-span-2 flex items-center gap-2 animate-pop-in">
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="flex-1 min-h-[44px] rounded-xl border border-slate-300 dark:border-white/[0.10] bg-white dark:bg-[#192231] text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Keep Trip
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmReset(false);
                  onDeleteTrip();
                }}
                className="flex-1 min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
              >
                Confirm Delete Trip
              </button>
            </div>
          )}
        </div>

        <div className="pt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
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

        <div className="pt-3 border-t border-slate-100 dark:border-white/[0.07] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <span className="text-xs text-slate-500 dark:text-slate-400">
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
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-teal-50 dark:bg-teal-500/15 hover:bg-teal-100 dark:hover:bg-teal-500/25 text-teal-800 dark:text-teal-300 border border-teal-200/80 dark:border-teal-400/25 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download Konkan Sample (.xlsx)</span>
          </button>
        </div>
      </section>

      {/* Trip Name & Currency */}
      <section className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-5 sm:p-6 space-y-4">
        <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
          Trip Details
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="settings-trip-name"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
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
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-700/20 dark:focus:ring-teal-400/25 focus:border-teal-700 dark:focus:border-teal-400"
            />
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Currency Symbol
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {CURRENCY_OPTIONS.map((sym) => (
                <button
                  key={sym}
                  type="button"
                  onClick={() =>
                    onUpdateTrip((prev) => ({ ...prev, currency: sym }))
                  }
                  className={`min-h-[44px] min-w-[44px] px-2.5 rounded-xl text-sm font-semibold border transition-colors ${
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
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Member / Family CRUD */}
        <section className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
                Leads &amp; People Under Lead
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Up to {MAX_SLOTS} slots · Syncs all splits &amp; dropdowns
              </p>
            </div>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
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

          {/* Simplified Add Lead + Under-Head Box */}
          <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-[#0E141E] p-3.5 space-y-3">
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
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500"
            />

            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                People under lead
              </span>
              <span className="text-xs font-semibold text-teal-800 dark:text-teal-400 tabular-nums">
                {underHeads === 0
                  ? '1 Lead only = 1 head'
                  : `1 Lead + ${underHeads} under = ${1 + underHeads} heads`}
              </span>
            </div>

            <div className="space-y-2">
              <div className="grid grid-cols-5 gap-1.5">
                {[0, 1, 2, 3, 4].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setUnderHeads(preset)}
                    className={`min-h-[44px] px-1 rounded-xl text-xs font-semibold border transition-colors ${
                      underHeads === preset
                        ? 'bg-teal-700 dark:bg-teal-600 text-white border-teal-700 dark:border-teal-500'
                        : 'bg-white dark:bg-[#192231] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/[0.08] hover:bg-slate-100 dark:hover:bg-[#222D40]'
                    }`}
                  >
                    {preset === 0 ? 'Solo' : `+${preset}`}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Custom people under lead
                </span>
                <div className="flex items-center border border-slate-300 dark:border-white/[0.12] rounded-xl bg-white dark:bg-[#0B0F17] h-[44px]">
                  <button
                    type="button"
                    onClick={() => setUnderHeads((h) => Math.max(0, h - 1))}
                    aria-label="Decrease people under lead"
                    className="min-w-[44px] h-full flex items-center justify-center text-slate-600 dark:text-slate-300"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="number"
                    inputMode="numeric"
                    autoComplete="off"
                    min={0}
                    max={29}
                    value={underHeads}
                    onChange={(e) =>
                      setUnderHeads(
                        Math.max(0, Math.min(29, Number(e.target.value) || 0)),
                      )
                    }
                    aria-label="Custom people under lead"
                    className="w-10 text-center text-sm font-bold font-display text-slate-900 dark:text-white bg-transparent focus:outline-none tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => setUnderHeads((h) => Math.min(29, h + 1))}
                    aria-label="Increase people under lead"
                    className="min-w-[44px] h-full flex items-center justify-center text-slate-600 dark:text-slate-300"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleAddMember}
              disabled={trip.members.length >= MAX_SLOTS}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-[#1E293B] dark:hover:bg-[#28354A] dark:border dark:border-white/[0.10] disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4" />
              <span>
                Add Lead ({1 + underHeads}{' '}
                {1 + underHeads === 1 ? 'head' : 'heads'})
              </span>
            </button>
          </div>

          {/* Member Rows */}
          <ul className="divide-y divide-slate-100 dark:divide-white/[0.06] border border-slate-200 dark:border-white/[0.08] rounded-xl overflow-hidden">
            {trip.members.map((m, idx) => {
              const under = Math.max(0, m.defaultHeadcount - 1);
              const { ms, hasPending } = getMemberPendingInfo(m.id);
              const deleteBlocked = hasPending || trip.members.length <= 1;
              return (
                <li
                  key={m.id}
                  className="px-3.5 py-2.5 bg-white dark:bg-[#131A26] flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span className="font-mono text-xs font-semibold text-slate-400 dark:text-slate-500 tabular-nums shrink-0 w-5">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    {editingMemberId === m.id ? (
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
                          className="flex-1 min-w-0 min-h-[36px] px-2.5 py-1 rounded-lg border border-teal-600 dark:border-teal-400 bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveMemberName(m)}
                          className="min-h-[36px] px-2.5 rounded-lg bg-teal-700 dark:bg-teal-600 text-white text-xs font-semibold"
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMemberId(m.id);
                          setEditingMemberName(m.name);
                        }}
                        className="text-left min-w-0 py-0.5"
                      >
                        <span className="block text-sm font-medium text-slate-950 dark:text-white hover:text-teal-700 dark:hover:text-teal-400 truncate">
                          {m.name}
                        </span>
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {under === 0
                            ? 'Solo lead · 1 head'
                            : `1 lead + ${under} under = ${m.defaultHeadcount} heads`}
                          {hasPending && ms && (
                            <span className="text-amber-700 dark:text-amber-400 font-medium">
                              {' · '}Pending ({ms.liveStatusLabel})
                            </span>
                          )}
                        </span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleMemberHeadDelta(m, -1)}
                      aria-label={`Decrease headcount for ${m.name}`}
                      className="min-h-[44px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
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
                      className="min-h-[44px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => requestDeleteMember(m)}
                      aria-disabled={deleteBlocked}
                      title={
                        hasPending
                          ? `Cannot delete ${m.name}: pending settlement exists`
                          : trip.members.length <= 1
                            ? 'At least one active member is required'
                            : `Remove ${m.name}`
                      }
                      aria-label={`Remove ${m.name}`}
                      className={`min-h-[44px] min-w-[36px] flex items-center justify-center rounded-lg ${
                        deleteBlocked
                          ? 'text-slate-300 dark:text-slate-600 cursor-not-allowed'
                          : 'text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15'
                      }`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        {/* Category Manager */}
        <section className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
                Expense Categories
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tap any category to rename, or delete unused categories · Up to {MAX_SLOTS} slots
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
                          className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/[0.12] bg-slate-50 dark:bg-[#192231] text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={handleClearAllCategories}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-[11px] font-semibold text-white"
                        >
                          {usedCatsCount > 0 ? 'Clear Unused' : 'Confirm Clear'}
                        </button>
                      </div>
                    );
                  }

                  return (
                    <button
                      type="button"
                      onClick={() => {
                        if (unusedCatsCount === 0) {
                          const msg =
                            'Cannot clear categories — every category has recorded expense transactions. Reassign or delete those expenses first.';
                          setCategoryNotice({ type: 'error', text: msg });
                          setStatusNotice({ type: 'error', text: msg });
                          return;
                        }
                        setConfirmClearCategories(true);
                      }}
                      aria-disabled={unusedCatsCount === 0}
                      className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-semibold whitespace-nowrap transition-colors ${
                        unusedCatsCount === 0
                          ? 'border-slate-200 dark:border-white/[0.08] bg-slate-100/70 dark:bg-white/[0.04] text-slate-400 dark:text-slate-500 cursor-not-allowed'
                          : 'border-rose-200 dark:border-rose-500/25 bg-rose-50/70 dark:bg-rose-500/10 hover:bg-rose-100 dark:hover:bg-rose-500/20 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {usedCatsCount > 0 && unusedCatsCount > 0
                        ? 'Clear Unused'
                        : 'Clear All'}
                    </button>
                  );
                })()}
              {missingGeneralCategories.length > 0 &&
                trip.categories.length < MAX_SLOTS && (
                  <button
                    type="button"
                    onClick={handleAddGeneralDefaults}
                    className="min-h-[34px] px-2.5 py-1 rounded-lg border border-teal-200 dark:border-teal-400/25 bg-teal-50 dark:bg-teal-500/15 hover:bg-teal-100 dark:hover:bg-teal-500/25 text-[11px] font-semibold text-teal-800 dark:text-teal-300 whitespace-nowrap transition-colors"
                  >
                    + Add General
                  </button>
                )}
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                {trip.categories.length}/{MAX_SLOTS}
              </span>
            </div>
          </div>

          {categoryNotice && (
            <div
              className={`flex items-start gap-2 p-3 rounded-xl border text-xs font-medium ${
                categoryNotice.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-900 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-800 dark:text-rose-200'
              }`}
            >
              {categoryNotice.type === 'success' ? (
                <Check className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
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
              className="flex-1 min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500"
            />
            <button
              type="button"
              onClick={handleAddCategory}
              disabled={trip.categories.length >= MAX_SLOTS}
              className="min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-[#1E293B] dark:hover:bg-[#28354A] dark:border dark:border-white/[0.10] disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Add
            </button>
          </div>

          {trip.categories.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 dark:border-white/[0.12] bg-slate-50/70 dark:bg-[#0E141E] py-6 px-4 text-center space-y-1">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                No categories configured
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Add your own categories above—only your categories will appear when logging expenses.
              </p>
            </div>
          ) : (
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
                      <span className="font-mono text-xs font-semibold text-slate-400 dark:text-slate-500 tabular-nums shrink-0 w-5">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      {editingCatIndex === idx ? (
                        <div className="flex items-center gap-1.5 flex-1 min-w-0">
                          <input
                            type="text"
                            autoComplete="off"
                            value={editingCatName}
                            onChange={(e) => setEditingCatName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveCategoryName(idx);
                              if (e.key === 'Escape') setEditingCatIndex(null);
                            }}
                            autoFocus
                            className="flex-1 min-w-0 min-h-[36px] px-2.5 py-1 rounded-lg border border-teal-600 dark:border-teal-400 bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-white"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveCategoryName(idx)}
                            className="min-h-[36px] px-2.5 rounded-lg bg-teal-700 dark:bg-teal-600 text-white text-xs font-semibold"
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
                          <span className="block text-sm font-medium text-slate-950 dark:text-white hover:text-teal-700 dark:hover:text-teal-400 truncate">
                            {cat}
                          </span>
                          {isInUse && (
                            <span className="block text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              {txCount}{' '}
                              {txCount === 1 ? 'transaction' : 'transactions'} ·
                              Cannot delete
                            </span>
                          )}
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleDeleteCategory(idx)}
                      aria-disabled={isInUse}
                      title={
                        isInUse
                          ? `Cannot delete "${cat}": ${txCount} expense transaction(s) use this category`
                          : `Delete category ${cat}`
                      }
                      aria-label={`Delete category ${cat}`}
                      className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg shrink-0 ${
                        isInUse
                          ? 'text-slate-300 dark:text-slate-600 cursor-not-allowed'
                          : 'text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15'
                      }`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
        </>
      )}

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
        {pendingDeleteMember && (() => {
          const id = pendingDeleteMember.id;
          const poolCount = trip.poolDeposits.filter((d) => d.memberId === id).length;
          const paidCount = trip.expenses.filter((e) => e.paidBy === id).length;
          const settledCount = trip.settledTransfers.filter(
            (s) => s.fromId === id || s.toId === id,
          ).length;
          return (
            <div className="space-y-3">
              <div className="rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 p-4 flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <div className="space-y-1.5 text-xs text-rose-900 dark:text-rose-200 leading-relaxed">
                  <p className="font-semibold text-sm text-rose-950 dark:text-rose-100">
                    Are you sure you want to remove {pendingDeleteMember.name}?
                  </p>
                  <p>
                    This action cannot be undone and will automatically recalculate every remaining member&apos;s balance:
                  </p>
                  <ul className="list-disc list-inside space-y-1 pt-1">
                    <li>
                      Removes <strong>{poolCount}</strong> pool deposit(s) recorded under {pendingDeleteMember.name}.
                    </li>
                    <li>
                      Reassigns <strong>{paidCount}</strong> direct expense(s) paid by them to <strong>Common Pool</strong>.
                    </li>
                    <li>
                      Removes <strong>{settledCount}</strong> settlement transfer(s) involving them and drops their headcount from all bills.
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          );
        })()}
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
        subtitle={
          pendingMemberUpdate?.type === 'add'
            ? `${pendingMemberUpdate.member.name} · ${pendingMemberUpdate.member.defaultHeadcount} ${
                pendingMemberUpdate.member.defaultHeadcount === 1 ? 'head' : 'heads'
              }`
            : pendingMemberUpdate
              ? pendingMemberUpdate.member.name
              : ''
        }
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
              disabled={
                pendingMemberUpdate?.type === 'headcount' &&
                pendingMemberUpdate.nextHeadcount ===
                  pendingMemberUpdate.member.defaultHeadcount
              }
              className="flex-1 min-h-[48px] rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-40 text-white text-xs sm:text-sm font-semibold"
            >
              {pendingMemberUpdate?.type === 'add'
                ? 'Yes, Add Member'
                : 'Yes, Update Member'}
            </button>
          </div>
        }
      >
        {pendingMemberUpdate && (() => {
          const fullGroupCount = trip.expenses.filter(
            (e) => !e.isPartialSplit,
          ).length;

          if (pendingMemberUpdate.type === 'add') {
            const { member } = pendingMemberUpdate;
            return (
              <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 p-4 flex items-start gap-3">
                <Users className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1.5 text-xs text-amber-950 dark:text-amber-200 leading-relaxed">
                  <p className="font-semibold text-sm dark:text-amber-100">
                    Add {member.name} ({member.defaultHeadcount}{' '}
                    {member.defaultHeadcount === 1 ? 'head' : 'heads'}) to this trip?
                  </p>
                  <p>
                    {fullGroupCount > 0
                      ? `All ${fullGroupCount} existing Full Group bill(s) and live balances will automatically recalculate to include ${member.name}.`
                      : 'They will appear immediately in all expense payers, pool deposits, and split lists.'}
                  </p>
                </div>
              </div>
            );
          }

          if (pendingMemberUpdate.type === 'rename') {
            const { member, nextName } = pendingMemberUpdate;
            return (
              <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 p-4 flex items-start gap-3">
                <Users className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1.5 text-xs text-amber-950 dark:text-amber-200 leading-relaxed">
                  <p className="font-semibold text-sm dark:text-amber-100">
                    Rename &ldquo;{member.name}&rdquo; to &ldquo;{nextName}&rdquo;?
                  </p>
                  <p>
                    This updates the lead&apos;s name across all existing expenses, pool deposits, reports, and settlement transfers.
                  </p>
                </div>
              </div>
            );
          }

          const { member, nextHeadcount } = pendingMemberUpdate;
          const nextUnder = Math.max(0, nextHeadcount - 1);
          return (
            <div className="space-y-3">
              <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 p-4 flex items-start gap-3">
                <Users className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1.5 text-xs text-amber-950 dark:text-amber-200 leading-relaxed">
                  <p className="font-semibold text-sm dark:text-amber-100">
                    Update {member.name}&apos;s headcount from{' '}
                    <strong>{member.defaultHeadcount}</strong> to{' '}
                    <strong>{nextHeadcount}</strong>?
                  </p>
                  <p>
                    {fullGroupCount > 0
                      ? `Changing family headcount will automatically recalculate shares across ${fullGroupCount} Full Group bill(s) and update everyone's settlement balance.`
                      : 'Future Full Group bills will split using this updated headcount.'}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-[#0E141E] px-3.5 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    New Headcount
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {nextUnder === 0
                      ? 'Solo lead · 1 head'
                      : `1 lead + ${nextUnder} under = ${nextHeadcount} heads`}
                  </p>
                </div>
                <div className="flex items-center border border-slate-300 dark:border-white/[0.12] rounded-xl bg-white dark:bg-[#0B0F17] h-[44px] shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setPendingMemberUpdate({
                        type: 'headcount',
                        member,
                        nextHeadcount: Math.max(1, nextHeadcount - 1),
                      })
                    }
                    aria-label="Decrease new headcount"
                    className="min-w-[44px] h-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="w-8 text-center text-sm font-bold font-display tabular-nums text-slate-900 dark:text-white">
                    {nextHeadcount}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setPendingMemberUpdate({
                        type: 'headcount',
                        member,
                        nextHeadcount: Math.min(30, nextHeadcount + 1),
                      })
                    }
                    aria-label="Increase new headcount"
                    className="min-w-[44px] h-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
      </BottomSheet>

      {/* Explicit User Confirmation Sheet for Google Sheets API Actions */}
      <BottomSheet
        open={Boolean(pendingSheetAction)}
        onClose={() => !busySheet && setPendingSheetAction(null)}
        title={
          pendingSheetAction?.type === 'create_and_link'
            ? 'Create & Link Google Sheet?'
            : pendingSheetAction?.type === 'manual_push'
              ? 'Update Linked Google Sheet?'
              : pendingSheetAction?.type === 'link_existing_push'
                ? 'Overwrite & Link Google Sheet?'
                : pendingSheetAction?.type === 'pull_from_sheet'
                  ? 'Replace App Trip from Google Sheet?'
                  : 'Unlink Google Sheet?'
        }
        subtitle={
          pendingSheetAction?.type === 'create_and_link'
            ? `${trip.tripName} — TripLedger`
            : pendingSheetAction && 'title' in pendingSheetAction
              ? pendingSheetAction.title
              : trip.googleSheet?.spreadsheetTitle || trip.tripName
        }
        footer={
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={busySheet}
              onClick={() => setPendingSheetAction(null)}
              className="flex-1 min-h-[48px] rounded-xl border border-slate-300 dark:border-white/[0.10] bg-white dark:bg-[#192231] text-slate-800 dark:text-slate-200 text-xs sm:text-sm font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busySheet}
              onClick={executePendingSheetAction}
              className={`flex-1 min-h-[48px] rounded-xl text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 ${
                pendingSheetAction?.type === 'unlink_sheet'
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500'
              }`}
            >
              {busySheet && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {busySheet
                  ? 'Working...'
                  : pendingSheetAction?.type === 'unlink_sheet'
                    ? 'Confirm Unlink'
                    : pendingSheetAction?.type === 'pull_from_sheet'
                      ? 'Confirm Pull from Sheet'
                      : 'Confirm & Sync Sheet'}
              </span>
            </button>
          </div>
        }
      >
        {pendingSheetAction && (
          <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 p-4 text-xs sm:text-sm text-amber-950 dark:text-amber-100 leading-relaxed space-y-1.5">
            {pendingSheetAction.type === 'create_and_link' && (
              <>
                <p className="font-semibold">
                  Create a formatted Google Sheet named &ldquo;{trip.tripName} — TripLedger&rdquo; in your Google Drive?
                </p>
                <p>
                  It opens on a protected read-only <strong>Trip Dashboard</strong> front tab (live KPIs, Who Pays Whom, balances, categories &amp; recent bills) plus the 5 TripLedger data tabs. Future edits sync continuously while signed in.
                </p>
              </>
            )}
            {pendingSheetAction.type === 'manual_push' && (
              <>
                <p className="font-semibold">
                  Overwrite the Trip Dashboard &amp; all 5 data tabs in &ldquo;{trip.googleSheet?.spreadsheetTitle || trip.tripName}&rdquo; with your current app data?
                </p>
                <p>
                  This updates Trip Dashboard, Settings, Pool Contributions, Common Expense Log, Expense &amp; Summary, and Settlement &amp; Live Report in Google Sheets.
                </p>
              </>
            )}
            {pendingSheetAction.type === 'link_existing_push' && (
              <>
                <p className="font-semibold">
                  Write &ldquo;{trip.tripName}&rdquo; into &ldquo;{pendingSheetAction.title}&rdquo; and enable continuous live sync?
                </p>
                <p>
                  The protected read-only <strong>Trip Dashboard</strong> front tab will be created/updated alongside the 5 TripLedger data tabs with this trip&apos;s current data.
                </p>
              </>
            )}
            {pendingSheetAction.type === 'pull_from_sheet' && (
              <>
                <p className="font-semibold">
                  Load &ldquo;{pendingSheetAction.title}&rdquo; from Google Sheets into this trip?
                </p>
                <p>
                  Your current local trip view will be replaced with the members, pool deposits, expenses, and settlements stored in that spreadsheet, and live sync will link to it.
                </p>
              </>
            )}
            {pendingSheetAction.type === 'unlink_sheet' && (
              <>
                <p className="font-semibold">
                  Stop live Google Sheets sync for &ldquo;{trip.tripName}&rdquo;?
                </p>
                <p>
                  Your trip stays open locally and the existing spreadsheet remains safely in your Google Drive, but future edits will no longer update it.
                </p>
              </>
            )}
          </div>
        )}
      </BottomSheet>
    </div>
  );
};
