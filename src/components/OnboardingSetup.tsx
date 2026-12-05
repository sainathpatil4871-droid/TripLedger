import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Download,
  FileSpreadsheet,
  FolderOpen,
  HelpCircle,
  Minus,
  Plus,
  PlusCircle,
  Receipt,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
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
import { PWAInstallButton } from './PWAInstallButton';

interface OnboardingSetupProps {
  savedTrips: TripState[];
  onOpenTrip: (tripId: string) => void;
  onDeleteSavedTrip: (tripId: string) => void;
  onCreateTrip: (trip: TripState) => void;
  onImportTrip: (trip: TripState) => void;
  onOpenHelp: () => void;
}

type SetupView = 'welcome' | 'basics' | 'members';

export const OnboardingSetup: React.FC<OnboardingSetupProps> = ({
  savedTrips,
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

  const fileInputRef = useRef<HTMLInputElement>(null);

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
    <div className="min-h-dvh bg-[#F7F8FA] text-slate-900 flex flex-col">
      {/* Shared Hidden File Input for Excel Import */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Top Brand / Navigation Header */}
      <header className="bg-white/95 backdrop-blur-md border-b border-slate-200/80 pt-safe sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-2">
          {view === 'welcome' ? (
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-teal-700 text-white flex items-center justify-center font-bold text-sm">
                TL
              </div>
              <span className="text-lg font-bold tracking-tight text-slate-900">
                TripLedger
              </span>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setErrorMsg('');
                setView(view === 'members' ? 'basics' : 'welcome');
              }}
              className="min-h-[44px] -ml-2 px-2.5 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-100 flex items-center gap-1.5 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{view === 'members' ? 'Trip Details' : 'Welcome'}</span>
            </button>
          )}

          <div className="flex items-center gap-2 shrink-0">
            {view === 'welcome' && <PWAInstallButton />}
            {view !== 'welcome' && (
              <span className="text-xs font-semibold text-slate-500 tabular-nums px-2">
                {view === 'basics' ? 'Step 1 of 2' : 'Step 2 of 2'}
              </span>
            )}
            <button
              type="button"
              onClick={onOpenHelp}
              className="min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200/70 flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <HelpCircle className="w-4 h-4 text-teal-700" />
              <span>Help</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-10 pb-[calc(2.5rem+env(safe-area-inset-bottom,0px))]">
        {errorMsg && view === 'welcome' && (
          <div className="mb-5 flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* VIEW 1: CLEAN WELCOME LANDING PAGE */}
        {view === 'welcome' && (
          <div className="space-y-6 sm:space-y-8">
            {/* Hero Welcome Card */}
            <section className="bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-8 shadow-xs">
              <div className="max-w-2xl space-y-4">
                <span className="inline-block text-xs font-semibold tracking-wide text-teal-700">
                  Offline-First Group &amp; Family Expense Ledger
                </span>
                <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-slate-900 text-balance leading-tight">
                  Split trip bills fairly by family headcount
                </h1>
                <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                  Track common pool contributions, full-group or partial rider bills, and live settlements—saved locally on your device with 5-tab Excel workbook export and import.
                </p>

                <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <button
                    type="button"
                    onClick={startNewTripWizard}
                    className="min-h-[50px] px-6 py-3 rounded-2xl bg-teal-700 hover:bg-teal-800 active:scale-[0.99] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all shadow-sm"
                  >
                    <PlusCircle className="w-4 h-4" />
                    <span>Create a New Trip</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={importing}
                    className="min-h-[50px] px-5 py-3 rounded-2xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-teal-700" />
                    <span>
                      {importing ? 'Reading Workbook...' : 'Import Existing Excel (.xlsx)'}
                    </span>
                  </button>
                </div>
              </div>
            </section>

            {/* Saved Trips Vault (Persisted Until Deleted) */}
            {savedTrips.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-center justify-between px-1">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Your Saved Trips ({savedTrips.length})
                    </h2>
                    <p className="text-xs text-slate-500">
                      Saved locally on this device until you delete them
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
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
                        className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 flex flex-col justify-between gap-4 hover:border-slate-300 transition-colors"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h3 className="text-base font-bold text-slate-900 truncate">
                              {saved.tripName}
                            </h3>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 mt-1 tabular-nums">
                              <span className="flex items-center gap-1">
                                <Users className="w-3.5 h-3.5 text-slate-400" />
                                {stats.activeLeadsCount} leads · {stats.defaultTotalTravellers} heads
                              </span>
                              <span className="flex items-center gap-1">
                                <Receipt className="w-3.5 h-3.5 text-slate-400" />
                                {saved.expenses.length} bills
                              </span>
                              {updatedDate && (
                                <span className="flex items-center gap-1">
                                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                                  {updatedDate}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <span className="block text-[11px] font-medium text-slate-400">
                              Total Spend
                            </span>
                            <span className="text-base font-bold font-mono tabular-nums text-slate-900">
                              {formatAmount(stats.totalTripExpense, saved.currency)}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                          {confirming ? (
                            <>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="flex-1 min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteId(null);
                                  onDeleteSavedTrip(saved.id);
                                }}
                                className="flex-1 min-h-[44px] px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
                              >
                                Confirm Delete
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => onOpenTrip(saved.id)}
                                className="flex-1 min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                              >
                                <FolderOpen className="w-4 h-4" />
                                <span>Open Trip</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(saved.id)}
                                aria-label={`Delete ${saved.tripName}`}
                                className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-rose-50 hover:border-rose-200 text-slate-500 hover:text-rose-700 flex items-center justify-center transition-colors"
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
              </section>
            )}

            {/* Quick Workflow Overview + Sample Data Row */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
              <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/90 p-5 flex flex-col justify-between gap-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    How TripLedger Works
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Three simple steps from trip start to final settlement
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-xl bg-slate-50/90 border border-slate-200/70 p-3.5 space-y-1">
                    <span className="text-xs font-bold text-teal-700">1. Leads &amp; Heads</span>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Add each family lead plus the people travelling under them.
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50/90 border border-slate-200/70 p-3.5 space-y-1">
                    <span className="text-xs font-bold text-teal-700">2. Pool &amp; Bills</span>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Log pool cash and split full-group or partial rider bills.
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50/90 border border-slate-200/70 p-3.5 space-y-1">
                    <span className="text-xs font-bold text-teal-700">3. Settle &amp; Excel</span>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      View combined reports and export a 5-tab formula workbook.
                    </p>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/90 p-5 flex flex-col justify-between gap-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Try with Sample Data
                  </h2>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    Load or download a sample Konkan Trip (5 leads · 15 heads) to explore reports and Excel import without touching your saved trips.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onImportTrip(createKonkanSampleTrip())}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <span>Load Konkan Sample</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const sample = createKonkanSampleTrip();
                      exportTripExcel(sample, 'download');
                    }}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200/80 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Sample .xlsx</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* VIEW 2: CREATE TRIP STEP 1 — TRIP BASICS */}
        {view === 'basics' && (
          <form
            onSubmit={handleContinueToMembers}
            autoComplete="off"
            className="max-w-xl mx-auto bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-7 space-y-6"
          >
            <div>
              <p className="text-xs font-semibold text-teal-700">Step 1 of 2</p>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">
                Name your new trip
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 mt-1">
                Give your trip a clear name and select the currency symbol for all bills and reports.
              </p>
            </div>

            {errorMsg && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="space-y-4">
              <div>
                <label
                  htmlFor="setup-trip-name"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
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
                  className="w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                />
              </div>

              <div>
                <span className="block text-xs font-semibold text-slate-700 mb-1.5">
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
                        className={`min-h-[44px] min-w-[44px] px-3 rounded-xl text-sm font-semibold border transition-colors ${
                          active
                            ? 'bg-teal-700 text-white border-teal-700'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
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
                    className="w-20 min-h-[44px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                  />
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5">
                <p className="text-xs font-semibold text-slate-700">
                  8 Standard Expense Categories Included
                </p>
                <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                  {DEFAULT_CATEGORIES.join(' · ')}
                </p>
              </div>
            </div>

            <button
              type="submit"
              className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 active:scale-[0.99] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all"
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
            className="max-w-2xl mx-auto bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-7 space-y-5"
          >
            {/* Trip Summary Bar */}
            <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-slate-500">New Trip</p>
                <p className="text-sm font-bold text-slate-900 truncate">
                  {tripName.trim()} ({activeCurrency})
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setView('basics');
                }}
                className="min-h-[36px] px-3 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 shrink-0"
              >
                Edit Name
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div>
                <h1 className="text-lg sm:text-xl font-bold text-slate-900">
                  Add Lead &amp; People Under Lead
                </h1>
                <p className="text-xs text-slate-500 mt-0.5">
                  Add each family lead and how many people are joining under them
                </p>
              </div>
              <span className="text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200/80 px-2.5 py-1 rounded-lg tabular-nums shrink-0">
                {members.length}/{MAX_SLOTS} · {totalHeads} heads
              </span>
            </div>

            {errorMsg && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Lead + Under-Head Entry Box */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3.5">
              <div>
                <label
                  htmlFor="setup-lead-name"
                  className="block text-xs font-semibold text-slate-700 mb-1"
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
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold text-slate-700">
                    2. People Under This Lead
                  </span>
                  <span className="text-xs font-semibold text-teal-800 tabular-nums">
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
                            ? 'bg-teal-700 text-white border-teal-700'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {preset === 0 ? 'Solo' : `+${preset}`}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span className="text-[11px] font-medium text-slate-500">
                      Custom people under lead
                    </span>
                    <div className="flex items-center border border-slate-300 rounded-xl bg-white h-[44px]">
                      <button
                        type="button"
                        onClick={() => setUnderHeads((h) => Math.max(0, h - 1))}
                        aria-label="Decrease people under lead"
                        className="min-w-[44px] h-full flex items-center justify-center text-slate-600 hover:text-slate-900"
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
                        className="w-11 text-center text-sm font-bold font-mono text-slate-900 bg-transparent focus:outline-none tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => setUnderHeads((h) => Math.min(29, h + 1))}
                        aria-label="Increase people under lead"
                        className="min-w-[44px] h-full flex items-center justify-center text-slate-600 hover:text-slate-900"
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
                className="w-full min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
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
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 py-6 px-4 text-center">
                <p className="text-xs font-medium text-slate-600">
                  No leads added yet
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  Enter a lead name, choose how many people are under them, and tap Add Lead.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {members.map((m, idx) => {
                  const under = Math.max(0, m.defaultHeadcount - 1);
                  return (
                    <li
                      key={m.id}
                      className="flex items-center justify-between px-3.5 py-2.5 bg-white gap-2"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-6 h-6 rounded-lg bg-slate-100 text-slate-600 text-xs font-semibold flex items-center justify-center tabular-nums shrink-0">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <span className="block text-sm font-medium text-slate-900 truncate">
                            {m.name}
                          </span>
                          <span className="block text-[11px] text-slate-500 tabular-nums">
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
                          className="min-h-[44px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="text-xs font-bold font-mono text-slate-900 tabular-nums min-w-[24px] text-center">
                          {m.defaultHeadcount}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleUpdateHeads(m.id, 1)}
                          aria-label={`Increase headcount for ${m.name}`}
                          className="min-h-[44px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveMember(m.id)}
                          aria-label={`Remove ${m.name}`}
                          className="min-h-[44px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 ml-0.5"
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
              className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 active:scale-[0.99] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all"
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
