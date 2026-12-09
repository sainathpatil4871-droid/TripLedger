import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Compass,
  Download,
  FileSpreadsheet,
  FolderOpen,
  HelpCircle,
  MessageSquarePlus,
  Minus,
  Moon,
  Plus,
  PlusCircle,
  Share2,
  Sun,
  Trash2,
  UserPlus,
} from 'lucide-react';
import heroCoastalImg from '../assets/images/hero_road.webp';
import konkanSampleImg from '../assets/images/konkan_sample_coast.webp';
import {
  CURRENCY_OPTIONS,
  DEFAULT_CATEGORIES,
  MAX_SLOTS,
  MemberSlot,
  TripState,
} from '../types/trip';
import { computeTripAnalytics, formatAmount } from '../utils/calculations';
import { createKonkanSampleTrip } from '../utils/sampleKonkanTrip';
import { shareTripLedgerSite } from '../utils/shareSiteLink';
import { createId } from '../utils/storage';
import { ThemeMode } from '../utils/theme';
import { BrandLogo } from './BrandLogo';

interface OnboardingSetupProps {
  savedTrips: TripState[];
  theme: ThemeMode;
  onToggleTheme: (nextTheme?: ThemeMode) => void;
  onOpenTrip: (tripId: string) => void;
  onDeleteSavedTrip: (tripId: string) => void;
  onCreateTrip: (trip: TripState) => void;
  onImportTrip: (trip: TripState) => void;
  onOpenHelp: () => void;
}

type SetupView = 'welcome' | 'basics' | 'members';

const WORKFLOW_STEPS = [
  {
    num: '01',
    title: 'Family Leads & Headcounts',
    body: 'Add each family lead plus everyone travelling under them. Solo riders count as 1 head; a family of 4 counts as 1 lead + 3 under.',
  },
  {
    num: '02',
    title: 'Pool Advances & Partial Splits',
    body: 'Track upfront pool cash alongside direct out-of-pocket bills. Lock partial rides or room splits strictly between 0 and each family’s headcount.',
  },
  {
    num: '03',
    title: 'Minimum Transfers & 5-Tab Excel',
    body: 'Settle balances with the fewest Who-Pays-Whom payments and export a formula-ready 5-tab Excel workbook or PDF report anytime.',
  },
];

export const OnboardingSetup: React.FC<OnboardingSetupProps> = ({
  savedTrips,
  theme,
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
  const [underHeads, setUnderHeads] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [importing, setImporting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [sampleImgFailed, setSampleImgFailed] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [animateView, setAnimateView] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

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

  const startNewTripWizard = () => {
    setTripName('');
    setCurrency('₹');
    setCustomCurrency('');
    setMembers([]);
    setNewMemberName('');
    setUnderHeads(0);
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
    const totalForLead = 1 + Math.max(0, underHeads);
    setMembers((prev) => [
      ...prev,
      {
        id: createId('mem'),
        name: trimmed,
        defaultHeadcount: totalForLead,
      },
    ]);
    setNewMemberName('');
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

  const handleStartTrip = (e: React.FormEvent) => {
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
      finalMembers.push({
        id: createId('mem'),
        name: pendingName,
        defaultHeadcount: 1 + Math.max(0, underHeads),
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
    onCreateTrip(trip);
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

              {/* Right Group: Navigation Shortcuts + Theme Toggle + Primary CTA */}
              <div className="flex items-center gap-4 lg:gap-5 shrink-0">
                <nav
                  aria-label="Landing sections"
                  className="hidden md:flex items-center gap-5 lg:gap-6 text-sm font-medium text-slate-600 dark:text-slate-300 md:pr-4 md:border-r md:border-slate-200/80 dark:md:border-white/[0.10]"
                >
                  {savedTrips.length > 0 && (
                    <a
                      href="#saved-trips"
                      className="hover:text-teal-700 dark:hover:text-teal-300 transition-colors whitespace-nowrap shrink-0"
                    >
                      Saved Trips
                    </a>
                  )}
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

                <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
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
                    className="min-h-[40px] min-w-[40px] px-2.5 sm:px-3 rounded-xl border border-slate-200/90 dark:border-white/[0.10] bg-slate-50/90 dark:bg-[#192231] hover:bg-slate-100 dark:hover:bg-[#222D40] text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap"
                  >
                    {theme === 'dark' ? (
                      <>
                        <Sun className="w-4 h-4 text-amber-400 shrink-0" />
                        <span className="hidden sm:inline">Light</span>
                      </>
                    ) : (
                      <>
                        <Moon className="w-4 h-4 text-slate-700 shrink-0" />
                        <span className="hidden sm:inline">Dark</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={onOpenHelp}
                    aria-label="Open help guide"
                    className="md:hidden min-h-[42px] min-w-[42px] rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#192231] flex items-center justify-center transition-colors"
                  >
                    <HelpCircle className="w-5 h-5 text-teal-700 dark:text-teal-400" />
                  </button>
                  <button
                    type="button"
                    onClick={startNewTripWizard}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors shadow-sm"
                  >
                    New Trip
                  </button>
                </div>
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
                <span>{view === 'members' ? 'Trip Details' : 'Welcome'}</span>
              </button>

              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                {view === 'basics' ? 'Step 01 of 02' : 'Step 02 of 02'}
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
          <div className={`space-y-10 sm:space-y-14 ${animateView ? 'animate-panel-enter' : ''}`}>
            {/* Hero + Saved Trips Grid: Saved Trips sits directly below Create Trip on both mobile & desktop */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-7 items-stretch">
              {/* Left Narrative & Primary Create Trip Actions (1st on all viewports) */}
              <div className="lg:col-span-7 order-1 bg-white dark:bg-[#131A26] rounded-3xl border border-slate-200/90 dark:border-white/[0.08] shadow-[0_1px_3px_rgba(15,23,42,0.04),0_12px_32px_-16px_rgba(15,23,42,0.09)] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05),0_20px_44px_-20px_rgba(0,0,0,0.65)] p-6 sm:p-8 lg:p-9 flex flex-col justify-between gap-7">
                <div className="space-y-4">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-teal-50/90 dark:bg-teal-500/10 border border-teal-200/70 dark:border-teal-400/20 text-xs font-semibold tracking-wide text-teal-800 dark:text-teal-300 w-fit">
                    <span className="w-1.5 h-1.5 rounded-full bg-teal-600 dark:bg-teal-400" />
                    <span>Offline Group &amp; Family Expense Ledger</span>
                  </div>
                  <h1 className="font-display text-[clamp(1.9rem,3.6vw,3.1rem)] font-bold tracking-tight text-slate-950 dark:text-white text-balance leading-[1.08]">
                    Split group travel bills fairly by family headcount
                  </h1>
                  <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                    Track common pool advances, full-group or partial rider bills, and live Who-Pays-Whom settlements—saved privately on your device with 5-tab formula Excel and PDF reports.
                  </p>

                  <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                    <button
                      type="button"
                      onClick={startNewTripWizard}
                      className="min-h-[50px] px-6 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 active:scale-[0.99] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all shadow-sm shadow-teal-900/15 whitespace-nowrap"
                    >
                      <PlusCircle className="w-4 h-4 shrink-0" />
                      <span>Create a New Trip</span>
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </button>

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={importing}
                      className="min-h-[50px] px-5 py-3 rounded-xl border border-slate-300/90 dark:border-white/[0.12] bg-white dark:bg-[#192231] hover:bg-slate-50 dark:hover:bg-[#222D40] text-slate-800 dark:text-slate-100 text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                    >
                      <FileSpreadsheet className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                      <span>
                        {importing ? 'Reading Workbook...' : 'Import Excel (.xlsx)'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Quantitative Proof Strip */}
                <div className="pt-5 border-t border-slate-200/80 dark:border-white/[0.08] grid grid-cols-3 gap-4">
                  <div>
                    <p className="font-display text-lg sm:text-2xl font-bold text-slate-950 dark:text-white tabular-nums">
                      Up to 20
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Family leads &amp; riders
                    </p>
                  </div>
                  <div>
                    <p className="font-display text-lg sm:text-2xl font-bold text-slate-950 dark:text-white tabular-nums">
                      5-Tab
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Live Excel &amp; PDF export
                    </p>
                  </div>
                  <div>
                    <p className="font-display text-lg sm:text-2xl font-bold text-slate-950 dark:text-white tabular-nums">
                      100%
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Offline on-device vault
                    </p>
                  </div>
                </div>
              </div>

              {/* Right Scenic Editorial Media Card (2nd column on desktop, 3rd on mobile so Saved Trips sits directly below Create Trip) */}
              <div className="lg:col-span-5 order-3 lg:order-2 relative rounded-3xl overflow-hidden border border-slate-200/90 dark:border-white/[0.10] shadow-[0_12px_32px_-16px_rgba(15,23,42,0.18)] dark:shadow-[0_20px_44px_-20px_rgba(0,0,0,0.75)] min-h-[270px] sm:min-h-[300px] lg:min-h-full bg-[#0E141E]">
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

                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent" />

                <div className="absolute top-4 left-4 sm:top-5 sm:left-5">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950/75 backdrop-blur-md border border-white/15 text-[11px] font-semibold tracking-wide text-teal-200">
                    Live Sample Preview
                  </span>
                </div>

                <div className="absolute inset-x-3 bottom-3 sm:inset-x-4 sm:bottom-4 p-4 sm:p-5 rounded-2xl bg-slate-950/80 backdrop-blur-md border border-white/15 text-white space-y-3">
                  <div className="space-y-1">
                    <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-white">
                      Konkan Coastal Road Trip
                    </h2>
                    <p className="text-xs text-slate-100 tabular-nums">
                      5 family leads · 15 travellers · 14 shared &amp; partial bills
                    </p>
                  </div>

                  <div className="pt-3 border-t border-white/15 grid grid-cols-3 gap-3 text-xs">
                    <div>
                      <span className="block text-[11px] text-slate-300">
                        Pool Fund
                      </span>
                      <span className="font-display font-semibold tabular-nums">
                        ₹45,000
                      </span>
                    </div>
                    <div>
                      <span className="block text-[11px] text-slate-300">
                        Direct Paid
                      </span>
                      <span className="font-display font-semibold tabular-nums">
                        ₹23,800
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="block text-[11px] text-slate-300">
                        Settlement
                      </span>
                      <span className="font-semibold text-emerald-300">
                        Auto-Balanced
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Saved Trips Vault (Immediately below Create Trip on both mobile & desktop) */}
              {savedTrips.length > 0 && (
                <div
                  id="saved-trips"
                  className="lg:col-span-12 order-2 lg:order-3 pt-2 space-y-4 scroll-mt-20"
                >
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
                    <div>
                      <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-950 dark:text-white">
                        Your Saved Trips
                      </h2>
                      <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                        Stored locally on this device · {savedTrips.length}{' '}
                        {savedTrips.length === 1 ? 'trip' : 'trips'} available
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {savedTrips.map((saved) => {
                      const stats = computeTripAnalytics(saved);
                      const updatedDate = saved.updatedAt
                        ? new Date(saved.updatedAt).toLocaleDateString(undefined, {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })
                        : '';
                      const confirming = confirmDeleteId === saved.id;

                      return (
                        <div
                          key={saved.id}
                          className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] shadow-sm dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] p-5 flex flex-col justify-between gap-5 hover:border-teal-500/40 dark:hover:border-teal-400/30 transition-colors"
                        >
                          <div className="flex items-start justify-between gap-4">
                            <div className="min-w-0 space-y-1.5">
                              <h3 className="font-display text-lg font-bold text-slate-950 dark:text-white truncate">
                                {saved.tripName}
                              </h3>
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
                            {confirming ? (
                              <div className="flex items-center gap-2 w-full animate-pop-in">
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="flex-1 min-h-[44px] px-4 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#192231] text-xs font-semibold text-slate-700 dark:text-slate-200"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmDeleteId(null);
                                    onDeleteSavedTrip(saved.id);
                                  }}
                                  className="flex-1 min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
                                >
                                  Confirm Delete
                                </button>
                              </div>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onOpenTrip(saved.id)}
                                  className="flex-1 min-h-[44px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                                >
                                  <FolderOpen className="w-4 h-4 shrink-0" />
                                  <span>Open Trip</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(saved.id)}
                                  aria-label={`Delete ${saved.tripName}`}
                                  className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-slate-200 dark:border-white/[0.10] bg-white dark:bg-[#192231] hover:bg-rose-50 dark:hover:bg-rose-500/15 hover:border-rose-200 dark:hover:border-rose-500/30 text-slate-500 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-300 flex items-center justify-center transition-colors"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            {/* Editorial Workflow + Interactive Sample Trip Showcase */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              {/* Numbered Editorial Mechanism */}
              <div
                id="how-it-works"
                className="lg:col-span-7 bg-white dark:bg-[#131A26] rounded-3xl border border-slate-200/90 dark:border-white/[0.08] shadow-sm dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] p-6 sm:p-8 flex flex-col justify-between gap-6 scroll-mt-20"
              >
                <div>
                  <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                    Workflow Architecture
                  </p>
                  <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white mt-1 text-balance">
                    Built for multi-family trips from day one to final settlement
                  </h2>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                  {WORKFLOW_STEPS.map((step) => (
                    <div
                      key={step.num}
                      className="py-4 first:pt-1 last:pb-1 flex items-start gap-4"
                    >
                      <span className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-500/12 border border-teal-200/70 dark:border-teal-400/20 flex items-center justify-center font-mono text-xs font-bold text-teal-700 dark:text-teal-300 tabular-nums shrink-0 mt-0.5">
                        {step.num}
                      </span>
                      <div className="space-y-1 min-w-0">
                        <h3 className="text-sm sm:text-base font-semibold text-slate-950 dark:text-slate-100">
                          {step.title}
                        </h3>
                        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                          {step.body}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Konkan Sample Trip Visual Showcase */}
              <div
                id="sample-trip"
                className="lg:col-span-5 bg-white dark:bg-[#131A26] rounded-3xl border border-slate-200/90 dark:border-white/[0.08] shadow-sm dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] overflow-hidden flex flex-col justify-between scroll-mt-20"
              >
                <div className="relative aspect-[16/9] bg-[#0E141E] overflow-hidden shrink-0">
                  {!sampleImgFailed ? (
                    <img
                      src={konkanSampleImg}
                      alt="Konkan coastal road fringed with coconut palms beside a sandy bay"
                      width={800}
                      height={446}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={() => setSampleImgFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-teal-800 to-[#0B0F17] flex items-center justify-center">
                      <Compass className="w-10 h-10 text-teal-300/60" />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent" />
                  <div className="absolute inset-x-0 bottom-0 p-5 text-white">
                    <p className="text-[11px] font-medium text-teal-300">
                      Ready-to-Explore Dataset
                    </p>
                    <h2 className="font-display text-lg font-bold">
                      Konkan Sample Trip
                    </h2>
                  </div>
                </div>

                <div className="p-6 flex-1 flex flex-col justify-between gap-5">
                  <div className="space-y-2">
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      5 family leads · 15 total heads · {DEFAULT_CATEGORIES.length}{' '}
                      categories
                    </p>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      Load our pre-built Konkan Road Trip ledger to test partial splits, pool deductions, PDF reports, and 5-tab Excel formulas without affecting your own saved trips.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => onImportTrip(createKonkanSampleTrip())}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <span>Load Konkan Sample</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const { exportTripExcel } = await import('../utils/excelWorkbook');
                        const sample = createKonkanSampleTrip();
                        await exportTripExcel(sample, 'download');
                      }}
                      className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#192231] hover:bg-slate-50 dark:hover:bg-[#222D40] text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                      <span>Sample .xlsx</span>
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {/* Quiet Footer */}
            <footer className="pt-6 border-t border-slate-200/80 dark:border-white/[0.08] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
              <div className="flex items-center gap-2.5">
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
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <a
                  href="https://forms.gle/Nnpv5G4ggEgiDK4Z9"
                  target="_blank"
                  rel="noopener noreferrer"
                  data-press="button"
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200/90 dark:border-white/[0.10] bg-white dark:bg-[#192231] hover:bg-slate-50 dark:hover:bg-[#222D40] text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                >
                  <MessageSquarePlus className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                  <span>Send Feedback</span>
                </a>

                <button
                  type="button"
                  onClick={handleShareSite}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200/90 dark:border-white/[0.10] bg-white dark:bg-[#192231] hover:bg-slate-50 dark:hover:bg-[#222D40] text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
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
                      <span>Share TripLedger</span>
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

            <button
              type="submit"
              className="w-full min-h-[50px] px-5 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 active:scale-[0.99] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all shadow-sm"
            >
              <span>Create Trip &amp; Start Tracking</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}
      </main>
    </div>
  );
};
