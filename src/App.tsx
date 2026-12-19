import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import {
  ArrowLeft,
  Cloud,
  CloudAlert,
  Download,
  FolderOpen,
  HelpCircle,
  LayoutDashboard,
  Loader2,
  MessageSquarePlus,
  Plus,
  Receipt,
  SlidersHorizontal,
  User,
  Wallet,
} from 'lucide-react';
import { BrandLogo } from './components/BrandLogo';
import { CreatorOverviewTab } from './components/CreatorOverviewTab';
import { ExpensesTab } from './components/ExpensesTab';
import { HelpModal } from './components/HelpModal';
import { MyViewTab } from './components/MyViewTab';
import { OnboardingSetup } from './components/OnboardingSetup';
import { PoolDepositsTab } from './components/PoolDepositsTab';
import { SettingsSyncTab } from './components/SettingsSyncTab';
import {
  GoogleSheetLink,
  MAX_SLOTS,
  PoolDeposit,
  SettledTransfer,
  TabId,
  TripExpense,
  TripSheetSyncStatus,
  TripState,
} from './types/trip';
import { computeTripAnalytics } from './utils/calculations';
import {
  formatGoogleAuthError,
  getGoogleSessionSnapshot,
  googleSignIn,
  googleSignOut,
  GoogleSessionSnapshot,
  subscribeGoogleAuthState,
} from './utils/googleAuth';
import {
  computeTripContentSignature,
  GoogleAuthExpiredError,
  syncTripToGoogleSheet,
} from './utils/googleSheetsSync';
import {
  loadTripsVault,
  saveTripsVault,
  saveTripsVaultSync,
  StoredTripsVault,
} from './utils/storage';
import { applyTheme, loadTheme, ThemeMode } from './utils/theme';

const NAV_ITEMS: Array<{
  id: TabId;
  label: string;
  mobileLabel: string;
  icon: typeof LayoutDashboard;
}> = [
  {
    id: 'overview',
    label: 'Creator Overview',
    mobileLabel: 'Overview',
    icon: LayoutDashboard,
  },
  {
    id: 'myview',
    label: 'My View',
    mobileLabel: 'My View',
    icon: User,
  },
  {
    id: 'expenses',
    label: 'Expenses',
    mobileLabel: 'Expenses',
    icon: Receipt,
  },
  {
    id: 'pool',
    label: 'Pool Deposits',
    mobileLabel: 'Pool',
    icon: Wallet,
  },
  {
    id: 'settings',
    label: 'Settings & Sync',
    mobileLabel: 'Settings',
    icon: SlidersHorizontal,
  },
];

export default function App() {
  const [hydrated, setHydrated] = useState(false);
  const [vault, setVault] = useState<StoredTripsVault>({
    trips: [],
    activeTripId: null,
  });
  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [selectedMemberId, setSelectedMemberId] = useState<string>('');
  const [openAddExpenseRequest, setOpenAddExpenseRequest] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>(() => loadTheme());
  const [googleSession, setGoogleSession] = useState<GoogleSessionSnapshot>(() =>
    getGoogleSessionSnapshot(),
  );
  const [syncStatusByTrip, setSyncStatusByTrip] = useState<
    Record<string, TripSheetSyncStatus>
  >({});
  const [syncRetryTick, setSyncRetryTick] = useState(0);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  );

  const lastSyncedSignatureRef = useRef<Record<string, string>>({});
  const latestSignatureRef = useRef<Record<string, string>>({});
  const syncTimerRef = useRef<number | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const retryAttemptRef = useRef<number>(0);
  const syncInFlightRef = useRef<boolean>(false);
  const pendingSyncRef = useRef<boolean>(false);

  const sidebarNavRef = useRef<HTMLElement>(null);
  const sidebarBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const sidebarMeasuredTripRef = useRef<string | null>(null);
  const [enableSidebarMotion, setEnableSidebarMotion] = useState(false);
  const [sidebarIndicator, setSidebarIndicator] = useState<{
    top: number;
    height: number;
    ready: boolean;
  }>({ top: 0, height: 44, ready: false });

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const handleToggleTheme = (nextTheme?: ThemeMode) => {
    setTheme((prev) => nextTheme ?? (prev === 'dark' ? 'light' : 'dark'));
  };

  const commitVault = (updater: (prev: StoredTripsVault) => StoredTripsVault) => {
    setVault((prev) => {
      const next = updater(prev);
      saveTripsVaultSync(next);
      return next;
    });
  };

  useEffect(() => {
    return subscribeGoogleAuthState((snapshot) => {
      setGoogleSession(snapshot);
    });
  }, []);

  useEffect(() => {
    let active = true;
    loadTripsVault().then((loaded) => {
      if (!active) return;
      for (const t of loaded.trips) {
        if (t.googleSheet?.spreadsheetId) {
          lastSyncedSignatureRef.current[t.id] =
            t.googleSheet.lastSyncedSignature ?? computeTripContentSignature(t);
        }
      }
      setVault(loaded);
      const current = loaded.trips.find((t) => t.id === loaded.activeTripId);
      if (current) {
        setSelectedMemberId(current.members[0]?.id ?? '');
      }
      setHydrated(true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    saveTripsVault(vault);
  }, [hydrated, vault]);

  const trip = useMemo(() => {
    if (!vault.activeTripId) return null;
    return vault.trips.find((t) => t.id === vault.activeTripId) ?? null;
  }, [vault]);

  const analytics = useMemo(() => {
    if (!trip) return null;
    return computeTripAnalytics(trip);
  }, [trip]);

  const handleGoogleSignInAction = useCallback(async () => {
    const res = await googleSignIn();
    return {
      accessToken: res.accessToken,
      userEmail: res.user.email ?? undefined,
    };
  }, []);

  const handleGoogleSignOutAction = useCallback(async () => {
    await googleSignOut();
  }, []);

  const updateTripSheetTimestamp = useCallback(
    (
      tripId: string,
      spreadsheetTitle: string,
      syncedAt: string,
      lastSyncedSignature?: string,
    ) => {
      commitVault((prev) => ({
        ...prev,
        trips: prev.trips.map((t) =>
          t.id === tripId && t.googleSheet
            ? {
                ...t,
                googleSheet: {
                  ...t.googleSheet,
                  spreadsheetTitle,
                  lastSyncedAt: syncedAt,
                  ...(lastSyncedSignature !== undefined
                    ? { lastSyncedSignature }
                    : {}),
                },
              }
            : t,
        ),
      }));
    },
    [],
  );

  // Track connectivity & tab visibility so queued edits auto-sync the moment connection returns
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      retryAttemptRef.current = 0;
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      setSyncRetryTick((tick) => tick + 1);
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    const handleVisibility = () => {
      if (
        document.visibilityState === 'visible' &&
        (typeof navigator === 'undefined' || navigator.onLine !== false)
      ) {
        retryAttemptRef.current = 0;
        setSyncRetryTick((tick) => tick + 1);
      }
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  // Continuous live sync watcher for trips linked to Google Sheets
  const activeTripSignature = useMemo(
    () => (trip?.googleSheet?.spreadsheetId ? computeTripContentSignature(trip) : ''),
    [trip],
  );

  useEffect(() => {
    if (trip?.id && activeTripSignature) {
      latestSignatureRef.current[trip.id] = activeTripSignature;
    }
  }, [trip?.id, activeTripSignature]);

  // Warn before closing tab if a linked trip still has unsynced edits waiting to push
  useEffect(() => {
    if (!trip?.googleSheet?.spreadsheetId || !googleSession.hasToken) return;
    const isDirty =
      Boolean(activeTripSignature) &&
      lastSyncedSignatureRef.current[trip.id] !== activeTripSignature;
    if (!isDirty) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [trip?.id, trip?.googleSheet?.spreadsheetId, googleSession.hasToken, activeTripSignature]);

  useEffect(() => {
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }

    if (!trip || !trip.googleSheet?.spreadsheetId) {
      return;
    }

    const tripId = trip.id;
    const spreadsheetId = trip.googleSheet.spreadsheetId;
    const lastSyncedSig = lastSyncedSignatureRef.current[tripId];

    // Nothing new to sync since initial load or last successful push
    if (lastSyncedSig === activeTripSignature) {
      retryAttemptRef.current = 0;
      setSyncStatusByTrip((prev) => {
        const cur = prev[tripId];
        if (
          !cur ||
          cur.state === 'needs_auth' ||
          cur.state === 'error' ||
          cur.state === 'offline' ||
          cur.state === 'syncing'
        ) {
          return {
            ...prev,
            [tripId]: {
              state: !googleSession.hasToken
                ? 'needs_auth'
                : !isOnline
                  ? 'offline'
                  : 'synced',
              lastSyncedAt: trip.googleSheet?.lastSyncedAt,
              message: !googleSession.hasToken
                ? 'Sign in with Google to keep live sync connected'
                : !isOnline
                  ? 'Offline — viewing saved trip; edits will sync when back online'
                  : undefined,
            },
          };
        }
        return prev;
      });
      return;
    }

    if (!googleSession.accessToken) {
      setSyncStatusByTrip((prev) => ({
        ...prev,
        [tripId]: {
          state: 'needs_auth',
          lastSyncedAt: trip.googleSheet?.lastSyncedAt,
          message: 'Changes saved locally — sign in with Google to sync automatically',
        },
      }));
      return;
    }

    if (!isOnline) {
      setSyncStatusByTrip((prev) => ({
        ...prev,
        [tripId]: {
          state: 'offline',
          lastSyncedAt: prev[tripId]?.lastSyncedAt || trip.googleSheet?.lastSyncedAt,
          message: 'Offline — changes saved locally & will sync automatically when online',
        },
      }));
      return;
    }

    const token = googleSession.accessToken;
    const snapshotTrip = trip;
    const snapshotSig = activeTripSignature;

    setSyncStatusByTrip((prev) => ({
      ...prev,
      [tripId]: {
        state: 'syncing',
        lastSyncedAt: prev[tripId]?.lastSyncedAt || snapshotTrip.googleSheet?.lastSyncedAt,
      },
    }));

    syncTimerRef.current = window.setTimeout(async () => {
      if (syncInFlightRef.current) {
        pendingSyncRef.current = true;
        return;
      }
      syncInFlightRef.current = true;
      let shouldScheduleRetry = false;
      try {
        const result = await syncTripToGoogleSheet(
          snapshotTrip,
          spreadsheetId,
          token,
          { updateTitle: true },
        );
        retryAttemptRef.current = 0;
        lastSyncedSignatureRef.current[tripId] = snapshotSig;
        updateTripSheetTimestamp(
          tripId,
          result.spreadsheetTitle,
          result.syncedAt,
          snapshotSig,
        );
        // If another edit happened while this request was in flight, immediately keep syncing
        if (latestSignatureRef.current[tripId] !== snapshotSig) {
          pendingSyncRef.current = true;
        } else {
          setSyncStatusByTrip((prev) => ({
            ...prev,
            [tripId]: {
              state: 'synced',
              lastSyncedAt: result.syncedAt,
            },
          }));
        }
      } catch (err) {
        if (err instanceof GoogleAuthExpiredError) {
          retryAttemptRef.current = 0;
          setSyncStatusByTrip((prev) => ({
            ...prev,
            [tripId]: {
              state: 'needs_auth',
              lastSyncedAt: snapshotTrip.googleSheet?.lastSyncedAt,
              message: err.message,
            },
          }));
        } else if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          setIsOnline(false);
          setSyncStatusByTrip((prev) => ({
            ...prev,
            [tripId]: {
              state: 'offline',
              lastSyncedAt: snapshotTrip.googleSheet?.lastSyncedAt,
              message: 'Offline — changes saved locally & will sync automatically when online',
            },
          }));
        } else {
          shouldScheduleRetry = true;
          const attempt = retryAttemptRef.current + 1;
          retryAttemptRef.current = attempt;
          const delaySec = Math.min(30, Math.pow(2, attempt));
          setSyncStatusByTrip((prev) => ({
            ...prev,
            [tripId]: {
              state: 'error',
              lastSyncedAt: snapshotTrip.googleSheet?.lastSyncedAt,
              message: `${formatGoogleAuthError(err)} — retrying automatically in ${delaySec}s`,
            },
          }));
          retryTimerRef.current = window.setTimeout(() => {
            retryTimerRef.current = null;
            setSyncRetryTick((tick) => tick + 1);
          }, delaySec * 1000);
        }
      } finally {
        syncInFlightRef.current = false;
        if (!shouldScheduleRetry && pendingSyncRef.current) {
          pendingSyncRef.current = false;
          setSyncRetryTick((tick) => tick + 1);
        }
      }
    }, 650);

    return () => {
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
    };
  }, [
    trip,
    activeTripSignature,
    googleSession.accessToken,
    googleSession.hasToken,
    isOnline,
    updateTripSheetTimestamp,
    syncRetryTick,
  ]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [activeTab, trip?.id]);

  const updateSidebarIndicator = useCallback(() => {
    const navEl = sidebarNavRef.current;
    const activeEl = sidebarBtnRefs.current[activeTab];
    if (!navEl || !activeEl) return;

    const nextTop = activeEl.offsetTop;
    const nextHeight = activeEl.offsetHeight;

    setSidebarIndicator((prev) => {
      if (prev.ready && prev.top === nextTop && prev.height === nextHeight) {
        return prev;
      }
      return { top: nextTop, height: nextHeight, ready: true };
    });

    if (sidebarMeasuredTripRef.current !== (trip?.id ?? null)) {
      sidebarMeasuredTripRef.current = trip?.id ?? null;
      setEnableSidebarMotion(false);
      requestAnimationFrame(() => {
        setEnableSidebarMotion(true);
      });
    }
  }, [activeTab, trip?.id]);

  const useIsomorphicLayoutEffect =
    typeof window !== 'undefined' ? useLayoutEffect : useEffect;

  useIsomorphicLayoutEffect(() => {
    if (!trip) {
      sidebarMeasuredTripRef.current = null;
      setEnableSidebarMotion(false);
      return;
    }
    updateSidebarIndicator();
  }, [trip, updateSidebarIndicator]);

  useEffect(() => {
    const navEl = sidebarNavRef.current;
    if (!trip || !navEl || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      updateSidebarIndicator();
    });
    observer.observe(navEl);
    return () => observer.disconnect();
  }, [trip, updateSidebarIndicator]);

  const backNavRef = useRef({
    helpOpen: false,
    hasActiveTrip: false,
    activeTab: 'overview' as TabId,
  });
  backNavRef.current = {
    helpOpen,
    hasActiveTrip: Boolean(trip),
    activeTab,
  };

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let active = true;
    const listenerPromise = CapacitorApp.addListener('backButton', () => {
      const {
        helpOpen: isHelpOpen,
        hasActiveTrip,
        activeTab: currentTab,
      } = backNavRef.current;
      if (isHelpOpen) {
        setHelpOpen(false);
        return;
      }
      if (hasActiveTrip && currentTab !== 'overview') {
        setActiveTab('overview');
        return;
      }
      if (hasActiveTrip) {
        commitVault((prev) => ({
          ...prev,
          activeTripId: null,
        }));
        return;
      }
      CapacitorApp.exitApp();
    });

    return () => {
      active = false;
      listenerPromise.then((handle) => {
        if (!active || handle) {
          handle.remove();
        }
      });
    };
  }, []);

  const effectiveSelectedMemberId = useMemo(() => {
    if (!trip || trip.members.length === 0) return '';
    if (trip.members.some((m) => m.id === selectedMemberId)) {
      return selectedMemberId;
    }
    return trip.members[0].id;
  }, [trip, selectedMemberId]);

  const updateTrip = (updater: (prev: TripState) => TripState) => {
    commitVault((prev) => {
      if (!prev.activeTripId) return prev;
      return {
        ...prev,
        trips: prev.trips.map((t) =>
          t.id === prev.activeTripId
            ? {
                ...updater(t),
                updatedAt: new Date().toISOString(),
              }
            : t,
        ),
      };
    });
  };

  const handleCreateOrImportTrip = (nextTrip: TripState) => {
    const sig = nextTrip.googleSheet?.spreadsheetId
      ? computeTripContentSignature(nextTrip)
      : undefined;
    const stamped: TripState = {
      ...nextTrip,
      googleSheet: nextTrip.googleSheet
        ? {
            ...nextTrip.googleSheet,
            lastSyncedSignature: sig,
          }
        : undefined,
      updatedAt: new Date().toISOString(),
    };
    if (stamped.googleSheet?.spreadsheetId && sig) {
      lastSyncedSignatureRef.current[stamped.id] = sig;
      setSyncStatusByTrip((prev) => ({
        ...prev,
        [stamped.id]: {
          state: 'synced',
          lastSyncedAt: stamped.googleSheet?.lastSyncedAt || stamped.updatedAt,
        },
      }));
    }
    commitVault((prev) => {
      const exists = prev.trips.some((t) => t.id === stamped.id);
      const updatedList = exists
        ? prev.trips.map((t) => (t.id === stamped.id ? stamped : t))
        : [stamped, ...prev.trips];
      return {
        trips: updatedList,
        activeTripId: stamped.id,
      };
    });
    setSelectedMemberId(stamped.members[0]?.id ?? '');
    setActiveTab('overview');
  };

  const handleAttachGoogleSheetToTrip = (
    tripId: string,
    link: GoogleSheetLink,
  ) => {
    const target = vault.trips.find((t) => t.id === tripId);
    const sig = target ? computeTripContentSignature(target) : undefined;
    if (sig) {
      lastSyncedSignatureRef.current[tripId] = sig;
    }
    setSyncStatusByTrip((prev) => ({
      ...prev,
      [tripId]: {
        state: 'synced',
        lastSyncedAt: link.lastSyncedAt || new Date().toISOString(),
      },
    }));
    commitVault((prev) => ({
      ...prev,
      trips: prev.trips.map((t) =>
        t.id === tripId
          ? {
              ...t,
              googleSheet: {
                ...link,
                ...(sig ? { lastSyncedSignature: sig } : {}),
              },
              updatedAt: new Date().toISOString(),
            }
          : t,
      ),
    }));
  };

  const handleDetachGoogleSheetFromTrip = (tripId: string) => {
    delete lastSyncedSignatureRef.current[tripId];
    setSyncStatusByTrip((prev) => {
      const next = { ...prev };
      delete next[tripId];
      return next;
    });
    commitVault((prev) => ({
      ...prev,
      trips: prev.trips.map((t) => {
        if (t.id !== tripId) return t;
        const { googleSheet: _removed, ...rest } = t;
        return {
          ...rest,
          storageMode: 'local_and_sheet',
          updatedAt: new Date().toISOString(),
        };
      }),
    }));
  };

  const handleOpenSavedTrip = (tripId: string) => {
    const target = vault.trips.find((t) => t.id === tripId);
    if (!target) return;
    commitVault((prev) => ({
      ...prev,
      activeTripId: tripId,
    }));
    setSelectedMemberId(target.members[0]?.id ?? '');
    setActiveTab('overview');
  };

  const handleDeleteSavedTrip = (tripId: string) => {
    commitVault((prev) => ({
      trips: prev.trips.filter((t) => t.id !== tripId),
      activeTripId: prev.activeTripId === tripId ? null : prev.activeTripId,
    }));
  };

  const handleBackToWelcome = () => {
    commitVault((prev) => ({
      ...prev,
      activeTripId: null,
    }));
  };

  const handleDeleteActiveTrip = () => {
    if (!trip) return;
    const idToDelete = trip.id;
    commitVault((prev) => ({
      trips: prev.trips.filter((t) => t.id !== idToDelete),
      activeTripId: null,
    }));
    setSelectedMemberId('');
    setActiveTab('overview');
  };

  const handleSaveExpense = (expense: TripExpense) => {
    updateTrip((prev) => {
      const exists = prev.expenses.some((e) => e.id === expense.id);
      const cleanCat = expense.category.trim();
      const hasCat = prev.categories.some(
        (c) => c.toLowerCase() === cleanCat.toLowerCase(),
      );
      const nextCategories =
        cleanCat && !hasCat && prev.categories.length < MAX_SLOTS
          ? [...prev.categories, cleanCat]
          : prev.categories;
      return {
        ...prev,
        categories: nextCategories,
        expenses: exists
          ? prev.expenses.map((e) => (e.id === expense.id ? expense : e))
          : [expense, ...prev.expenses],
      };
    });
  };

  const handleAddCategory = (categoryName: string) => {
    const clean = categoryName.trim();
    if (!clean) return;
    updateTrip((prev) => {
      if (prev.categories.length >= MAX_SLOTS) return prev;
      if (prev.categories.some((c) => c.toLowerCase() === clean.toLowerCase())) {
        return prev;
      }
      return {
        ...prev,
        categories: [...prev.categories, clean],
      };
    });
  };

  const handleDeleteExpense = (id: string) => {
    updateTrip((prev) => ({
      ...prev,
      expenses: prev.expenses.filter((e) => e.id !== id),
    }));
  };

  const handleSaveDeposit = (deposit: PoolDeposit) => {
    updateTrip((prev) => {
      const exists = prev.poolDeposits.some((d) => d.id === deposit.id);
      return {
        ...prev,
        poolDeposits: exists
          ? prev.poolDeposits.map((d) => (d.id === deposit.id ? deposit : d))
          : [deposit, ...prev.poolDeposits],
      };
    });
  };

  const handleDeleteDeposit = (id: string) => {
    updateTrip((prev) => ({
      ...prev,
      poolDeposits: prev.poolDeposits.filter((d) => d.id !== id),
    }));
  };

  const handleAddSettledTransfer = (record: SettledTransfer) => {
    updateTrip((prev) => ({
      ...prev,
      settledTransfers: [...prev.settledTransfers, record],
    }));
  };

  const handleRemoveSettledTransfer = (id: string) => {
    updateTrip((prev) => ({
      ...prev,
      settledTransfers: prev.settledTransfers.filter((s) => s.id !== id),
    }));
  };

  const handleQuickExport = async () => {
    if (!trip) return;
    try {
      const { exportTripExcel } = await import('./utils/excelWorkbook');
      const res = await exportTripExcel(trip, 'download');
      setExportNotice(
        res === 'shared' ? 'Workbook shared' : 'Excel (.xlsx) downloaded',
      );
      setTimeout(() => setExportNotice(null), 2600);
    } catch {
      setExportNotice('Could not export Excel');
      setTimeout(() => setExportNotice(null), 2600);
    }
  };

  if (!hydrated) {
    return (
      <div className="min-h-dvh bg-[#F5F7F8] dark:bg-[#0B0F17] flex items-center justify-center">
        <div className="text-sm font-medium text-slate-500 dark:text-slate-400">
          Loading local trip data...
        </div>
      </div>
    );
  }

  if (!trip || !analytics) {
    return (
      <>
        <OnboardingSetup
          savedTrips={vault.trips}
          theme={theme}
          googleSession={googleSession}
          onGoogleSignIn={handleGoogleSignInAction}
          onGoogleSignOut={handleGoogleSignOutAction}
          onLinkSavedTripSheet={handleAttachGoogleSheetToTrip}
          onToggleTheme={handleToggleTheme}
          onOpenTrip={handleOpenSavedTrip}
          onDeleteSavedTrip={handleDeleteSavedTrip}
          onCreateTrip={handleCreateOrImportTrip}
          onImportTrip={handleCreateOrImportTrip}
          onOpenHelp={() => setHelpOpen(true)}
        />
        <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
      </>
    );
  }

  const activeSyncStatus: TripSheetSyncStatus = syncStatusByTrip[trip.id] ?? {
    state: trip.googleSheet
      ? googleSession.hasToken
        ? 'synced'
        : 'needs_auth'
      : 'idle',
    lastSyncedAt: trip.googleSheet?.lastSyncedAt,
  };

  const activeNavIndex = Math.max(
    0,
    NAV_ITEMS.findIndex((n) => n.id === activeTab),
  );
  const activeNav = NAV_ITEMS[activeNavIndex] ?? NAV_ITEMS[0];

  return (
    <div className="min-h-dvh bg-[#F5F7F8] dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white dark:bg-[#111824] border-r border-slate-200/85 dark:border-white/[0.08] z-30">
        <div className="px-5 py-5 border-b border-slate-100 dark:border-white/[0.07] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-display text-sm font-bold text-teal-700 dark:text-teal-400 whitespace-nowrap inline-flex items-center gap-2">
              <BrandLogo size={22} className="rounded-md" />
              <span>TripLedger</span>
            </span>
            <button
              type="button"
              onClick={handleBackToWelcome}
              className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-200/70 dark:hover:bg-white/[0.11] text-[11px] font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
            >
              <FolderOpen className="w-3 h-3" />
              <span>All Trips</span>
            </button>
          </div>
          <div>
            <h1 className="font-display text-lg font-bold text-slate-950 dark:text-white truncate">
              {trip.tripName}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {analytics.activeLeadsCount} leads · {analytics.defaultTotalTravellers}{' '}
              travellers
            </p>
          </div>
        </div>

        <nav
          ref={sidebarNavRef}
          className="relative flex-1 px-3 py-4 space-y-1"
          aria-label="Main navigation"
        >
          {/* Sliding Active Sidebar Highlight */}
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute left-3 right-3 top-0 rounded-xl bg-teal-50 dark:bg-teal-500/15 border border-teal-200/60 dark:border-teal-400/20 flex items-center ${
              enableSidebarMotion ? 'sliding-indicator' : ''
            }`}
            style={{
              height: `${sidebarIndicator.height}px`,
              transform: `translate3d(0, ${sidebarIndicator.top}px, 0)`,
              opacity: sidebarIndicator.ready ? 1 : 0,
            }}
          >
            <span className="w-[3px] h-5 rounded-r-full bg-teal-700 dark:bg-teal-400" />
          </span>

          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                ref={(el) => {
                  sidebarBtnRefs.current[item.id] = el;
                }}
                type="button"
                data-press="sidebar"
                onClick={() => setActiveTab(item.id)}
                className={`relative z-10 w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-3 transition-colors duration-200 whitespace-nowrap ${
                  active
                    ? 'text-teal-800 dark:text-teal-300'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/70 dark:hover:bg-white/[0.04] hover:text-slate-950 dark:hover:text-slate-100'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 transition-colors duration-200 ${
                    active ? 'text-teal-700 dark:text-teal-300' : 'text-slate-400 dark:text-slate-500'
                  }`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-100 dark:border-white/[0.07] space-y-2">
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            className="w-full min-h-[40px] px-3.5 py-2 rounded-xl text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.05] hover:text-slate-950 dark:hover:text-slate-100 text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <HelpCircle className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <span>Field Guide</span>
          </button>
          <a
            href="https://forms.gle/Nnpv5G4ggEgiDK4Z9"
            target="_blank"
            rel="noopener noreferrer"
            data-press="button"
            className="w-full min-h-[40px] px-3.5 py-2 rounded-xl text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.05] hover:text-slate-950 dark:hover:text-slate-100 text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <MessageSquarePlus className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <span>Send Feedback</span>
          </a>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-dvh">
        {/* Compact Sticky Top App Bar (52px + safe top on mobile) */}
        <header className="sticky top-0 z-30 pt-safe bg-white/95 dark:bg-[#111824]/92 backdrop-blur-md border-b border-slate-200/80 dark:border-white/[0.08]">
          <div className="h-[52px] lg:h-16 px-3 sm:px-4 lg:px-8 flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1 flex items-center gap-2">
              <button
                type="button"
                onClick={handleBackToWelcome}
                aria-label="Back to all saved trips"
                title="All Saved Trips"
                className="lg:hidden min-h-[44px] min-w-[40px] -ml-1.5 flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <span className="font-display text-sm lg:text-lg font-bold text-slate-950 dark:text-white truncate">
                {trip.tripName}
              </span>
              <span className="hidden sm:inline text-xs text-slate-300 dark:text-slate-600">/</span>
              <span className="hidden sm:inline text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                {activeNav.label}
              </span>
            </div>

            {/* Role / Member Quick Switcher + Live Sheet Indicator + Quick Export */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {trip.googleSheet && (
                <button
                  type="button"
                  onClick={async () => {
                    if (activeSyncStatus.state === 'needs_auth') {
                      try {
                        await handleGoogleSignInAction();
                      } catch {
                        setActiveTab('settings');
                      }
                    } else {
                      setActiveTab('settings');
                    }
                  }}
                  title={
                    activeSyncStatus.message ||
                    (activeSyncStatus.state === 'syncing'
                      ? 'Syncing to Google Sheets...'
                      : 'Google Sheets live sync active — open Settings & Sync')
                  }
                  className={`min-h-[38px] px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    activeSyncStatus.state === 'needs_auth' ||
                    activeSyncStatus.state === 'error' ||
                    activeSyncStatus.state === 'offline'
                      ? 'border-amber-300 dark:border-amber-400/35 bg-amber-50 dark:bg-amber-500/15 text-amber-900 dark:text-amber-200'
                      : 'border-emerald-200 dark:border-emerald-400/25 bg-emerald-50 dark:bg-emerald-500/12 text-emerald-800 dark:text-emerald-300'
                  }`}
                >
                  {activeSyncStatus.state === 'syncing' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : activeSyncStatus.state === 'needs_auth' ||
                    activeSyncStatus.state === 'error' ||
                    activeSyncStatus.state === 'offline' ? (
                    <CloudAlert className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Cloud className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="hidden md:inline">
                    {activeSyncStatus.state === 'syncing'
                      ? 'Syncing...'
                      : activeSyncStatus.state === 'offline'
                        ? 'Offline · Queued'
                        : activeSyncStatus.state === 'needs_auth'
                          ? 'Reconnect Sheets'
                          : activeSyncStatus.state === 'error'
                            ? 'Retrying Sync'
                            : 'Sheets Live'}
                  </span>
                </button>
              )}

              <label htmlFor="top-role-switch" className="sr-only">
                Switch view or member
              </label>
              <select
                id="top-role-switch"
                value={activeTab === 'myview' ? effectiveSelectedMemberId : '__creator__'}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__creator__') {
                    setActiveTab('overview');
                  } else {
                    setSelectedMemberId(val);
                    setActiveTab('myview');
                  }
                }}
                className="min-h-[40px] max-w-[120px] sm:max-w-[170px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-white/[0.10] bg-slate-50 dark:bg-[#192231] text-xs font-semibold text-slate-800 dark:text-slate-100 truncate focus:outline-none focus:ring-2 focus:ring-teal-700/20 dark:focus:ring-teal-400/25"
              >
                <option value="__creator__">Creator View</option>
                {trip.members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setHelpOpen(true)}
                aria-label="Open help guide"
                title="How to use TripLedger"
                className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-100 dark:bg-[#192231] hover:bg-slate-200/70 dark:hover:bg-[#222D40] text-slate-700 dark:text-slate-200 flex items-center justify-center transition-colors"
              >
                <HelpCircle className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={handleQuickExport}
                aria-label="Download Excel report"
                title="Download 5-tab Excel (.xlsx)"
                className="min-h-[40px] min-w-[40px] lg:px-3.5 rounded-xl bg-teal-50 dark:bg-teal-500/15 hover:bg-teal-100 dark:hover:bg-teal-500/25 text-teal-800 dark:text-teal-300 border border-teal-200/80 dark:border-teal-400/25 flex items-center justify-center gap-1.5 transition-colors"
              >
                <Download className="w-4 h-4" />
                <span className="hidden md:inline text-xs font-semibold whitespace-nowrap">
                  Export .xlsx
                </span>
              </button>
            </div>
          </div>
        </header>

        {/* Export Feedback Toast */}
        {exportNotice && (
          <div className="fixed top-16 right-4 z-50 px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-[#192231] border border-slate-700/60 dark:border-teal-400/30 text-white text-xs font-semibold shadow-lg animate-pop-in">
            {exportNotice}
          </div>
        )}

        {/* Scrollable Workspace Content */}
        <main className="flex-1 w-full max-w-7xl mx-auto px-3.5 sm:px-5 lg:px-8 py-5 sm:py-6 pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] lg:pb-12">
          <div key={activeTab} className="animate-panel-enter">
            {activeTab === 'overview' && (
              <CreatorOverviewTab
                trip={trip}
                analytics={analytics}
                onAddSettledTransfer={handleAddSettledTransfer}
                onRemoveSettledTransfer={handleRemoveSettledTransfer}
                onSelectMemberView={(memberId) => {
                  setSelectedMemberId(memberId);
                  setActiveTab('myview');
                }}
                onQuickAddExpense={() => {
                  setActiveTab('expenses');
                  setOpenAddExpenseRequest(true);
                }}
              />
            )}

            {activeTab === 'myview' && (
              <MyViewTab
                trip={trip}
                analytics={analytics}
                selectedMemberId={effectiveSelectedMemberId}
                onSelectMemberId={setSelectedMemberId}
                onAddSettledTransfer={handleAddSettledTransfer}
              />
            )}

            {activeTab === 'expenses' && (
              <ExpensesTab
                trip={trip}
                analytics={analytics}
                onSaveExpense={handleSaveExpense}
                onDeleteExpense={handleDeleteExpense}
                onAddCategory={handleAddCategory}
                openAddRequest={openAddExpenseRequest}
                onConsumeAddRequest={() => setOpenAddExpenseRequest(false)}
              />
            )}

            {activeTab === 'pool' && (
              <PoolDepositsTab
                trip={trip}
                analytics={analytics}
                onSaveDeposit={handleSaveDeposit}
                onDeleteDeposit={handleDeleteDeposit}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsSyncTab
                trip={trip}
                analytics={analytics}
                theme={theme}
                googleSession={googleSession}
                syncStatus={activeSyncStatus}
                onGoogleSignIn={handleGoogleSignInAction}
                onGoogleSignOut={handleGoogleSignOutAction}
                onAttachGoogleSheet={(link) =>
                  handleAttachGoogleSheetToTrip(trip.id, link)
                }
                onDetachGoogleSheet={() =>
                  handleDetachGoogleSheetFromTrip(trip.id)
                }
                onSyncSheetSuccess={(syncedAt) => {
                  const sig = computeTripContentSignature(trip);
                  lastSyncedSignatureRef.current[trip.id] = sig;
                  retryAttemptRef.current = 0;
                  updateTripSheetTimestamp(
                    trip.id,
                    trip.googleSheet?.spreadsheetTitle ||
                      `${trip.tripName} — TripLedger`,
                    syncedAt,
                    sig,
                  );
                  setSyncStatusByTrip((prev) => ({
                    ...prev,
                    [trip.id]: { state: 'synced', lastSyncedAt: syncedAt },
                  }));
                }}
                onToggleTheme={handleToggleTheme}
                onUpdateTrip={updateTrip}
                onReplaceTrip={handleCreateOrImportTrip}
                onBackToAllTrips={handleBackToWelcome}
                onDeleteTrip={handleDeleteActiveTrip}
                onOpenHelp={() => setHelpOpen(true)}
              />
            )}
          </div>
        </main>
      </div>

      {/* Global Floating Add Expense Button (hidden on Pool tab which has Add Deposit) */}
      {activeTab !== 'pool' && (
        <button
          type="button"
          onClick={() => {
            setActiveTab('expenses');
            setOpenAddExpenseRequest(true);
          }}
          className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] lg:bottom-6 right-4 lg:right-7 z-30 min-h-[50px] px-5 rounded-2xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 active:scale-[0.97] text-white shadow-lg shadow-teal-950/20 flex items-center gap-2 text-sm font-semibold transition-all whitespace-nowrap"
        >
          <Plus className="w-5 h-5" />
          <span>Add Expense</span>
        </button>
      )}

      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />

      {/* Mobile Fixed Bottom Navigation Bar (5 evenly spaced tabs) */}
      <nav
        aria-label="Mobile bottom navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#111824]/95 backdrop-blur-md border-t border-slate-200/90 dark:border-white/[0.08] pb-safe select-none"
      >
        <div className="relative grid grid-cols-5 h-[60px] items-center">
          {/* Sliding Mobile Active Highlight & Top Bar */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-1.5 left-0 w-1/5 px-1.5 sliding-indicator"
            style={{
              transform: `translate3d(${activeNavIndex * 100}%, 0, 0)`,
            }}
          >
            <span className="block w-full h-full rounded-xl bg-teal-50/85 dark:bg-teal-500/12" />
          </span>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 w-1/5 flex justify-center sliding-indicator"
            style={{
              transform: `translate3d(${activeNavIndex * 100}%, 0, 0)`,
            }}
          >
            <span className="w-8 h-[2.5px] rounded-b-full bg-teal-700 dark:bg-teal-400" />
          </span>

          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-press="segment"
                onClick={() => setActiveTab(item.id)}
                className={`relative z-10 h-full min-w-[44px] flex flex-col items-center justify-center transition-colors duration-200 ${
                  active
                    ? 'text-teal-700 dark:text-teal-400'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <Icon
                  className="w-5 h-5 transition-transform duration-200"
                  strokeWidth={active ? 2.4 : 1.9}
                />
                <span
                  className={`text-[10px] mt-1 tracking-tight whitespace-nowrap ${
                    active ? 'font-bold' : 'font-medium'
                  }`}
                >
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
