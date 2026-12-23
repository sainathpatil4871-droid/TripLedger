import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Cloud,
  Compass,
  Download,
  FileSpreadsheet,
  FolderOpen,
  HardDrive,
  HelpCircle,
  KeyRound,
  Loader2,
  LogOut,
  MessageSquarePlus,
  Minus,
  Moon,
  Play,
  Plus,
  PlusCircle,
  Receipt,
  RefreshCw,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import heroCoastalImg from '../assets/images/hero_road.webp';
import {
  CURRENCY_OPTIONS,
  DEFAULT_CATEGORIES,
  MAX_SLOTS,
  MemberSlot,
  TripState,
  UserInviteSummary,
} from '../types/trip';
import { computeTripAnalytics, formatAmount } from '../utils/calculations';
import { normalizeLobbyCode } from '../utils/firestoreTrips';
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
import { BrandLogo } from './BrandLogo';
import { GoogleSignInButton } from './GoogleSignInButton';
import { SlidingSegmentedControl } from './SlidingSegmentedControl';

interface OnboardingSetupProps {
  savedTrips: TripState[];
  cloudTrips?: TripState[];
  pendingInvites?: UserInviteSummary[];
  loadingCloud?: boolean;
  theme: ThemeMode;
  googleSession: GoogleSessionSnapshot;
  onGoogleSignIn: () => Promise<void>;
  onGoogleSignOut: () => Promise<void>;
  onPublishSavedTripToCloud: (tripId: string) => Promise<void>;
  onAcceptInvite: (invite: UserInviteSummary) => Promise<void>;
  onDeclineInvite: (invite: UserInviteSummary) => Promise<void>;
  onEnterLobby: (lobbyCode: string) => Promise<string | null>;
  onRefreshCloud?: () => Promise<void>;
  onToggleTheme: (nextTheme?: ThemeMode) => void;
  onOpenTrip: (tripId: string, isCloud?: boolean) => void;
  onDeleteSavedTrip: (tripId: string, isCloud?: boolean) => Promise<void> | void;
  onCreateTrip: (
    trip: TripState,
    options?: { syncToCloud?: boolean },
  ) => Promise<void> | void;
  onImportTrip: (trip: TripState) => void;
  onOpenHelp: () => void;
}

type SetupView = 'welcome' | 'basics' | 'members' | 'cloud' | 'lobby';
type SamplePreviewTab = 'headcounts' | 'splits' | 'transfers';

const WORKFLOW_STEPS = [
  {
    num: '01',
    icon: Users,
    title: 'Family Leads & Headcounts',
    body: 'Add each family lead plus everyone travelling under them. Solo riders count as 1 head; a family of 4 counts as 1 lead + 3 under.',
  },
  {
    num: '02',
    icon: SlidersHorizontal,
    title: 'Pool Advances & Partial Splits',
    body: 'Track upfront pool cash alongside direct out-of-pocket bills. Lock partial rides or room splits strictly between 0 and each family’s headcount.',
  },
  {
    num: '03',
    icon: FileSpreadsheet,
    title: 'Minimum Transfers & 5-Tab Excel',
    body: 'Settle balances with the fewest Who-Pays-Whom payments and export a formula-ready 5-tab Excel workbook or PDF report anytime.',
  },
];

export const OnboardingSetup: React.FC<OnboardingSetupProps> = ({
  savedTrips,
  cloudTrips = [],
  pendingInvites = [],
  loadingCloud = false,
  theme,
  googleSession = { user: null, ready: true, isSignedIn: false },
  onGoogleSignIn,
  onGoogleSignOut,
  onPublishSavedTripToCloud,
  onAcceptInvite,
  onDeclineInvite,
  onEnterLobby,
  onRefreshCloud,
  onToggleTheme,
  onOpenTrip,
  onDeleteSavedTrip,
  onCreateTrip,
  onImportTrip,
  onOpenHelp,
}) => {
  const [view, setView] = useState<SetupView>('welcome');
  const [tripName, setTripName] = useState('');
  const [currency, setCurrency] = useState('₹');
  const [customCurrency, setCustomCurrency] = useState('');
  const [members, setMembers] = useState<MemberSlot[]>([]);
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberUpi, setNewMemberUpi] = useState('');
  const [underHeads, setUnderHeads] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [importing, setImporting] = useState(false);
  const [pendingDeleteTrip, setPendingDeleteTrip] = useState<{
    trip: TripState;
    isCloud: boolean;
  } | null>(null);
  const [deletingTrip, setDeletingTrip] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [animateView, setAnimateView] = useState(false);
  const [sampleTab, setSampleTab] = useState<SamplePreviewTab>('headcounts');
  const [openStepNum, setOpenStepNum] = useState<string>('01');

  // Cloud Sync & Live Trip Lobby states
  const [newTripSyncToCloud, setNewTripSyncToCloud] = useState(false);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [publishingTripId, setPublishingTripId] = useState<string | null>(null);
  const [inviteBusyId, setInviteBusyId] = useState<string | null>(null);
  const [cloudNotice, setCloudNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Lobby Entry states (zero sign-in required)
  const [lobbyCodeInput, setLobbyCodeInput] = useState('');
  const [lobbyBusy, setLobbyBusy] = useState(false);
  const [lobbyError, setLobbyError] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);

  const samplePreview = useMemo(() => {
    const trip = createKonkanSampleTrip();
    const analytics = computeTripAnalytics(trip);
    const poolAdvanceByMember: Record<string, number> = {};
    for (const dep of trip.poolDeposits) {
      poolAdvanceByMember[dep.memberId] =
        (poolAdvanceByMember[dep.memberId] ?? 0) + dep.amount;
    }
    const memberNameById: Record<string, string> = {
      'Common Pool': 'Common Pool',
    };
    for (const m of trip.members) {
      memberNameById[m.id] = m.name;
    }
    return { trip, analytics, poolAdvanceByMember, memberNameById };
  }, []);

  const navigateSetupView = (nextView: SetupView) => {
    setAnimateView(true);
    setView(nextView);
  };

  const handleShareSite = async () => {
    try {
      const outcome = await shareTripLedgerSite();
      setShareFeedback(
        outcome === 'shared' ? 'Invite shared' : 'Formatted invite copied',
      );
      window.setTimeout(() => setShareFeedback(null), 2600);
    } catch {
      // Cancelled by user
    }
  };

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [view]);

  const activeCurrency = customCurrency.trim() || currency;
  const supportsUpi = isInrCurrency(activeCurrency);

  const startNewTripWizard = () => {
    setTripName('');
    setCurrency('₹');
    setCustomCurrency('');
    setMembers([]);
    setNewMemberName('');
    setNewMemberUpi('');
    setUnderHeads(0);
    setNewTripSyncToCloud(false);
    setErrorMsg('');
    navigateSetupView('basics');
  };

  const handleContinueToMembers = (e: React.FormEvent) => {
    e.preventDefault();
    if (!tripName.trim()) {
      setErrorMsg('Please enter a Trip Name to continue.');
      return;
    }
    setErrorMsg('');
    navigateSetupView('members');
  };

  const handleAddMember = () => {
    const trimmed = newMemberName.trim();
    if (!trimmed) {
      setErrorMsg('Enter a family lead or member name before adding.');
      return;
    }
    if (members.length >= MAX_SLOTS) {
      setErrorMsg(`Maximum ${MAX_SLOTS} member slots reached.`);
      return;
    }
    if (members.some((m) => m.name.toLowerCase() === trimmed.toLowerCase())) {
      setErrorMsg(`"${trimmed}" is already added.`);
      return;
    }
    const cleanUpi = supportsUpi ? normalizeUpiId(newMemberUpi) : '';
    if (cleanUpi && !isValidUpiId(cleanUpi)) {
      setErrorMsg('Enter a valid UPI ID (example: name@okaxis) or leave it blank.');
      return;
    }
    const totalForLead = 1 + Math.max(0, underHeads);
    const nextMember: MemberSlot = {
      id: createId('mem'),
      name: trimmed,
      defaultHeadcount: totalForLead,
      ...(cleanUpi ? { upiId: cleanUpi, upiVerified: true } : {}),
    };
    setMembers((prev) => [...prev, nextMember]);
    setNewMemberName('');
    setNewMemberUpi('');
    setUnderHeads(0);
    setErrorMsg('');
  };

  const handleUpdateHeads = (id: string, delta: number) => {
    setMembers((prev) =>
      prev.map((m) =>
        m.id === id
          ? {
              ...m,
              defaultHeadcount: Math.max(1, Math.min(30, m.defaultHeadcount + delta)),
            }
          : m,
      ),
    );
  };

  const handleRemoveMember = (id: string) => {
    setMembers((prev) => prev.filter((m) => m.id !== id));
  };

  const handleStartTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTripName = tripName.trim();
    if (!cleanTripName) {
      setErrorMsg('Please enter a Trip Name to get started.');
      setView('basics');
      return;
    }

    const finalMembers = [...members];
    const pendingName = newMemberName.trim();
    if (
      pendingName &&
      finalMembers.length < MAX_SLOTS &&
      !finalMembers.some((m) => m.name.toLowerCase() === pendingName.toLowerCase())
    ) {
      const cleanUpi = supportsUpi ? normalizeUpiId(newMemberUpi) : '';
      if (cleanUpi && !isValidUpiId(cleanUpi)) {
        setErrorMsg('Enter a valid UPI ID (example: name@okaxis) or leave it blank.');
        return;
      }
      finalMembers.push({
        id: createId('mem'),
        name: pendingName,
        defaultHeadcount: 1 + Math.max(0, underHeads),
        ...(cleanUpi ? { upiId: cleanUpi, upiVerified: true } : {}),
      });
    }

    if (finalMembers.length === 0) {
      setErrorMsg('Add at least one member or family lead to track expenses.');
      return;
    }

    const trip: TripState = {
      id: createId('trip'),
      tripName: cleanTripName,
      currency: activeCurrency,
      members: finalMembers,
      categories: [...DEFAULT_CATEGORIES],
      poolDeposits: [],
      expenses: [],
      settledTransfers: [],
      updatedAt: new Date().toISOString(),
    };

    setErrorMsg('');
    if (newTripSyncToCloud) {
      setCloudBusy(true);
      try {
        if (!googleSession.isSignedIn) {
          await onGoogleSignIn();
        }
        await onCreateTrip(trip, { syncToCloud: true });
      } catch (err) {
        setErrorMsg(formatGoogleAuthError(err));
      } finally {
        setCloudBusy(false);
      }
      return;
    }

    await onCreateTrip(trip, { syncToCloud: false });
  };

  const handleWelcomeGoogleSignIn = async () => {
    setCloudNotice(null);
    setCloudBusy(true);
    try {
      await onGoogleSignIn();
      setCloudNotice({
        type: 'success',
        text: 'Signed in with Google. Your trips can now sync across all your devices.',
      });
    } catch (err) {
      setCloudNotice({
        type: 'error',
        text: formatGoogleAuthError(err),
      });
    } finally {
      setCloudBusy(false);
    }
  };

  const handlePublishLocalTrip = async (localTrip: TripState) => {
    setCloudNotice(null);
    setPublishingTripId(localTrip.id);
    try {
      if (!googleSession.isSignedIn) {
        await onGoogleSignIn();
      }
      await onPublishSavedTripToCloud(localTrip.id);
      setCloudNotice({
        type: 'success',
        text: `"${localTrip.tripName}" is now synced to the cloud with a live Trip Lobby.`,
      });
    } catch (err) {
      setCloudNotice({
        type: 'error',
        text: formatGoogleAuthError(err),
      });
    } finally {
      setPublishingTripId(null);
    }
  };

  const handleEnterLobbySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = normalizeLobbyCode(lobbyCodeInput);
    if (code.length < 6) {
      setLobbyError('Enter the Lobby code shared by your trip organizer (e.g., 7K2M-9P4X).');
      return;
    }
    setLobbyError('');
    setLobbyBusy(true);
    try {
      const err = await onEnterLobby(code);
      if (err) {
        setLobbyError(err);
      }
    } catch (err) {
      setLobbyError(formatGoogleAuthError(err));
    } finally {
      setLobbyBusy(false);
    }
  };

  const handleConfirmDeleteTrip = async () => {
    if (!pendingDeleteTrip) return;
    setDeletingTrip(true);
    try {
      await onDeleteSavedTrip(pendingDeleteTrip.trip.id, pendingDeleteTrip.isCloud);
      setPendingDeleteTrip(null);
    } catch (err) {
      setCloudNotice({
        type: 'error',
        text: formatGoogleAuthError(err),
      });
      setPendingDeleteTrip(null);
    } finally {
      setDeletingTrip(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setImporting(true);
    try {
      const { importTripFromExcel } = await import('../utils/excelWorkbook');
      const imported = await importTripFromExcel(file);
      onImportTrip(imported);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not read Excel workbook. Ensure it follows the 5-tab TripLedger format.',
      );
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const totalHeads = members.reduce((sum, m) => sum + m.defaultHeadcount, 0);

  return (
    <div className="relative min-h-dvh bg-[#F5F7F8] dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 flex flex-col overflow-x-hidden">
      {/* Subtle Ambient Backdrop Glow on Welcome */}
      {view === 'welcome' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-gradient-to-b from-teal-500/[0.06] via-teal-500/[0.02] to-transparent dark:from-teal-400/[0.08] dark:via-teal-500/[0.02] dark:to-transparent"
        />
      )}

      {/* Shared Hidden File Input for Excel Import */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Sticky Top Bar (Left Wordmark, Right Shortcuts + Theme Toggle + New Trip on Welcome) */}
      <header className="bg-white/90 dark:bg-[#0B0F17]/90 backdrop-blur-xl border-b border-slate-200/80 dark:border-white/[0.08] pt-safe sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-4">
          {view === 'welcome' ? (
            <>
              {/* Left: Brand Wordmark */}
              <a
                href="#top"
                onClick={(e) => {
                  e.preventDefault();
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="font-display text-xl font-bold tracking-tight text-slate-950 dark:text-white whitespace-nowrap shrink-0 flex items-center gap-2.5"
              >
                <BrandLogo size={30} className="rounded-lg shadow-sm" />
                <span>TripLedger</span>
              </a>

              {/* Center: Navigation Shortcuts (Clean single-line typography) */}
              <nav
                aria-label="Landing sections"
                className="hidden md:flex items-center gap-6 lg:gap-7 text-sm font-medium text-slate-600 dark:text-slate-300"
              >
                {(savedTrips.length > 0 || cloudTrips.length > 0) && (
                  <a
                    href="#saved-trips"
                    className="hover:text-teal-700 dark:hover:text-teal-300 transition-colors whitespace-nowrap shrink-0"
                  >
                    My Trips
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => navigateSetupView('lobby')}
                  className="hover:text-teal-700 dark:hover:text-teal-300 transition-colors whitespace-nowrap shrink-0"
                >
                  Enter Lobby
                </button>
                <a
                  href="#how-it-works"
                  className="hover:text-teal-700 dark:hover:text-teal-300 transition-colors whitespace-nowrap shrink-0"
                >
                  How It Works
                </a>
                <a
                  href="#sample-trip"
                  className="hover:text-teal-700 dark:hover:text-teal-300 transition-colors whitespace-nowrap shrink-0"
                >
                  Sample Trip
                </a>
                <button
                  type="button"
                  onClick={onOpenHelp}
                  className="hover:text-teal-700 dark:hover:text-teal-300 transition-colors whitespace-nowrap shrink-0"
                >
                  Field Guide
                </button>
              </nav>

              {/* Right Group: Theme Toggle + Primary CTA */}
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onToggleTheme()}
                  aria-label={
                    theme === 'dark'
                      ? 'Switch to light mode'
                      : 'Switch to dark mode'
                  }
                  title={
                    theme === 'dark'
                      ? 'Switch to light mode'
                      : 'Switch to dark mode'
                  }
                  className="h-10 w-10 rounded-full border border-slate-200/90 dark:border-white/[0.10] bg-white dark:bg-[#192231] hover:bg-slate-100 dark:hover:bg-[#222D40] text-slate-700 dark:text-slate-200 flex items-center justify-center transition-colors shrink-0"
                >
                  {theme === 'dark' ? (
                    <Sun className="w-4 h-4 text-amber-400" />
                  ) : (
                    <Moon className="w-4 h-4 text-slate-700" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={onOpenHelp}
                  aria-label="Open help guide"
                  className="md:hidden h-10 w-10 rounded-full text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#192231] flex items-center justify-center transition-colors shrink-0"
                >
                  <HelpCircle className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                </button>
                <button
                  type="button"
                  onClick={startNewTripWizard}
                  className="min-h-[40px] px-4 py-2 rounded-full bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors shadow-sm"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>New Trip</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  navigateSetupView(view === 'members' ? 'basics' : 'welcome');
                }}
                className="min-h-[42px] -ml-2 px-2.5 rounded-xl text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#192231] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>
                  {view === 'members'
                    ? 'Trip Details'
                    : view === 'cloud' || view === 'lobby'
                      ? 'Home'
                      : 'Welcome'}
                </span>
              </button>

              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                {view === 'basics'
                  ? 'Step 01 of 02'
                  : view === 'members'
                    ? 'Step 02 of 02'
                    : view === 'lobby'
                      ? 'Enter Trip Lobby'
                      : 'Cloud Sync'}
              </span>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onToggleTheme()}
                  aria-label={
                    theme === 'dark'
                      ? 'Switch to light mode'
                      : 'Switch to dark mode'
                  }
                  className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200/90 dark:border-white/[0.10] bg-slate-50/90 dark:bg-[#192231] hover:bg-slate-100 dark:hover:bg-[#222D40] text-slate-700 dark:text-slate-200 flex items-center justify-center transition-colors"
                >
                  {theme === 'dark' ? (
                    <Sun className="w-4 h-4 text-amber-400" />
                  ) : (
                    <Moon className="w-4 h-4 text-slate-700" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={onOpenHelp}
                  className="min-h-[40px] px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#192231] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                >
                  <HelpCircle className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                  <span>Help</span>
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      <main
        id="top"
        className="relative flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-9 lg:py-11 pb-[calc(3rem+env(safe-area-inset-bottom,0px))]"
      >
        {errorMsg && view === 'welcome' && (
          <div className="mb-6 flex items-start gap-2.5 p-4 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/25 text-rose-800 dark:text-rose-200 text-xs font-medium">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* VIEW 1: EDITORIAL WELCOME & LANDING PAGE */}
        {view === 'welcome' && (
          <div
            className={`space-y-12 sm:space-y-16 ${
              animateView ? 'animate-panel-enter' : ''
            }`}
          >
            {/* Centered Hero Section */}
            <section className="max-w-3xl mx-auto text-center space-y-5 sm:space-y-6 pt-1 sm:pt-4">
              <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-white dark:bg-[#131A26] border border-slate-200/90 dark:border-white/[0.10] shadow-xs text-[11px] sm:text-xs font-medium text-slate-700 dark:text-slate-300">
                <Compass className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                <span className="sm:hidden">Offline Family Expense Ledger</span>
                <span className="hidden sm:inline">
                  Offline Group &amp; Family Expense Ledger · Zero account setup
                </span>
              </div>

              <h1 className="font-display text-[clamp(2rem,4.6vw,3.35rem)] font-bold tracking-tight text-slate-950 dark:text-white text-balance leading-[1.08]">
                Split Group Travel Bills Fairly By Family Headcount
              </h1>

              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl mx-auto">
                Track common pool advances, full-group or partial rider bills, and live Who-Pays-Whom settlements—saved privately on your device with 5-tab formula Excel and PDF reports.
              </p>

              {/* Hero CTAs */}
              <div className="pt-1 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={startNewTripWizard}
                  className="min-h-[48px] px-6 py-3 rounded-full bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors shadow-sm shadow-teal-900/15 whitespace-nowrap"
                >
                  <PlusCircle className="w-4 h-4 shrink-0" />
                  <span>Create a New Trip</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setLobbyError('');
                    navigateSetupView('lobby');
                  }}
                  className="min-h-[48px] px-5 py-3 rounded-full border border-teal-200 dark:border-teal-400/30 bg-teal-50/80 dark:bg-teal-500/10 hover:bg-teal-100 dark:hover:bg-teal-500/20 text-teal-800 dark:text-teal-300 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                >
                  <KeyRound className="w-4 h-4 shrink-0" />
                  <span>Enter Trip Lobby</span>
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={importing}
                  className="min-h-[48px] px-5 py-3 rounded-full border border-slate-200/90 dark:border-white/[0.12] bg-white dark:bg-[#131A26] hover:bg-slate-50 dark:hover:bg-[#192231] text-slate-800 dark:text-slate-100 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                  <span>
                    {importing ? 'Reading Workbook...' : 'Import Excel'}
                  </span>
                </button>

                <a
                  href="#sample-trip"
                  className="hidden sm:inline-flex min-h-[44px] px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-300 items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <span>Sample</span>
                  <ArrowDown className="w-3.5 h-3.5 shrink-0" />
                </a>
              </div>

              {/* Quantitative Metrics Strip */}
              <div className="pt-3 max-w-xl mx-auto grid grid-cols-3 gap-4 sm:gap-8">
                <div>
                  <p className="font-display text-lg sm:text-2xl font-bold text-slate-950 dark:text-white tabular-nums">
                    Up to 20
                  </p>
                  <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Family leads &amp; riders
                  </p>
                </div>
                <div>
                  <p className="font-display text-lg sm:text-2xl font-bold text-slate-950 dark:text-white tabular-nums">
                    5-Tab
                  </p>
                  <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Live Excel &amp; PDF export
                  </p>
                </div>
                <div>
                  <p className="font-display text-lg sm:text-2xl font-bold text-slate-950 dark:text-white tabular-nums">
                    100%
                  </p>
                  <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Offline on-device vault
                  </p>
                </div>
              </div>
            </section>

            {/* Pending Co-Editor Invites (shown right on Home when signed in) */}
            {pendingInvites.length > 0 && (
              <section className="bg-teal-50/80 dark:bg-teal-500/10 rounded-2xl border border-teal-200/90 dark:border-teal-400/25 p-4 sm:p-5 space-y-3">
                <div className="flex items-center gap-2 text-teal-900 dark:text-teal-200">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <h2 className="font-display text-sm sm:text-base font-bold">
                    Pending Co-Editor {pendingInvites.length === 1 ? 'Invite' : 'Invites'}
                  </h2>
                </div>
                <div className="space-y-2">
                  {pendingInvites.map((inv) => {
                    const isBusy = inviteBusyId === inv.tripId;
                    return (
                      <div
                        key={inv.tripId}
                        className="rounded-xl bg-white dark:bg-[#131A26] border border-teal-200/70 dark:border-teal-400/20 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-950 dark:text-white truncate">
                            {inv.tripName}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Invited by {inv.ownerName} as Co-Editor
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setInviteBusyId(inv.tripId);
                              try {
                                await onDeclineInvite(inv);
                              } finally {
                                setInviteBusyId(null);
                              }
                            }}
                            className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-white/[0.10] bg-white dark:bg-[#192231] text-xs font-semibold text-slate-700 dark:text-slate-200"
                          >
                            Decline
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setInviteBusyId(inv.tripId);
                              try {
                                await onAcceptInvite(inv);
                              } finally {
                                setInviteBusyId(null);
                              }
                            }}
                            className="min-h-[38px] px-3.5 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                            <span>Accept &amp; Open</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Cloud & Local Saved Trips Vault */}
            {(cloudTrips.length > 0 || savedTrips.length > 0) && (
              <section id="saved-trips" className="space-y-4 scroll-mt-20">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
                  <div>
                    <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-950 dark:text-white">
                      Your Trips
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                      {cloudTrips.length > 0 && (
                        <>
                          {cloudTrips.length} synced to cloud
                          {savedTrips.length > 0 ? ' · ' : ''}
                        </>
                      )}
                      {savedTrips.length > 0 && (
                        <>{savedTrips.length} stored on this device</>
                      )}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Cloud Trips */}
                  {cloudTrips.map((saved) => {
                    const updatedDate = saved.updatedAt
                      ? new Date(saved.updatedAt).toLocaleDateString(undefined, {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })
                      : '';
                    const isOwner = saved.cloud?.role === 'owner';
                    const headCount = saved.members.reduce(
                      (s, m) => s + m.defaultHeadcount,
                      0,
                    );

                    return (
                      <div
                        key={`cloud-${saved.id}`}
                        className="bg-white dark:bg-[#131A26] rounded-2xl border border-teal-200/80 dark:border-teal-400/20 shadow-sm dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] p-5 flex flex-col justify-between gap-5 hover:border-teal-500/60 dark:hover:border-teal-400/45 transition-colors"
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div className="min-w-0 space-y-1.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="font-display text-lg font-bold text-slate-950 dark:text-white truncate">
                                {saved.tripName}
                              </h3>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200/80 dark:border-emerald-400/25 text-[10px] font-semibold text-emerald-800 dark:text-emerald-300">
                                <Cloud className="w-3 h-3 shrink-0" />
                                <span>{isOwner ? 'Cloud · Owner' : 'Cloud · Co-Editor'}</span>
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                              <span>
                                {saved.members.length}{' '}
                                {saved.members.length === 1 ? 'lead' : 'leads'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{headCount} heads</span>
                              {saved.cloud?.lobbyCode && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono font-semibold text-teal-700 dark:text-teal-300">
                                    {saved.cloud.lobbyCode}
                                  </span>
                                </>
                              )}
                              {updatedDate && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{updatedDate}</span>
                                </>
                              )}
                            </div>
                          </div>
                          <span className="text-xs font-semibold text-slate-400 dark:text-slate-500 shrink-0">
                            {saved.currency}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 pt-3.5 border-t border-slate-100 dark:border-white/[0.06]">
                          <button
                            type="button"
                            onClick={() => onOpenTrip(saved.id, true)}
                            className="flex-1 min-h-[44px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                          >
                            <FolderOpen className="w-4 h-4 shrink-0" />
                            <span>Open Cloud Trip</span>
                          </button>
                          {isOwner && (
                            <button
                              type="button"
                              onClick={() =>
                                setPendingDeleteTrip({ trip: saved, isCloud: true })
                              }
                              aria-label={`Permanently delete ${saved.tripName}`}
                              className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-slate-200 dark:border-white/[0.10] bg-white dark:bg-[#192231] hover:bg-rose-50 dark:hover:bg-rose-500/15 hover:border-rose-200 dark:hover:border-rose-500/30 text-slate-500 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-300 flex items-center justify-center transition-colors shrink-0"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {/* Local Saved Trips */}
                  {savedTrips.map((saved) => {
                    const stats = computeTripAnalytics(saved);
                    const updatedDate = saved.updatedAt
                      ? new Date(saved.updatedAt).toLocaleDateString(undefined, {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })
                      : '';
                    const isPublishing = publishingTripId === saved.id;

                    return (
                      <div
                        key={saved.id}
                        className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] shadow-sm dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] p-5 flex flex-col justify-between gap-5 hover:border-teal-500/40 dark:hover:border-teal-400/30 transition-colors"
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div className="min-w-0 space-y-1.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="font-display text-lg font-bold text-slate-950 dark:text-white truncate">
                                {saved.tripName}
                              </h3>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 dark:bg-white/[0.06] text-[10px] font-medium text-slate-600 dark:text-slate-400">
                                <HardDrive className="w-3 h-3 shrink-0" />
                                <span>Local Only</span>
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                              <span>
                                {stats.activeLeadsCount}{' '}
                                {stats.activeLeadsCount === 1 ? 'lead' : 'leads'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{stats.defaultTotalTravellers} heads</span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {saved.expenses.length}{' '}
                                {saved.expenses.length === 1 ? 'bill' : 'bills'}
                              </span>
                              {updatedDate && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{updatedDate}</span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <span className="block text-[11px] font-medium text-slate-400 dark:text-slate-500">
                              Total Spend
                            </span>
                            <span className="text-lg font-bold font-display tabular-nums text-slate-950 dark:text-white">
                              {formatAmount(stats.totalTripExpense, saved.currency)}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 pt-3.5 border-t border-slate-100 dark:border-white/[0.06]">
                          <button
                            type="button"
                            onClick={() => onOpenTrip(saved.id, false)}
                            className="flex-1 min-h-[44px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                          >
                            <FolderOpen className="w-4 h-4 shrink-0" />
                            <span>Open Trip</span>
                          </button>
                          <button
                            type="button"
                            disabled={isPublishing || cloudBusy}
                            onClick={() => handlePublishLocalTrip(saved)}
                            className="min-h-[44px] px-3.5 rounded-xl border border-teal-200 dark:border-teal-400/30 bg-teal-50/70 dark:bg-teal-500/10 hover:bg-teal-100 dark:hover:bg-teal-500/20 disabled:opacity-50 text-teal-800 dark:text-teal-300 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                          >
                            {isPublishing ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                            ) : (
                              <Cloud className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span>{isPublishing ? 'Syncing...' : 'Sync to Cloud'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setPendingDeleteTrip({ trip: saved, isCloud: false })
                            }
                            aria-label={`Delete ${saved.tripName}`}
                            className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-slate-200 dark:border-white/[0.10] bg-white dark:bg-[#192231] hover:bg-rose-50 dark:hover:bg-rose-500/15 hover:border-rose-200 dark:hover:border-rose-500/30 text-slate-500 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-300 flex items-center justify-center transition-colors shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Compact Live Lobby + Cloud Sync Bar */}
            <section
              id="cloud-sync"
              className="grid grid-cols-1 md:grid-cols-2 gap-3 scroll-mt-20"
            >
              {/* Join Trip Lobby (no sign-in) */}
              <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] shadow-xs px-4 py-3.5 sm:px-5 sm:py-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-500/15 border border-teal-200/70 dark:border-teal-400/25 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display text-sm font-bold text-slate-950 dark:text-white leading-tight truncate">
                      Join a Trip Lobby
                    </h2>
                    <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      Live read-only view · No sign-in required
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setLobbyError('');
                    navigateSetupView('lobby');
                  }}
                  className="min-h-[38px] px-3.5 rounded-xl border border-teal-200 dark:border-teal-400/30 bg-teal-50/70 dark:bg-teal-500/10 hover:bg-teal-100 dark:hover:bg-teal-500/20 text-teal-800 dark:text-teal-300 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  <span>Enter Code</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </button>
              </div>

              {/* Cloud Sync (Google Sign-In) */}
              <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] shadow-xs px-4 py-3.5 sm:px-5 sm:py-4 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-500/15 border border-teal-200/70 dark:border-teal-400/25 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
                      <Cloud className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="font-display text-sm font-bold text-slate-950 dark:text-white leading-tight truncate">
                        Cloud Sync
                      </h2>
                      <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {googleSession.isSignedIn
                          ? `${googleSession.user?.email || 'Signed in'} · ${cloudTrips.length} cloud ${cloudTrips.length === 1 ? 'trip' : 'trips'}`
                          : 'Sign in once to sync across devices'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigateSetupView('cloud')}
                    className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                      googleSession.isSignedIn
                        ? 'border border-teal-200 dark:border-teal-400/30 bg-teal-50/70 dark:bg-teal-500/10 hover:bg-teal-100 dark:hover:bg-teal-500/20 text-teal-800 dark:text-teal-300'
                        : 'bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white'
                    }`}
                  >
                    <span>{googleSession.isSignedIn ? 'Manage' : 'Sign In'}</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </button>
                </div>

                {cloudNotice && (
                  <div
                    className={`flex items-start gap-2 px-3 py-2 rounded-xl border text-xs font-medium animate-pop-in ${
                      cloudNotice.type === 'success'
                        ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-900 dark:text-emerald-200'
                        : 'bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-800 dark:text-rose-200'
                    }`}
                  >
                    {cloudNotice.type === 'success' ? (
                      <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    )}
                    <span>{cloudNotice.text}</span>
                  </div>
                )}
              </div>
            </section>

            {/* Interactive Konkan Centerpiece Showcase Card */}
            <section
              id="sample-trip"
              aria-label="Live Sample Preview"
              className="scroll-mt-20"
            >
              <div className="bg-white dark:bg-[#131A26] rounded-3xl border border-slate-200/90 dark:border-white/[0.08] shadow-[0_12px_36px_-18px_rgba(15,23,42,0.12)] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05),0_20px_44px_-20px_rgba(0,0,0,0.75)] overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
                {/* Left Scenic Media Panel */}
                <div className="lg:col-span-5 relative aspect-[16/10] sm:aspect-[16/9] lg:aspect-auto lg:min-h-[470px] bg-[#0E141E] overflow-hidden">
                  {!heroImgFailed ? (
                    <img
                      src={heroCoastalImg}
                      alt="Sunlit coastal highway overlooking turquoise sea during a family road trip"
                      width={900}
                      height={672}
                      fetchPriority="high"
                      loading="eager"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImgFailed(true)}
                      className="w-full h-full object-cover lg:absolute lg:inset-0"
                    />
                  ) : (
                    <div className="w-full h-full lg:absolute lg:inset-0 bg-gradient-to-br from-teal-900 via-[#0E141E] to-[#0B0F17] flex items-center justify-center">
                      <Compass className="w-14 h-14 text-teal-400/50" />
                    </div>
                  )}

                  <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-black/25" />

                  {/* Top Badges */}
                  <div className="absolute top-3.5 inset-x-3.5 sm:top-4 sm:inset-x-4 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-950/75 backdrop-blur-md border border-white/15 text-[11px] font-semibold text-white">
                      <Compass className="w-3 h-3 text-teal-300 shrink-0" />
                      <span className="sm:hidden">Live Sample</span>
                      <span className="hidden sm:inline">Live Sample Preview</span>
                    </span>

                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/20 backdrop-blur-md border border-emerald-300/35 text-[11px] font-semibold text-emerald-200">
                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                      <span>Auto-Balanced</span>
                    </span>
                  </div>

                  {/* Bottom Title + Desktop Summary Bar */}
                  <div className="absolute inset-x-4 bottom-4 sm:inset-x-5 sm:bottom-5 text-white">
                    <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-white">
                      Konkan Coastal Road Trip
                    </h2>
                    <p className="text-xs text-slate-200 tabular-nums mt-0.5">
                      {samplePreview.analytics.activeLeadsCount} family leads ·{' '}
                      {samplePreview.analytics.defaultTotalTravellers}{' '}
                      travellers · {samplePreview.trip.expenses.length} shared
                      &amp; partial bills
                    </p>

                    <div className="hidden lg:grid grid-cols-2 gap-4 pt-3.5 mt-3.5 border-t border-white/20 text-xs">
                      <div>
                        <span className="block text-[11px] text-slate-300">
                          Pool Fund
                        </span>
                        <span className="font-display text-sm font-bold tabular-nums text-white">
                          {formatAmount(
                            samplePreview.analytics.totalPoolCollected,
                            samplePreview.trip.currency,
                          )}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[11px] text-slate-300">
                          Direct Paid
                        </span>
                        <span className="font-display text-sm font-bold tabular-nums text-white">
                          {formatAmount(
                            samplePreview.analytics.directOutOfPocket,
                            samplePreview.trip.currency,
                          )}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Right Interactive Sample Ledger & Actions */}
                <div className="lg:col-span-7 p-4 sm:p-6 lg:p-7 flex flex-col justify-between gap-4 sm:gap-5">
                  {/* Mobile Compact Summary Strip */}
                  <div className="grid grid-cols-2 gap-3 lg:hidden">
                    <div className="rounded-xl bg-slate-50 dark:bg-[#0E141E] border border-slate-200/80 dark:border-white/[0.08] p-3">
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                        Pool Fund
                      </span>
                      <span className="font-display text-base font-bold tabular-nums text-slate-950 dark:text-white mt-0.5 block">
                        {formatAmount(
                          samplePreview.analytics.totalPoolCollected,
                          samplePreview.trip.currency,
                        )}
                      </span>
                    </div>
                    <div className="rounded-xl bg-slate-50 dark:bg-[#0E141E] border border-slate-200/80 dark:border-white/[0.08] p-3">
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                        Direct Paid
                      </span>
                      <span className="font-display text-base font-bold tabular-nums text-slate-950 dark:text-white mt-0.5 block">
                        {formatAmount(
                          samplePreview.analytics.directOutOfPocket,
                          samplePreview.trip.currency,
                        )}
                      </span>
                    </div>
                  </div>

                  {/* Tablet / Desktop Interactive Tabbed Sample Ledger */}
                  <div className="hidden md:flex flex-col gap-3.5 flex-1">
                    <SlidingSegmentedControl
                      ariaLabel="Konkan sample data preview tabs"
                      value={sampleTab}
                      onChange={setSampleTab}
                      variant="sheet"
                      className="w-fit"
                      buttonClassName="px-3.5 py-1.5 min-h-[36px] gap-1.5"
                      options={[
                        {
                          value: 'headcounts',
                          label: (
                            <>
                              <Users className="w-3.5 h-3.5 shrink-0" />
                              <span>Family Headcounts</span>
                            </>
                          ),
                        },
                        {
                          value: 'splits',
                          label: (
                            <>
                              <Receipt className="w-3.5 h-3.5 shrink-0" />
                              <span>Pool &amp; Splits</span>
                            </>
                          ),
                        },
                        {
                          value: 'transfers',
                          label: (
                            <>
                              <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                              <span>Who-Pays-Whom</span>
                            </>
                          ),
                        },
                      ]}
                    />

                    <div
                      key={sampleTab}
                      className="rounded-2xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/50 dark:bg-[#0E141E]/70 overflow-hidden animate-panel-enter"
                    >
                      {sampleTab === 'headcounts' && (
                        <>
                          <div className="grid grid-cols-12 gap-2 px-4 py-2.5 border-b border-slate-200/70 dark:border-white/[0.07] text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            <span className="col-span-6">Family Lead</span>
                            <span className="col-span-3 text-center">
                              Headcount
                            </span>
                            <span className="col-span-3 text-right">
                              Pool Advance
                            </span>
                          </div>
                          <div className="divide-y divide-slate-200/60 dark:divide-white/[0.06] bg-white dark:bg-[#131A26]">
                            {samplePreview.trip.members.map((m) => {
                              const under = Math.max(0, m.defaultHeadcount - 1);
                              const advance =
                                samplePreview.poolAdvanceByMember[m.id] ?? 0;
                              return (
                                <div
                                  key={m.id}
                                  className="grid grid-cols-12 gap-2 items-center px-4 py-2.5"
                                >
                                  <div className="col-span-6 min-w-0">
                                    <p className="text-xs sm:text-sm font-semibold text-slate-950 dark:text-white truncate">
                                      {m.name}
                                    </p>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                      {under === 0
                                        ? '1 solo head'
                                        : `1 lead + ${under} under`}
                                    </p>
                                  </div>
                                  <div className="col-span-3 flex justify-center">
                                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-teal-50 dark:bg-teal-500/15 border border-teal-200/70 dark:border-teal-400/20 text-[11px] font-semibold text-teal-800 dark:text-teal-300 tabular-nums">
                                      {m.defaultHeadcount}{' '}
                                      {m.defaultHeadcount === 1
                                        ? 'head'
                                        : 'heads'}
                                    </span>
                                  </div>
                                  <div className="col-span-3 text-right font-display text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                                    {formatAmount(
                                      advance,
                                      samplePreview.trip.currency,
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </>
                      )}

                      {sampleTab === 'splits' && (
                        <>
                          <div className="grid grid-cols-12 gap-2 px-4 py-2.5 border-b border-slate-200/70 dark:border-white/[0.07] text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            <span className="col-span-6">Expense &amp; Payer</span>
                            <span className="col-span-3 text-center">
                              Split Scope
                            </span>
                            <span className="col-span-3 text-right">Amount</span>
                          </div>
                          <div className="divide-y divide-slate-200/60 dark:divide-white/[0.06] bg-white dark:bg-[#131A26]">
                            {samplePreview.analytics.expensesComputed
                              .slice(0, 5)
                              .map(({ expense, totalHeads }) => (
                                <div
                                  key={expense.id}
                                  className="grid grid-cols-12 gap-2 items-center px-4 py-2.5"
                                >
                                  <div className="col-span-6 min-w-0">
                                    <p className="text-xs sm:text-sm font-semibold text-slate-950 dark:text-white truncate">
                                      {expense.description}
                                    </p>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                      Paid by{' '}
                                      {samplePreview.memberNameById[
                                        expense.paidBy
                                      ] ?? 'Common Pool'}
                                    </p>
                                  </div>
                                  <div className="col-span-3 flex justify-center">
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-100 dark:bg-white/[0.07] text-[11px] font-medium text-slate-700 dark:text-slate-200 tabular-nums whitespace-nowrap">
                                      {expense.isPartialSplit
                                        ? `Partial · ${totalHeads}h`
                                        : `All · ${totalHeads}h`}
                                    </span>
                                  </div>
                                  <div className="col-span-3 text-right font-display text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                                    {formatAmount(
                                      expense.amount,
                                      samplePreview.trip.currency,
                                    )}
                                  </div>
                                </div>
                              ))}
                          </div>
                        </>
                      )}

                      {sampleTab === 'transfers' && (
                        <>
                          <div className="grid grid-cols-12 gap-2 px-4 py-2.5 border-b border-slate-200/70 dark:border-white/[0.07] text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            <span className="col-span-7">
                              Minimum Transfer Plan
                            </span>
                            <span className="col-span-2 text-center">Status</span>
                            <span className="col-span-3 text-right">Amount</span>
                          </div>
                          <div className="divide-y divide-slate-200/60 dark:divide-white/[0.06] bg-white dark:bg-[#131A26]">
                            {samplePreview.analytics.allTransfers
                              .slice(0, 5)
                              .map((t) => (
                                <div
                                  key={t.key}
                                  className="grid grid-cols-12 gap-2 items-center px-4 py-2.5"
                                >
                                  <div className="col-span-7 min-w-0 flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-950 dark:text-white">
                                    <span className="truncate">{t.fromName}</span>
                                    <ArrowRight className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                                    <span className="truncate">{t.toName}</span>
                                  </div>
                                  <div className="col-span-2 flex justify-center">
                                    {t.status === 'Paid / Settled' ? (
                                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                                        <CheckCircle2 className="w-3 h-3 shrink-0" />
                                        <span>Paid</span>
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                                        <Clock className="w-3 h-3 shrink-0" />
                                        <span>Due</span>
                                      </span>
                                    )}
                                  </div>
                                  <div className="col-span-3 text-right font-display text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                                    {formatAmount(
                                      t.amount,
                                      samplePreview.trip.currency,
                                    )}
                                  </div>
                                </div>
                              ))}
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Helper Text + Sample Action Buttons */}
                  <div className="space-y-3">
                    <p className="hidden md:block text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      Test partial splits, pool deductions, and 5-tab Excel formulas without affecting your own saved trips.
                    </p>
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => onImportTrip(createKonkanSampleTrip())}
                        className="min-h-[44px] px-5 py-2.5 rounded-full bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                        <span>Load Konkan Sample</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const { exportTripExcel } = await import(
                            '../utils/excelWorkbook'
                          );
                          const sample = createKonkanSampleTrip();
                          await exportTripExcel(sample, 'download');
                        }}
                        className="min-h-[44px] px-4 py-2.5 rounded-full border border-slate-200/90 dark:border-white/[0.12] bg-white dark:bg-[#192231] hover:bg-slate-50 dark:hover:bg-[#222D40] text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                        <span>Sample .xlsx</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Workflow Architecture Two-Column Accordion Section */}
            <section
              id="how-it-works"
              className="pt-2 sm:pt-4 border-t border-slate-200/75 dark:border-white/[0.07] scroll-mt-20"
            >
              <div className="pt-8 sm:pt-10 grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-12 items-start">
                <div className="lg:col-span-5 space-y-2.5">
                  <p className="text-[11px] font-semibold tracking-wider uppercase text-teal-700 dark:text-teal-400">
                    Workflow Architecture
                  </p>
                  <h2 className="font-display text-2xl sm:text-[1.75rem] font-bold text-slate-950 dark:text-white leading-tight text-balance">
                    Built for multi-family trips from day one to final settlement
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Every family travels with different headcounts, shared pool cash, and occasional side activities. TripLedger keeps the math transparent for everyone.
                  </p>
                </div>

                <div className="lg:col-span-7 space-y-3">
                  {WORKFLOW_STEPS.map((step) => {
                    const Icon = step.icon;
                    const isOpen = openStepNum === step.num;
                    return (
                      <div
                        key={step.num}
                        className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] shadow-xs dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] overflow-hidden transition-colors"
                      >
                        <button
                          type="button"
                          data-press="subtle"
                          aria-expanded={isOpen}
                          onClick={() =>
                            setOpenStepNum((prev) =>
                              prev === step.num ? '' : step.num,
                            )
                          }
                          className="w-full text-left px-4 sm:px-5 py-4 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-white/[0.02] transition-colors"
                        >
                          <div className="flex items-center gap-3.5 min-w-0">
                            <span className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-500/15 border border-teal-200/70 dark:border-teal-400/20 flex items-center justify-center text-teal-700 dark:text-teal-300 shrink-0">
                              <Icon className="w-4 h-4" />
                            </span>
                            <span className="font-display text-sm sm:text-base font-bold text-slate-950 dark:text-white truncate">
                              {step.title}
                            </span>
                          </div>
                          <ChevronDown
                            className={`hidden md:block w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0 transition-transform duration-200 ${
                              isOpen ? 'rotate-180 text-teal-700 dark:text-teal-400' : ''
                            }`}
                          />
                        </button>

                        <div
                          className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                            isOpen
                              ? 'grid-rows-[1fr] opacity-100'
                              : 'grid-rows-[1fr] opacity-100 md:grid-rows-[0fr] md:opacity-0'
                          }`}
                        >
                          <div className="overflow-hidden">
                            <p className="px-4 sm:px-5 pb-4 pl-[4.15rem] sm:pl-[4.4rem] text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                              {step.body}
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* Quiet Footer */}
            <footer className="pt-6 border-t border-slate-200/80 dark:border-white/[0.08] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
              <div className="flex items-center gap-2.5 flex-wrap">
                <BrandLogo size={22} className="rounded-md" />
                <span className="font-display font-semibold text-slate-700 dark:text-slate-200">
                  TripLedger
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                  ·
                </span>
                <span>
                  Offline on-device storage · Zero account setup · 5-Tab Excel &amp; PDF reports
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                  ·
                </span>
                <a
                  href="/privacy.html"
                  className="font-medium text-slate-600 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-400 underline underline-offset-2 transition-colors"
                >
                  Privacy Policy
                </a>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                  ·
                </span>
                <a
                  href="/terms.html"
                  className="font-medium text-slate-600 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-400 underline underline-offset-2 transition-colors"
                >
                  Terms
                </a>
              </div>

              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
                <a
                  href="https://forms.gle/Nnpv5G4ggEgiDK4Z9"
                  target="_blank"
                  rel="noopener noreferrer"
                  data-press="button"
                  className="min-h-[38px] px-3.5 py-1.5 rounded-full border border-slate-200/90 dark:border-white/[0.10] bg-white dark:bg-[#192231] hover:bg-slate-50 dark:hover:bg-[#222D40] text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                >
                  <MessageSquarePlus className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                  <span>Send Feedback</span>
                </a>

                <button
                  type="button"
                  onClick={handleShareSite}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-full border border-slate-200/90 dark:border-white/[0.10] bg-white dark:bg-[#192231] hover:bg-slate-50 dark:hover:bg-[#222D40] text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                >
                  {shareFeedback ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="text-emerald-700 dark:text-emerald-300">
                        {shareFeedback}
                      </span>
                    </>
                  ) : (
                    <>
                      <Share2 className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                      <span className="sm:hidden">Share</span>
                      <span className="hidden sm:inline">Share TripLedger</span>
                    </>
                  )}
                </button>
              </div>
            </footer>
          </div>
        )}

        {/* VIEW 2: CREATE TRIP STEP 1 — TRIP BASICS */}
        {view === 'basics' && (
          <form
            onSubmit={handleContinueToMembers}
            autoComplete="off"
            className="max-w-xl mx-auto bg-white dark:bg-[#131A26] rounded-3xl border border-slate-200/90 dark:border-white/[0.08] shadow-sm dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] p-6 sm:p-8 space-y-6 animate-panel-enter"
          >
            <div>
              <p className="text-xs font-semibold text-teal-700 dark:text-teal-400 tabular-nums">
                Step 01 of 02 · Trip Basics
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-950 dark:text-white mt-1 text-balance">
                Name your new trip
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                Give your trip a clear name and select the currency symbol for all bills and reports.
              </p>
            </div>

            {errorMsg && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/25 text-rose-800 dark:text-rose-200 text-xs font-medium">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="space-y-5">
              <div>
                <label
                  htmlFor="setup-trip-name"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Trip Name
                </label>
                <input
                  id="setup-trip-name"
                  type="text"
                  autoComplete="off"
                  autoFocus
                  value={tripName}
                  onChange={(e) => setTripName(e.target.value)}
                  placeholder="e.g., Goa Road Trip, Family Vacation"
                  className="w-full min-h-[48px] px-4 py-2.5 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-700/20 dark:focus:ring-teal-500/25 focus:border-teal-700 dark:focus:border-teal-500"
                />
              </div>

              <div>
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Currency Symbol
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {CURRENCY_OPTIONS.map((sym) => {
                    const active = currency === sym && !customCurrency.trim();
                    return (
                      <button
                        key={sym}
                        type="button"
                        onClick={() => {
                          setCurrency(sym);
                          setCustomCurrency('');
                        }}
                        className={`min-h-[44px] min-w-[48px] px-3 rounded-xl text-sm font-semibold border transition-colors ${
                          active
                            ? 'bg-teal-700 dark:bg-teal-600 text-white border-teal-700 dark:border-teal-600'
                            : 'bg-slate-50 dark:bg-[#192231] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/[0.10] hover:bg-slate-100 dark:hover:bg-[#222D40]'
                        }`}
                      >
                        {sym}
                      </button>
                    );
                  })}
                  <input
                    type="text"
                    autoComplete="off"
                    maxLength={4}
                    value={customCurrency}
                    onChange={(e) => setCustomCurrency(e.target.value)}
                    placeholder="Other"
                    aria-label="Custom currency symbol"
                    className="w-20 min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-white/[0.12] bg-slate-50 dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-[#0B0F17] focus:outline-none focus:ring-2 focus:ring-teal-700/20 dark:focus:ring-teal-500/25 focus:border-teal-700 dark:focus:border-teal-500"
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-white/[0.06] space-y-1">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {DEFAULT_CATEGORIES.length} General Expense Categories Included
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {DEFAULT_CATEGORIES.join(' · ')}
                </p>
              </div>
            </div>

            <button
              type="submit"
              className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 active:scale-[0.99] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all shadow-sm"
            >
              <span>Continue to Add Leads</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}

        {/* VIEW 3: CREATE TRIP STEP 2 — ADD LEADS & PEOPLE UNDER LEAD */}
        {view === 'members' && (
          <form
            onSubmit={handleStartTrip}
            autoComplete="off"
            className="max-w-2xl mx-auto bg-white dark:bg-[#131A26] rounded-3xl border border-slate-200/90 dark:border-white/[0.08] shadow-sm dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] p-6 sm:p-8 space-y-6 animate-panel-enter"
          >
            {/* Trip Summary Bar */}
            <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-white/[0.06]">
              <div className="min-w-0">
                <p className="text-xs font-medium text-teal-700 dark:text-teal-400 tabular-nums">
                  Step 02 of 02 · New Trip
                </p>
                <p className="font-display text-lg font-bold text-slate-950 dark:text-white truncate mt-0.5">
                  {tripName.trim()} ({activeCurrency})
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  navigateSetupView('basics');
                }}
                className="min-h-[40px] px-3.5 rounded-xl bg-slate-100 dark:bg-[#192231] hover:bg-slate-200/70 dark:hover:bg-[#222D40] border border-transparent dark:border-white/[0.08] text-xs font-semibold text-slate-800 dark:text-slate-200 shrink-0 transition-colors"
              >
                Edit Name
              </button>
            </div>

            <div className="flex items-start justify-between gap-3">
              <div>
                <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-950 dark:text-white">
                  Add Leads &amp; Headcounts
                </h1>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                  Add each family lead and how many people are joining under them.
                </p>
              </div>
              <span className="text-xs font-semibold text-teal-800 dark:text-teal-300 tabular-nums shrink-0 pt-1">
                {members.length}/{MAX_SLOTS} · {totalHeads} heads
              </span>
            </div>

            {errorMsg && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/25 text-rose-800 dark:text-rose-200 text-xs font-medium">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Lead + Under-Head Entry Box */}
            <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-[#0E141E] p-4 sm:p-5 space-y-4">
              <div>
                <label
                  htmlFor="setup-lead-name"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  1. Lead Name
                </label>
                <input
                  id="setup-lead-name"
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
                  placeholder="e.g., Suresh (Family Lead)"
                  className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-700/20 dark:focus:ring-teal-500/25 focus:border-teal-700 dark:focus:border-teal-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    2. People Under This Lead
                  </span>
                  <span className="text-xs font-semibold text-teal-800 dark:text-teal-300 tabular-nums">
                    {underHeads === 0
                      ? '1 Lead only = 1 head'
                      : `1 Lead + ${underHeads} under = ${1 + underHeads} heads`}
                  </span>
                </div>

                <div className="space-y-2.5">
                  <div className="grid grid-cols-5 gap-1.5">
                    {[0, 1, 2, 3, 4].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setUnderHeads(preset)}
                        className={`min-h-[44px] px-1 rounded-xl text-xs font-semibold border transition-colors ${
                          underHeads === preset
                            ? 'bg-teal-700 dark:bg-teal-600 text-white border-teal-700 dark:border-teal-600'
                            : 'bg-white dark:bg-[#192231] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/[0.10] hover:bg-slate-100 dark:hover:bg-[#222D40]'
                        }`}
                      >
                        {preset === 0 ? 'Solo' : `+${preset}`}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Custom people under lead
                    </span>
                    <div className="flex items-center border border-slate-300 dark:border-white/[0.12] rounded-xl bg-white dark:bg-[#0B0F17] h-[44px]">
                      <button
                        type="button"
                        onClick={() => setUnderHeads((h) => Math.max(0, h - 1))}
                        aria-label="Decrease people under lead"
                        className="min-w-[44px] h-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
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
                        aria-label="Custom number of people under lead"
                        className="w-11 text-center text-sm font-bold font-display text-slate-900 dark:text-slate-100 bg-transparent focus:outline-none tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => setUnderHeads((h) => Math.min(29, h + 1))}
                        aria-label="Increase people under lead"
                        className="min-w-[44px] h-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {supportsUpi && (
                <div>
                  <label
                    htmlFor="setup-lead-upi"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    3. UPI ID <span className="font-normal text-slate-400">(optional)</span>
                  </label>
                  <input
                    id="setup-lead-upi"
                    type="text"
                    autoComplete="off"
                    autoCapitalize="none"
                    value={newMemberUpi}
                    onChange={(e) => setNewMemberUpi(e.target.value)}
                    placeholder="e.g., suresh@okaxis (can also be added later)"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-700/20 dark:focus:ring-teal-500/25 focus:border-teal-700 dark:focus:border-teal-500"
                  />
                </div>
              )}

              <button
                type="button"
                onClick={handleAddMember}
                disabled={members.length >= MAX_SLOTS}
                className="w-full min-h-[46px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-[#192231] dark:hover:bg-[#222D40] border border-transparent dark:border-white/[0.10] disabled:opacity-40 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <UserPlus className="w-4 h-4" />
                <span>
                  Add Lead ({1 + underHeads}{' '}
                  {1 + underHeads === 1 ? 'total head' : 'total heads'})
                </span>
              </button>
            </div>

            {/* Added Leads List */}
            {members.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 dark:border-white/[0.12] bg-slate-50/60 dark:bg-[#0E141E] py-7 px-4 text-center">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  No leads added yet
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Enter a lead name, choose how many people are under them, and tap Add Lead.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-white/[0.06] border border-slate-200 dark:border-white/[0.08] rounded-2xl overflow-hidden">
                {members.map((m, idx) => {
                  const under = Math.max(0, m.defaultHeadcount - 1);
                  return (
                    <li
                      key={m.id}
                      className="flex items-center justify-between px-4 py-3 bg-white dark:bg-[#131A26] gap-2"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="font-mono text-xs font-semibold text-slate-400 dark:text-slate-500 tabular-nums shrink-0 w-5">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <div className="min-w-0">
                          <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {m.name}
                          </span>
                          <span className="block text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            {under === 0
                              ? 'Solo lead · 1 head'
                              : `1 lead + ${under} under = ${m.defaultHeadcount} heads`}
                            {m.upiId ? ` · UPI: ${m.upiId}` : ''}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleUpdateHeads(m.id, -1)}
                          aria-label={`Decrease headcount for ${m.name}`}
                          className="min-h-[44px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#192231]"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="text-xs font-bold font-display text-slate-900 dark:text-slate-100 tabular-nums min-w-[24px] text-center">
                          {m.defaultHeadcount}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleUpdateHeads(m.id, 1)}
                          aria-label={`Increase headcount for ${m.name}`}
                          className="min-h-[44px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#192231]"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveMember(m.id)}
                          aria-label={`Remove ${m.name}`}
                          className="min-h-[44px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 ml-0.5"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {/* Storage & Cloud Sync / Live Lobby Option */}
            <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/75 dark:bg-[#0E141E] p-4 sm:p-5 space-y-3.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs sm:text-sm font-bold text-slate-950 dark:text-white">
                    Where should this trip be saved?
                  </p>
                  <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Keep it strictly offline on this device, or sync to the cloud to access it on any device and share a live read-only <strong>Trip Lobby</strong> code.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setNewTripSyncToCloud(false)}
                  className={`p-3.5 rounded-xl border text-left transition-colors flex items-start gap-2.5 ${
                    !newTripSyncToCloud
                      ? 'bg-white dark:bg-[#131A26] border-teal-600 dark:border-teal-400 ring-1 ring-teal-600/20'
                      : 'bg-white/60 dark:bg-[#131A26]/60 border-slate-200 dark:border-white/[0.08] hover:bg-white dark:hover:bg-[#131A26]'
                  }`}
                >
                  <HardDrive
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      !newTripSyncToCloud
                        ? 'text-teal-700 dark:text-teal-400'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  />
                  <div>
                    <span className="block text-xs font-bold text-slate-950 dark:text-white">
                      Local On-Device Only
                    </span>
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Offline browser storage · No sign-in
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setNewTripSyncToCloud(true)}
                  className={`p-3.5 rounded-xl border text-left transition-colors flex items-start gap-2.5 ${
                    newTripSyncToCloud
                      ? 'bg-white dark:bg-[#131A26] border-teal-600 dark:border-teal-400 ring-1 ring-teal-600/20'
                      : 'bg-white/60 dark:bg-[#131A26]/60 border-slate-200 dark:border-white/[0.08] hover:bg-white dark:hover:bg-[#131A26]'
                  }`}
                >
                  <Cloud
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      newTripSyncToCloud
                        ? 'text-teal-700 dark:text-teal-400'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  />
                  <div className="min-w-0">
                    <span className="block text-xs font-bold text-slate-950 dark:text-white">
                      Cloud Sync &amp; Live Lobby
                    </span>
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Multi-device + read-only lobby code
                    </span>
                  </div>
                </button>
              </div>

              {newTripSyncToCloud && (
                <div className="pt-2 border-t border-slate-200/80 dark:border-white/[0.08] space-y-2.5 animate-pop-in">
                  {googleSession.isSignedIn ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>
                        Signed in as {googleSession.user?.email || 'Google user'}
                      </span>
                    </span>
                  ) : (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <span className="text-xs text-slate-600 dark:text-slate-300">
                        Sign in with Google to save this trip to the cloud (basic profile only):
                      </span>
                      <GoogleSignInButton
                        onClick={handleWelcomeGoogleSignIn}
                        loading={cloudBusy}
                        className="w-full sm:w-auto"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={cloudBusy}
              className="w-full min-h-[50px] px-5 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-50 active:scale-[0.99] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all shadow-sm"
            >
              {cloudBusy && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {newTripSyncToCloud
                  ? cloudBusy
                    ? 'Creating Cloud Trip...'
                    : 'Create Trip & Open Live Lobby'
                  : 'Create Trip & Start Tracking'}
              </span>
              {!cloudBusy && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>
        )}

        {/* VIEW 4: ENTER A TRIP LOBBY (No Sign-In Required) */}
        {view === 'lobby' && (
          <form
            onSubmit={handleEnterLobbySubmit}
            className="max-w-lg mx-auto pt-4 sm:pt-8 pb-16 space-y-5 animate-panel-enter"
          >
            <div className="space-y-1.5">
              <div className="w-11 h-11 rounded-2xl bg-teal-50 dark:bg-teal-500/15 border border-teal-200/70 dark:border-teal-400/25 text-teal-700 dark:text-teal-300 flex items-center justify-center mb-3">
                <KeyRound className="w-5 h-5" />
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
                Enter a Trip Lobby
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                Paste the Lobby code shared by your trip organizer to view the live dashboard, combined report, and your family&apos;s balance — <strong>no sign-in needed</strong>.
              </p>
            </div>

            {lobbyError && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/25 text-rose-800 dark:text-rose-200 text-xs font-medium">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{lobbyError}</span>
              </div>
            )}

            <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-5 space-y-4">
              <div>
                <label
                  htmlFor="lobby-code-input"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Lobby Code
                </label>
                <input
                  id="lobby-code-input"
                  type="text"
                  autoFocus
                  autoComplete="off"
                  autoCapitalize="characters"
                  maxLength={240}
                  value={lobbyCodeInput}
                  onChange={(e) => {
                    const val = e.target.value;
                    setLobbyCodeInput(
                      val.includes('lobby=') || val.includes('http')
                        ? val
                        : val.toUpperCase(),
                    );
                    setLobbyError('');
                  }}
                  placeholder="e.g., 7K2M-9P4X or paste link"
                  className="w-full min-h-[52px] px-4 py-3 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-slate-50 dark:bg-[#0B0F17] font-mono text-lg font-bold tracking-[0.12em] text-center text-slate-950 dark:text-white placeholder:text-slate-400 placeholder:font-sans placeholder:tracking-normal placeholder:text-sm focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                />
              </div>

              <button
                type="submit"
                disabled={lobbyBusy || !lobbyCodeInput.trim()}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                {lobbyBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{lobbyBusy ? 'Opening Lobby...' : 'Open Live Trip Lobby'}</span>
                {!lobbyBusy && <ArrowRight className="w-4 h-4" />}
              </button>

              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed text-center">
                Viewers see everything read-only. You can optionally sign in inside the lobby to submit your UPI ID or request Co-Editor access from the trip owner.
              </p>
            </div>
          </form>
        )}

        {/* VIEW 5: CLOUD SYNC & INVITES MANAGER */}
        {view === 'cloud' && (
          <div className="max-w-xl mx-auto pt-4 sm:pt-8 pb-20 space-y-5 animate-panel-enter">
            <div className="space-y-1.5">
              <div className="w-11 h-11 rounded-2xl bg-teal-50 dark:bg-teal-500/15 border border-teal-200/70 dark:border-teal-400/25 text-teal-700 dark:text-teal-300 flex items-center justify-center mb-3">
                <Cloud className="w-5 h-5" />
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
                Cloud Sync &amp; Devices
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                Sign in once with Google (basic account identity only — no Drive or Sheets access) to access your trips across devices, manage Co-Editors, and share live read-only Trip Lobbies.
              </p>
            </div>

            {cloudNotice && (
              <div
                className={`flex items-start gap-2.5 p-3.5 rounded-xl border text-xs font-medium animate-pop-in ${
                  cloudNotice.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-900 dark:text-emerald-200'
                    : 'bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-800 dark:text-rose-200'
                }`}
              >
                {cloudNotice.type === 'success' ? (
                  <Check className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{cloudNotice.text}</span>
              </div>
            )}

            {/* Google Account Card */}
            <section className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-5 space-y-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <h2 className="font-display text-base font-bold text-slate-950 dark:text-white">
                    Google Account
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {googleSession.isSignedIn
                      ? googleSession.user?.email || 'Signed in'
                      : 'Sign in once — stays signed in until you sign out.'}
                  </p>
                </div>
                {googleSession.isSignedIn && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200/80 dark:border-emerald-400/25 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                    <CheckCircle2 className="w-3 h-3 shrink-0" />
                    <span>Signed In</span>
                  </span>
                )}
              </div>

              {googleSession.isSignedIn ? (
                <div className="flex flex-wrap items-center gap-2">
                  {onRefreshCloud && (
                    <button
                      type="button"
                      disabled={loadingCloud}
                      onClick={() => onRefreshCloud()}
                      className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-white/[0.10] bg-white dark:bg-[#192231] hover:bg-slate-50 dark:hover:bg-[#222D40] text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${loadingCloud ? 'animate-spin' : ''}`}
                      />
                      <span>Refresh Trips</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onGoogleSignOut}
                    className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-white/[0.10] bg-white dark:bg-[#192231] hover:bg-rose-50 dark:hover:bg-rose-500/15 text-slate-600 dark:text-slate-300 hover:text-rose-700 dark:hover:text-rose-300 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              ) : (
                <GoogleSignInButton
                  onClick={handleWelcomeGoogleSignIn}
                  loading={cloudBusy}
                  className="w-full"
                />
              )}
            </section>

            {/* Pending Co-Editor Invites */}
            {googleSession.isSignedIn && pendingInvites.length > 0 && (
              <section className="bg-white dark:bg-[#131A26] rounded-2xl border border-teal-200/80 dark:border-teal-400/25 p-5 space-y-3">
                <h2 className="font-display text-base font-bold text-slate-950 dark:text-white">
                  Co-Editor Invites
                </h2>
                <div className="space-y-2">
                  {pendingInvites.map((inv) => {
                    const isBusy = inviteBusyId === inv.tripId;
                    return (
                      <div
                        key={inv.tripId}
                        className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-[#0E141E] p-3.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-950 dark:text-white truncate">
                            {inv.tripName}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Invited by {inv.ownerName}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setInviteBusyId(inv.tripId);
                              try {
                                await onDeclineInvite(inv);
                              } finally {
                                setInviteBusyId(null);
                              }
                            }}
                            className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-white/[0.10] text-xs font-semibold text-slate-600 dark:text-slate-300"
                          >
                            Decline
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setInviteBusyId(inv.tripId);
                              try {
                                await onAcceptInvite(inv);
                              } finally {
                                setInviteBusyId(null);
                              }
                            }}
                            className="min-h-[36px] px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold"
                          >
                            Accept
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Local Trips ready to publish to cloud */}
            {googleSession.isSignedIn && savedTrips.length > 0 && (
              <section className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-5 space-y-3">
                <h2 className="font-display text-base font-bold text-slate-950 dark:text-white">
                  Sync a Local Trip to Cloud
                </h2>
                <div className="space-y-2">
                  {savedTrips.map((st) => {
                    const isPublishing = publishingTripId === st.id;
                    return (
                      <div
                        key={st.id}
                        className="rounded-xl border border-slate-200/90 dark:border-white/[0.08] bg-slate-50/70 dark:bg-[#0E141E] p-3.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-950 dark:text-white truncate">
                            {st.tripName}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {st.members.length} leads · {st.expenses.length} expenses
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={isPublishing}
                          onClick={() => handlePublishLocalTrip(st)}
                          className="min-h-[38px] px-3.5 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          {isPublishing ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                          ) : (
                            <Cloud className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>{isPublishing ? 'Syncing...' : 'Sync Now'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            <button
              type="button"
              onClick={() => navigateSetupView('welcome')}
              className="w-full min-h-[48px] px-5 py-3 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#131A26] hover:bg-slate-50 dark:hover:bg-[#192231] text-slate-800 dark:text-slate-100 text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{googleSession.isSignedIn ? 'Done · Back to Home' : 'Back to Home'}</span>
            </button>
          </div>
        )}
      </main>

      {/* Warning Confirmation Sheet: Delete Trip (Local or Cloud Hard-Delete) */}
      <BottomSheet
        open={Boolean(pendingDeleteTrip)}
        onClose={() => !deletingTrip && setPendingDeleteTrip(null)}
        title={
          pendingDeleteTrip?.isCloud
            ? 'Permanently Delete Cloud Trip?'
            : 'Delete Saved Trip?'
        }
        subtitle={pendingDeleteTrip?.trip.tripName || ''}
        footer={
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={deletingTrip}
              onClick={() => setPendingDeleteTrip(null)}
              className="flex-1 min-h-[48px] rounded-xl border border-slate-300 dark:border-white/[0.10] bg-white dark:bg-[#192231] text-slate-800 dark:text-slate-200 text-xs sm:text-sm font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deletingTrip}
              onClick={handleConfirmDeleteTrip}
              className="flex-1 min-h-[48px] rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2"
            >
              {deletingTrip && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {deletingTrip
                  ? 'Deleting...'
                  : pendingDeleteTrip?.isCloud
                    ? 'Delete Permanently'
                    : 'Confirm Delete'}
              </span>
            </button>
          </div>
        }
      >
        {pendingDeleteTrip && (
          <div className="rounded-xl bg-rose-50/90 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 p-4 space-y-2 text-xs sm:text-sm text-rose-900 dark:text-rose-100 leading-relaxed">
            {pendingDeleteTrip.isCloud ? (
              <>
                <p className="font-bold">
                  This permanently erases &ldquo;{pendingDeleteTrip.trip.tripName}&rdquo; from the database.
                </p>
                <p className="text-rose-800/90 dark:text-rose-200/90">
                  All expenses, pool deposits, settlements, Co-Editor invites, UPI requests, and the live Lobby code will be wiped immediately and cannot be recovered. Consider exporting Excel (.xlsx) first.
                </p>
              </>
            ) : (
              <p>
                This permanently removes &ldquo;{pendingDeleteTrip.trip.tripName}&rdquo; and all its expenses from this device. Consider exporting Excel (.xlsx) first.
              </p>
            )}
          </div>
        )}
      </BottomSheet>
    </div>
  );
};
