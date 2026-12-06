import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Compass,
  Download,
  FileSpreadsheet,
  FolderOpen,
  HelpCircle,
  Minus,
  Moon,
  Plus,
  PlusCircle,
  Sun,
  Trash2,
  UserPlus,
} from 'lucide-react';
import heroCoastalImg from '../assets/images/hero_coastal_highway_1796477428152.jpg';
import konkanSampleImg from '../assets/images/konkan_sample_coast_1796477428978.jpg';
import {
  CURRENCY_OPTIONS,
  DEFAULT_CATEGORIES,
  MAX_SLOTS,
  MemberSlot,
  TripState,
} from '../types/trip';
import { computeTripAnalytics, formatAmount } from '../utils/calculations';
import { exportTripExcel, importTripFromExcel } from '../utils/excelWorkbook';
import { createKonkanSampleTrip } from '../utils/sampleKonkanTrip';
import { createId } from '../utils/storage';
import { ThemeMode } from '../utils/theme';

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

  const fileInputRef = useRef<HTMLInputElement>(null);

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
    setView('basics');
  };

  const handleContinueToMembers = (e: React.FormEvent) => {
    e.preventDefault();
    if (!tripName.trim()) {
      setErrorMsg('Please enter a Trip Name to continue.');
      return;
    }
    setErrorMsg('');
    setView('members');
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
    <div className="min-h-dvh bg-[#F5F7F8] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Shared Hidden File Input for Excel Import */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Sticky Top Bar (3-Zone Contract on Welcome, Clean Back Bar on Wizard) */}
      <header className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 pt-safe sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-8">
          {view === 'welcome' ? (
            <>
              {/* Zone 1: Single clean text wordmark */}
              <a
                href="#top"
                onClick={(e) => {
                  e.preventDefault();
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="font-display text-xl font-bold tracking-tight text-slate-950 dark:text-white whitespace-nowrap shrink-0"
              >
                TripLedger
              </a>

              {/* Zone 2: Clean single-line navigation links */}
              <nav
                aria-label="Landing sections"
                className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300"
              >
                {savedTrips.length > 0 && (
                  <a
                    href="#saved-trips"
                    className="hover:text-slate-950 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                  >
                    Saved Trips
                  </a>
                )}
                <a
                  href="#how-it-works"
                  className="hover:text-slate-950 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  How It Works
                </a>
                <a
                  href="#sample-trip"
                  className="hover:text-slate-950 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  Sample Trip
                </a>
                <button
                  type="button"
                  onClick={onOpenHelp}
                  className="hover:text-slate-950 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  Field Guide
                </button>
              </nav>

              {/* Zone 3: Theme Toggle + Primary CTA (mobile also shows Help) */}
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
                  className="min-h-[42px] min-w-[42px] px-2.5 sm:px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap"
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
                  className="md:hidden min-h-[44px] min-w-[44px] rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors"
                >
                  <HelpCircle className="w-5 h-5 text-teal-700 dark:text-teal-400" />
                </button>
                <button
                  type="button"
                  onClick={startNewTripWizard}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors"
                >
                  New Trip
                </button>
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setView(view === 'members' ? 'basics' : 'welcome');
                }}
                className="min-h-[44px] -ml-2 px-2.5 rounded-xl text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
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
                  className="min-h-[42px] min-w-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center transition-colors"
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
                  className="min-h-[42px] px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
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
        className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 lg:py-10 pb-[calc(3rem+env(safe-area-inset-bottom,0px))]"
      >
        {errorMsg && view === 'welcome' && (
          <div className="mb-6 flex items-start gap-2.5 p-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/70 text-rose-800 dark:text-rose-200 text-xs font-medium">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* VIEW 1: EDITORIAL WELCOME & LANDING PAGE */}
        {view === 'welcome' && (
          <div className="space-y-8 sm:space-y-12">
            {/* Hero + Saved Trips Grid: Saved Trips sits directly below Create Trip on both mobile & desktop */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-7 items-stretch">
              {/* Left Narrative & Primary Create Trip Actions (1st on all viewports) */}
              <div className="lg:col-span-7 order-1 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/85 dark:border-slate-800 p-5 sm:p-7 lg:p-8 flex flex-col justify-between gap-6">
                <div className="space-y-3.5">
                  <p className="text-xs font-semibold tracking-wide text-teal-700 dark:text-teal-400">
                    Offline Group &amp; Family Expense Ledger
                  </p>
                  <h1 className="font-display text-[clamp(1.85rem,3.6vw,3.1rem)] font-bold tracking-tight text-slate-950 dark:text-white text-balance leading-[1.08]">
                    Split group travel bills fairly by family headcount
                  </h1>
                  <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                    Track common pool advances, full-group or partial rider bills, and live Who-Pays-Whom settlements—saved privately on your device with 5-tab formula Excel and PDF reports.
                  </p>

                  <div className="pt-1.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                    <button
                      type="button"
                      onClick={startNewTripWizard}
                      className="min-h-[50px] px-6 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 active:scale-[0.99] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all shadow-sm whitespace-nowrap"
                    >
                      <PlusCircle className="w-4 h-4 shrink-0" />
                      <span>Create a New Trip</span>
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </button>

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={importing}
                      className="min-h-[50px] px-5 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                    >
                      <FileSpreadsheet className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                      <span>
                        {importing ? 'Reading Workbook...' : 'Import Excel (.xlsx)'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Unboxed Quantitative Proof Strip */}
                <div className="pt-5 border-t border-slate-200/80 dark:border-slate-800 grid grid-cols-3 gap-4">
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
              <div className="lg:col-span-5 order-3 lg:order-2 relative rounded-3xl overflow-hidden border border-slate-200/85 dark:border-slate-800 min-h-[240px] sm:min-h-[280px] lg:min-h-full bg-slate-900">
                {!heroImgFailed ? (
                  <img
                    src={heroCoastalImg}
                    alt="Sunlit coastal highway overlooking turquoise sea during a family road trip"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-full object-cover lg:absolute lg:inset-0"
                  />
                ) : (
                  <div className="w-full h-full lg:absolute lg:inset-0 bg-gradient-to-br from-teal-900 via-slate-900 to-slate-950 flex items-center justify-center">
                    <Compass className="w-14 h-14 text-teal-400/50" />
                  </div>
                )}

                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/35 to-transparent" />

                <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6 text-white space-y-3">
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-teal-300">
                      Sample Ledger Preview
                    </p>
                    <h2 className="font-display text-xl font-bold tracking-tight">
                      Konkan Coastal Road Trip
                    </h2>
                    <p className="text-xs text-slate-300 tabular-nums">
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
                  className="lg:col-span-12 order-2 lg:order-3 pt-1 space-y-4 scroll-mt-20"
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
                          className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 p-5 flex flex-col justify-between gap-5 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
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

                          <div className="flex items-center gap-2 pt-3.5 border-t border-slate-100 dark:border-slate-800">
                            {confirming ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="flex-1 min-h-[44px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200"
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
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onOpenTrip(saved.id)}
                                  className="flex-1 min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                                >
                                  <FolderOpen className="w-4 h-4 shrink-0" />
                                  <span>Open Trip</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(saved.id)}
                                  aria-label={`Delete ${saved.tripName}`}
                                  className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:border-rose-200 dark:hover:border-rose-900/70 text-slate-500 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-400 flex items-center justify-center transition-colors"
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
                className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/85 dark:border-slate-800 p-6 sm:p-8 flex flex-col justify-between gap-6 scroll-mt-20"
              >
                <div>
                  <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                    Workflow Architecture
                  </p>
                  <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white mt-1 text-balance">
                    Built for multi-family trips from day one to final settlement
                  </h2>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {WORKFLOW_STEPS.map((step) => (
                    <div
                      key={step.num}
                      className="py-4 first:pt-1 last:pb-1 flex items-start gap-4"
                    >
                      <span className="font-mono text-sm font-bold text-teal-700 dark:text-teal-400 tabular-nums pt-0.5 shrink-0">
                        {step.num}.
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
                className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/85 dark:border-slate-800 overflow-hidden flex flex-col justify-between scroll-mt-20"
              >
                <div className="relative aspect-[16/9] bg-slate-900 overflow-hidden shrink-0">
                  {!sampleImgFailed ? (
                    <img
                      src={konkanSampleImg}
                      alt="Konkan coastal road fringed with coconut palms beside a sandy bay"
                      referrerPolicy="no-referrer"
                      onError={() => setSampleImgFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-teal-800 to-slate-900 flex items-center justify-center">
                      <Compass className="w-10 h-10 text-teal-300/60" />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/20 to-transparent" />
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
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <span>Load Konkan Sample</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const sample = createKonkanSampleTrip();
                        exportTripExcel(sample, 'download');
                      }}
                      className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                      <span>Sample .xlsx</span>
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {/* Quiet Footer */}
            <footer className="pt-6 border-t border-slate-200/80 dark:border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-display font-semibold text-slate-700 dark:text-slate-200">
                TripLedger
              </span>
              <span>
                Offline on-device storage · Zero account setup · 5-Tab Excel &amp; PDF reports
              </span>
            </footer>
          </div>
        )}

        {/* VIEW 2: CREATE TRIP STEP 1 — TRIP BASICS */}
        {view === 'basics' && (
          <form
            onSubmit={handleContinueToMembers}
            autoComplete="off"
            className="max-w-xl mx-auto bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/90 dark:border-slate-800 p-6 sm:p-8 space-y-6"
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
              <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/70 text-rose-800 dark:text-rose-200 text-xs font-medium">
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
                  className="w-full min-h-[48px] px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-700/20 dark:focus:ring-teal-500/25 focus:border-teal-700 dark:focus:border-teal-500"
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
                            : 'bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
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
                    className="w-20 min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-700/20 dark:focus:ring-teal-500/25 focus:border-teal-700 dark:focus:border-teal-500"
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-1">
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
              className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 active:scale-[0.99] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all"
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
            className="max-w-2xl mx-auto bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/90 dark:border-slate-800 p-6 sm:p-8 space-y-6"
          >
            {/* Trip Summary Bar */}
            <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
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
                  setView('basics');
                }}
                className="min-h-[40px] px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/70 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 shrink-0 transition-colors"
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
              <span className="text-xs font-semibold text-teal-800 dark:text-teal-400 tabular-nums shrink-0 pt-1">
                {members.length}/{MAX_SLOTS} · {totalHeads} heads
              </span>
            </div>

            {errorMsg && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/70 text-rose-800 dark:text-rose-200 text-xs font-medium">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Lead + Under-Head Entry Box */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45 p-4 sm:p-5 space-y-4">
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
                  className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-700/20 dark:focus:ring-teal-500/25 focus:border-teal-700 dark:focus:border-teal-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    2. People Under This Lead
                  </span>
                  <span className="text-xs font-semibold text-teal-800 dark:text-teal-400 tabular-nums">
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
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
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
                    <div className="flex items-center border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950 h-[44px]">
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
                className="w-full min-h-[46px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-40 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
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
              <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 py-7 px-4 text-center">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  No leads added yet
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Enter a lead name, choose how many people are under them, and tap Add Lead.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                {members.map((m, idx) => {
                  const under = Math.max(0, m.defaultHeadcount - 1);
                  return (
                    <li
                      key={m.id}
                      className="flex items-center justify-between px-4 py-3 bg-white dark:bg-slate-900 gap-2"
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
                          className="min-h-[44px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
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
                          className="min-h-[44px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveMember(m.id)}
                          aria-label={`Remove ${m.name}`}
                          className="min-h-[44px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 ml-0.5"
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
              className="w-full min-h-[50px] px-5 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 active:scale-[0.99] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all"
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
