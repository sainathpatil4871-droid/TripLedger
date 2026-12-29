import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import {
  AlertCircle,
  ArrowLeft,
  Cloud,
  Download,
  Eye,
  FileText,
  FolderOpen,
  HelpCircle,
  LayoutDashboard,
  Loader2,
  Lock,
  MessageSquarePlus,
  Plus,
  Receipt,
  SlidersHorizontal,
  User,
  Wallet,
} from 'lucide-react';
import { BottomSheet } from './components/BottomSheet';
import { BrandLogo } from './components/BrandLogo';
import { CombinedReportView } from './components/CombinedReportView';
import { CreatorOverviewTab } from './components/CreatorOverviewTab';
import { ExpensesTab } from './components/ExpensesTab';
import { HelpModal } from './components/HelpModal';
import { LobbyIdentitySheet } from './components/LobbyIdentitySheet';
import { LobbyViewerActionsSheet } from './components/LobbyViewerActionsSheet';
import { MyViewTab } from './components/MyViewTab';
import { OnboardingSetup } from './components/OnboardingSetup';
import { PoolDepositsTab } from './components/PoolDepositsTab';
import { SettingsSubPage, SettingsSyncTab } from './components/SettingsSyncTab';
import { testConnection } from './lib/firebase';
import {
  CloudSyncStatus,
  MAX_CATEGORIES,
  MemberSlot,
  PoolDeposit,
  SettledTransfer,
  TabId,
  TripExpense,
  TripState,
  UserInviteSummary,
} from './types/trip';
import { computeTripAnalytics } from './utils/calculations';
import { findMatchingMemberId } from './utils/memberMatch';
import {
  acceptCoEditorInvite,
  declineCoEditorInvite,
  deleteCloudDeposit,
  deleteCloudExpense,
  deleteCloudSettlement,
  deleteCloudTripPermanently,
  listMyCloudTrips,
  listMyPendingInvites,
  lookupLobbyTripId,
  normalizeLobbyCode,
  publishTripToCloud,
  saveCloudDeposit,
  saveCloudExpense,
  saveCloudSettlement,
  subscribeActiveCloudTrip,
  updateCloudTripHeader,
} from './utils/firestoreTrips';
import {
  formatGoogleAuthError,
  getGoogleSessionSnapshot,
  googleSignIn,
  googleSignOut,
  GoogleSessionSnapshot,
  subscribeGoogleAuthState,
} from './utils/googleAuth';
import {
  clearActiveCloudSession,
  loadActiveSession,
  loadTripsVault,
  saveActiveSession,
  saveTripsVault,
  saveTripsVaultSync,
  StoredTripsVault,
} from './utils/storage';
import { applyTheme, loadTheme, ThemeMode } from './utils/theme';
import {
  consumePendingSharedReceipt,
  parseSharedReceipt,
  SharedReceiptDraft,
  SharedReceiptPayload,
} from './utils/sharedReceipt';

type ActiveWorkspaceTab = TabId | 'report';

const LS_LOBBY_IDENTITY_KEY = 'tripledger_lobby_identity_v1';

function loadConfirmedLobbyMembers(): Record<string, string> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(LS_LOBBY_IDENTITY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveConfirmedLobbyMember(tripId: string, memberId: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const current = loadConfirmedLobbyMembers();
    current[tripId] = memberId;
    localStorage.setItem(LS_LOBBY_IDENTITY_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage quota errors
  }
}

const EDITOR_NAV_ITEMS: Array<{
  id: ActiveWorkspaceTab;
  label: string;
  mobileLabel: string;
  icon: typeof LayoutDashboard;
}> = [
  {
    id: 'overview',
    label: 'Dashboard',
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
    label: 'Settings & Lobby',
    mobileLabel: 'Settings',
    icon: SlidersHorizontal,
  },
];

const VIEWER_NAV_ITEMS: Array<{
  id: ActiveWorkspaceTab;
  label: string;
  mobileLabel: string;
  icon: typeof LayoutDashboard;
}> = [
  {
    id: 'overview',
    label: 'Live Dashboard',
    mobileLabel: 'Dashboard',
    icon: LayoutDashboard,
  },
  {
    id: 'report',
    label: 'Combined Report',
    mobileLabel: 'Combined',
    icon: FileText,
  },
  {
    id: 'myview',
    label: 'My View',
    mobileLabel: 'My View',
    icon: User,
  },
];

export default function App() {
  const [hydrated, setHydrated] = useState(false);
  const [vault, setVault] = useState<StoredTripsVault>({
    trips: [],
    activeTripId: null,
  });
  const initialSessionRef = useRef(loadActiveSession());
  const [activeTab, setActiveTab] = useState<ActiveWorkspaceTab>(
    () => initialSessionRef.current.activeTab,
  );
  const [settingsSubPage, setSettingsSubPage] = useState<SettingsSubPage>('none');
  const [selectedMemberId, setSelectedMemberId] = useState<string>(
    () => initialSessionRef.current.selectedMemberId,
  );
  const [openAddExpenseRequest, setOpenAddExpenseRequest] = useState(false);
  const [pendingSharedReceipt, setPendingSharedReceipt] =
    useState<SharedReceiptPayload | null>(null);
  const [sharedReceiptDraft, setSharedReceiptDraft] =
    useState<SharedReceiptDraft | null>(null);
  const [receiptTripPickerOpen, setReceiptTripPickerOpen] = useState(false);
  const handledShareIdsRef = useRef<Set<string>>(new Set());
  const [toastNotice, setToastNotice] = useState<{
    text: string;
    tone?: 'default' | 'error';
  } | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [viewerActionsOpen, setViewerActionsOpen] = useState(false);
  const [lobbyIdentityOpen, setLobbyIdentityOpen] = useState(false);
  const [lobbyEntryPendingPrompt, setLobbyEntryPendingPrompt] = useState(false);
  const [confirmedLobbyMap, setConfirmedLobbyMap] = useState<Record<string, string>>(
    () => loadConfirmedLobbyMembers(),
  );
  const lobbyPromptedTripRef = useRef<string | null>(null);
  const lobbyInitializedMemberTripRef = useRef<string | null>(null);
  const [theme, setTheme] = useState<ThemeMode>(() => loadTheme());
  const [googleSession, setGoogleSession] = useState<GoogleSessionSnapshot>(() =>
    getGoogleSessionSnapshot(),
  );

  // Cloud Trips & Live Lobby State
  const [cloudTrips, setCloudTrips] = useState<TripState[]>([]);
  const [pendingInvites, setPendingInvites] = useState<UserInviteSummary[]>([]);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [activeCloudTripId, setActiveCloudTripId] = useState<string | null>(
    () => initialSessionRef.current.cloudTripId,
  );
  const [cloudActiveTrip, setCloudActiveTrip] = useState<TripState | null>(null);
  const [cloudLoadingActive, setCloudLoadingActive] = useState<boolean>(
    () => Boolean(initialSessionRef.current.cloudTripId),
  );
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus>({
    state: 'idle',
  });
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  );

  const cloudHeaderDebounceRef = useRef<number | null>(null);
  const pendingSubcollectionsRef = useRef<{
    tripId: string;
    expenses: TripExpense[] | null;
    poolDeposits: PoolDeposit[] | null;
    settledTransfers: SettledTransfer[] | null;
  }>({ tripId: '', expenses: null, poolDeposits: null, settledTransfers: null });
  const urlLobbyCheckedRef = useRef(false);
  const isOnlineRef = useRef(isOnline);
  isOnlineRef.current = isOnline;

  const sidebarNavRef = useRef<HTMLElement>(null);
  const sidebarBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const sidebarMeasuredTripRef = useRef<string | null>(null);
  const [enableSidebarMotion, setEnableSidebarMotion] = useState(false);
  const [sidebarIndicator, setSidebarIndicator] = useState<{
    top: number;
    height: number;
    ready: boolean;
  }>({ top: 0, height: 44, ready: false });

  const showToast = useCallback((text: string, tone: 'default' | 'error' = 'default') => {
    setToastNotice({ text, tone });
    window.setTimeout(() => {
      setToastNotice((prev) => (prev?.text === text ? null : prev));
    }, 3200);
  }, []);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const handleToggleTheme = (nextTheme?: ThemeMode) => {
    setTheme((prev) => nextTheme ?? (prev === 'dark' ? 'light' : 'dark'));
  };

  const commitVault = useCallback(
    (updater: (prev: StoredTripsVault) => StoredTripsVault) => {
      setVault((prev) => {
        const next = updater(prev);
        saveTripsVaultSync(next);
        return next;
      });
    },
    [],
  );

  // One-time Firestore connectivity probe & Auth listener
  useEffect(() => {
    testConnection();
    return subscribeGoogleAuthState((snapshot) => {
      setGoogleSession(snapshot);
    });
  }, []);

  // Track online/offline status for cloud sync indicator
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Load local offline trips vault
  useEffect(() => {
    let active = true;
    loadTripsVault().then((loaded) => {
      if (!active) return;
      setVault(loaded);
      const current = loaded.trips.find((t) => t.id === loaded.activeTripId);
      if (current && !initialSessionRef.current.cloudTripId) {
        setSelectedMemberId((prev) =>
          prev && current.members.some((m) => m.id === prev)
            ? prev
            : (current.members[0]?.id ?? ''),
        );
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

  // Persist active cloud trip, active tab, and selected member across refreshes
  useEffect(() => {
    if (!hydrated) return;
    saveActiveSession({
      cloudTripId: activeCloudTripId,
      activeTab,
      selectedMemberId,
    });
  }, [hydrated, activeCloudTripId, activeTab, selectedMemberId]);

  // Keep sync status badge responsive to connectivity changes without tearing down listeners
  useEffect(() => {
    if (!activeCloudTripId) return;
    if (!isOnline) {
      setCloudSyncStatus((prev) => ({ ...prev, state: 'offline' }));
    } else {
      setCloudSyncStatus((prev) =>
        prev.state === 'offline' ? { ...prev, state: 'synced' } : prev,
      );
    }
  }, [isOnline, activeCloudTripId]);

  // Refresh signed-in user's cloud trips & pending Co-Editor invites
  const refreshCloudLists = useCallback(async () => {
    const user = googleSession.user;
    if (!user?.uid) {
      setCloudTrips([]);
      setPendingInvites([]);
      return;
    }
    setLoadingCloud(true);
    try {
      const [trips, invites] = await Promise.all([
        listMyCloudTrips(user.uid),
        user.email ? listMyPendingInvites(user.email) : Promise.resolve([]),
      ]);
      setCloudTrips(trips);
      setPendingInvites(invites);
    } catch {
      // Quietly avoid noisy errors if offline
    } finally {
      setLoadingCloud(false);
    }
  }, [googleSession.user]);

  useEffect(() => {
    if (!googleSession.ready) return;
    refreshCloudLists();
  }, [googleSession.ready, googleSession.user?.uid, refreshCloudLists]);

  // Live Firestore subscription for the currently opened cloud trip (owner, co-editor, or lobby viewer)
  useEffect(() => {
    if (!activeCloudTripId) {
      setCloudActiveTrip(null);
      setCloudLoadingActive(false);
      setCloudSyncStatus({ state: 'idle' });
      return;
    }

    // CRITICAL: Wait until Firebase Auth finishes restoring persisted session before subscribing,
    // otherwise private/paused trips falsely trigger permission-denied and redirect to Welcome.
    if (!googleSession.ready) {
      setCloudLoadingActive(true);
      return;
    }

    setCloudLoadingActive(true);
    setCloudSyncStatus({ state: isOnlineRef.current ? 'syncing' : 'offline' });
    pendingSubcollectionsRef.current = {
      tripId: activeCloudTripId,
      expenses: null,
      poolDeposits: null,
      settledTransfers: null,
    };

    const currentUid = googleSession.user?.uid ?? null;
    const unsub = subscribeActiveCloudTrip(activeCloudTripId, currentUid, {
      onTripHeader: (header) => {
        setCloudActiveTrip((prev) => {
          const pending =
            pendingSubcollectionsRef.current.tripId === activeCloudTripId
              ? pendingSubcollectionsRef.current
              : null;
          const base: TripState =
            prev && prev.id === activeCloudTripId
              ? prev
              : {
                  id: activeCloudTripId,
                  ...header,
                  poolDeposits: pending?.poolDeposits ?? [],
                  expenses: pending?.expenses ?? [],
                  settledTransfers: pending?.settledTransfers ?? [],
                };
          return {
            ...base,
            ...header,
            id: activeCloudTripId,
          };
        });
        setCloudLoadingActive(false);
        setCloudSyncStatus({
          state: isOnlineRef.current ? 'synced' : 'offline',
          lastSyncedAt: new Date().toISOString(),
        });
      },
      onExpenses: (expenses) => {
        if (pendingSubcollectionsRef.current.tripId === activeCloudTripId) {
          pendingSubcollectionsRef.current.expenses = expenses;
        }
        setCloudActiveTrip((prev) =>
          prev && prev.id === activeCloudTripId ? { ...prev, expenses } : prev,
        );
      },
      onDeposits: (poolDeposits) => {
        if (pendingSubcollectionsRef.current.tripId === activeCloudTripId) {
          pendingSubcollectionsRef.current.poolDeposits = poolDeposits;
        }
        setCloudActiveTrip((prev) =>
          prev && prev.id === activeCloudTripId ? { ...prev, poolDeposits } : prev,
        );
      },
      onSettlements: (settledTransfers) => {
        if (pendingSubcollectionsRef.current.tripId === activeCloudTripId) {
          pendingSubcollectionsRef.current.settledTransfers = settledTransfers;
        }
        setCloudActiveTrip((prev) =>
          prev && prev.id === activeCloudTripId
            ? { ...prev, settledTransfers }
            : prev,
        );
      },
      onMissingOrClosed: () => {
        clearActiveCloudSession();
        setActiveCloudTripId(null);
        setCloudActiveTrip(null);
        setCloudLoadingActive(false);
        setActiveTab('overview');
        showToast(
          'This Trip Lobby is paused, rotated, or was deleted by the owner.',
          'error',
        );
      },
      onError: (err) => {
        setCloudLoadingActive(false);
        setCloudSyncStatus({
          state: isOnlineRef.current ? 'error' : 'offline',
          message: err.message,
        });
        if (isOnlineRef.current) {
          showToast(err.message, 'error');
        }
      },
    });

    return () => {
      unsub();
    };
  }, [activeCloudTripId, googleSession.ready, googleSession.user?.uid, showToast]);

  // Clear pending header debounce on unmount or trip switch
  useEffect(() => {
    return () => {
      if (cloudHeaderDebounceRef.current !== null) {
        window.clearTimeout(cloudHeaderDebounceRef.current);
        cloudHeaderDebounceRef.current = null;
      }
    };
  }, [activeCloudTripId]);

  // Active trip: cloud trip takes precedence over local vault trip
  const trip = useMemo(() => {
    if (activeCloudTripId && cloudActiveTrip && cloudActiveTrip.id === activeCloudTripId) {
      return cloudActiveTrip;
    }
    if (!vault.activeTripId) return null;
    return vault.trips.find((t) => t.id === vault.activeTripId) ?? null;
  }, [activeCloudTripId, cloudActiveTrip, vault]);

  const isCloudTrip = Boolean(trip?.cloud);
  const tripRole = trip?.cloud?.role ?? 'owner';
  const isReadOnlyLobby = isCloudTrip && tripRole === 'viewer';
  const navItems = isReadOnlyLobby ? VIEWER_NAV_ITEMS : EDITOR_NAV_ITEMS;

  // Ensure a Viewer can never stay on an edit-only tab after role changes
  useEffect(() => {
    if (isReadOnlyLobby && !['overview', 'report', 'myview'].includes(activeTab)) {
      setActiveTab('overview');
    }
    if (!isReadOnlyLobby && activeTab === 'report') {
      setActiveTab('overview');
    }
    if (activeTab !== 'settings' && settingsSubPage !== 'none') {
      setSettingsSubPage('none');
    }
  }, [isReadOnlyLobby, activeTab, settingsSubPage]);

  const confirmedLobbyMember = useMemo(() => {
    if (!isReadOnlyLobby || !trip) return null;
    const savedId = confirmedLobbyMap[trip.id];
    if (!savedId) return null;
    return trip.members.find((m) => m.id === savedId) ?? null;
  }, [isReadOnlyLobby, trip, confirmedLobbyMap]);
  const confirmedLobbyMemberId = confirmedLobbyMember?.id ?? '';

  const lockLobbyMember = useCallback(
    (tripId: string, memberId: string, members: MemberSlot[]) => {
      if (!memberId || !members.some((m) => m.id === memberId)) return false;
      let locked = false;
      setConfirmedLobbyMap((prev) => {
        const existingId = prev[tripId];
        if (existingId && members.some((m) => m.id === existingId)) {
          return prev;
        }
        saveConfirmedLobbyMember(tripId, memberId);
        locked = true;
        return { ...prev, [tripId]: memberId };
      });
      return locked;
    },
    [],
  );

  // Prompt anyone entering a read-only Trip Lobby to pick who they are (+ optional UPI ID)
  useEffect(() => {
    if (!isReadOnlyLobby || !trip || trip.members.length === 0) return;
    const savedMemberId = confirmedLobbyMap[trip.id];
    const hasValidSaved =
      Boolean(savedMemberId) && trip.members.some((m) => m.id === savedMemberId);

    // Pre-select the locked member ONCE on trip entry so My View remains open for browsing everyone
    if (
      hasValidSaved &&
      !lobbyEntryPendingPrompt &&
      lobbyInitializedMemberTripRef.current !== trip.id
    ) {
      lobbyInitializedMemberTripRef.current = trip.id;
      setSelectedMemberId(savedMemberId);
    }

    const shouldOpen =
      lobbyEntryPendingPrompt ||
      (!hasValidSaved && lobbyPromptedTripRef.current !== trip.id);

    if (shouldOpen) {
      lobbyPromptedTripRef.current = trip.id;
      setLobbyEntryPendingPrompt(false);
      setLobbyIdentityOpen(true);
    }
  }, [isReadOnlyLobby, trip, confirmedLobbyMap, lobbyEntryPendingPrompt]);

  const analytics = useMemo(() => {
    if (!trip) return null;
    return computeTripAnalytics(trip);
  }, [trip]);

  const handleGoogleSignInAction = useCallback(async () => {
    await googleSignIn();
  }, []);

  const handleGoogleSignOutAction = useCallback(async () => {
    await googleSignOut();
    setCloudTrips([]);
    setPendingInvites([]);
    if (activeCloudTripId && tripRole !== 'viewer') {
      clearActiveCloudSession();
      setActiveCloudTripId(null);
      setCloudActiveTrip(null);
      setActiveTab('overview');
    }
  }, [activeCloudTripId, tripRole]);

  const handleEnterLobby = useCallback(
    async (rawCode: string): Promise<string | null> => {
      const code = normalizeLobbyCode(rawCode);
      if (code.length < 6) {
        return 'Enter a valid Lobby code (example: 7K2M-9P4X).';
      }
      try {
        const result = await lookupLobbyTripId(code);
        if (!result || !result.tripId) {
          return 'No active Trip Lobby matches that code. Double-check the code or ask the trip owner.';
        }
        if (!result.enabled) {
          return 'This Trip Lobby is currently paused by the owner.';
        }
        commitVault((prev) => ({ ...prev, activeTripId: null }));
        lobbyPromptedTripRef.current = null;
        setLobbyEntryPendingPrompt(true);
        setActiveCloudTripId(result.tripId);
        setActiveTab('overview');
        return null;
      } catch (err) {
        return formatGoogleAuthError(err);
      }
    },
    [commitVault],
  );

  // Auto-enter Trip Lobby if the URL contains ?lobby=CODE
  useEffect(() => {
    if (!hydrated || urlLobbyCheckedRef.current) return;
    urlLobbyCheckedRef.current = true;
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const lobbyParam = params.get('lobby');
    if (!lobbyParam) return;
    handleEnterLobby(lobbyParam).then((err) => {
      if (err) {
        showToast(err, 'error');
      }
    });
  }, [hydrated, handleEnterLobby, showToast]);

  // Listen for incoming shared UPI receipts (PWA Share Target or Android ACTION_SEND)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.__TRIPLEDGER_SHARE_LISTENER_READY__ = true;

    const acceptPayload = (payload: SharedReceiptPayload | null) => {
      if (!payload || handledShareIdsRef.current.has(payload.id)) return;
      handledShareIdsRef.current.add(payload.id);
      setPendingSharedReceipt(payload);
    };

    void consumePendingSharedReceipt().then(acceptPayload);

    const handleCustomShare = (evt: Event) => {
      const detail = (evt as CustomEvent<SharedReceiptPayload>).detail;
      if (detail) {
        delete window.__TRIPLEDGER_SHARED_RECEIPT__;
        acceptPayload(detail);
      }
    };

    window.addEventListener('tripledger:shared-receipt', handleCustomShare);
    return () => {
      window.__TRIPLEDGER_SHARE_LISTENER_READY__ = false;
      window.removeEventListener('tripledger:shared-receipt', handleCustomShare);
    };
  }, []);

  const editableTripsForReceipt = useMemo(() => {
    const cloudEditable = cloudTrips
      .filter((t) => t.cloud?.role !== 'viewer')
      .map((t) => ({ trip: t, isCloud: true }));
    const localEditable = vault.trips.map((t) => ({ trip: t, isCloud: false }));
    return [...cloudEditable, ...localEditable];
  }, [cloudTrips, vault.trips]);

  const startReceiptParseIntoTrip = useCallback(
    (payload: SharedReceiptPayload, targetTrip: TripState) => {
      setReceiptTripPickerOpen(false);
      setPendingSharedReceipt(null);
      setActiveTab('expenses');
      setSharedReceiptDraft({
        id: payload.id,
        status: 'parsing',
      });

      void parseSharedReceipt(payload, {
        currency: targetTrip.currency,
        categories: targetTrip.categories,
        onProgress: (progress) => {
          setSharedReceiptDraft((prev) =>
            prev && prev.id === payload.id && prev.status === 'parsing'
              ? { ...prev, progress }
              : prev,
          );
        },
      })
        .then((parsed) => {
          setSharedReceiptDraft((prev) =>
            prev && prev.id === payload.id
              ? { id: payload.id, status: 'ready', parsed }
              : prev,
          );
        })
        .catch((err) => {
          const message =
            err instanceof Error
              ? err.message
              : 'Could not read details from this receipt. Enter the amount manually.';
          setSharedReceiptDraft((prev) =>
            prev && prev.id === payload.id
              ? { id: payload.id, status: 'error', error: message }
              : prev,
          );
        });
    },
    [],
  );

  // Route a pending shared UPI receipt straight into the active/selected editable trip
  useEffect(() => {
    if (!pendingSharedReceipt || !hydrated) return;
    if (activeCloudTripId && (!googleSession.ready || cloudLoadingActive)) return;
    if (googleSession.isSignedIn && loadingCloud && !trip) return;

    if (trip && !isReadOnlyLobby) {
      startReceiptParseIntoTrip(pendingSharedReceipt, trip);
      return;
    }

    if (editableTripsForReceipt.length === 1) {
      const only = editableTripsForReceipt[0];
      if (only.isCloud) {
        commitVault((prev) => ({ ...prev, activeTripId: null }));
        setCloudActiveTrip(only.trip);
        setActiveCloudTripId(only.trip.id);
      } else {
        setActiveCloudTripId(null);
        setCloudActiveTrip(null);
        commitVault((prev) => ({ ...prev, activeTripId: only.trip.id }));
      }
      setSelectedMemberId(only.trip.members[0]?.id ?? '');
      startReceiptParseIntoTrip(pendingSharedReceipt, only.trip);
      return;
    }

    if (editableTripsForReceipt.length > 1) {
      setReceiptTripPickerOpen(true);
      return;
    }

    setPendingSharedReceipt(null);
    showToast(
      isReadOnlyLobby
        ? 'Cannot add expenses inside a read-only Lobby. Open one of your trips first.'
        : 'Create or open a trip first, then share the UPI receipt again.',
      'error',
    );
  }, [
    pendingSharedReceipt,
    hydrated,
    activeCloudTripId,
    googleSession.ready,
    googleSession.isSignedIn,
    cloudLoadingActive,
    loadingCloud,
    trip,
    isReadOnlyLobby,
    editableTripsForReceipt,
    commitVault,
    startReceiptParseIntoTrip,
    showToast,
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
  }, [trip, updateSidebarIndicator, isReadOnlyLobby]);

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
    viewerActionsOpen: false,
    lobbyIdentityOpen: false,
    hasActiveTrip: false,
    activeTab: 'overview' as ActiveWorkspaceTab,
    settingsSubPage: 'none' as SettingsSubPage,
  });
  backNavRef.current = {
    helpOpen,
    viewerActionsOpen,
    lobbyIdentityOpen,
    hasActiveTrip: Boolean(trip),
    activeTab,
    settingsSubPage,
  };

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let active = true;
    const listenerPromise = CapacitorApp.addListener('backButton', () => {
      const state = backNavRef.current;
      if (state.lobbyIdentityOpen) {
        setLobbyIdentityOpen(false);
        return;
      }
      if (state.viewerActionsOpen) {
        setViewerActionsOpen(false);
        return;
      }
      if (state.helpOpen) {
        setHelpOpen(false);
        return;
      }
      if (state.hasActiveTrip && state.activeTab === 'settings' && state.settingsSubPage !== 'none') {
        setSettingsSubPage('none');
        return;
      }
      if (state.hasActiveTrip && state.activeTab !== 'overview') {
        setActiveTab('overview');
        return;
      }
      if (state.hasActiveTrip) {
        clearActiveCloudSession();
        setActiveCloudTripId(null);
        setCloudActiveTrip(null);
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
  }, [commitVault]);

  // Mobile browser back button support (depth 0 = Overview, 1 = Tab, 2 = Settings sub-page):
  // Back inside Leads/Visitors returns to Settings; Back from any tab returns to Overview;
  // Back again from Overview exits normally.
  const historyDepthRef = useRef(0);
  const skipNextPopRef = useRef(false);
  const hasActiveTrip = Boolean(trip);

  useEffect(() => {
    if (typeof window === 'undefined' || Capacitor.isNativePlatform()) return;

    const handlePopState = () => {
      if (skipNextPopRef.current) {
        skipNextPopRef.current = false;
        return;
      }
      const state = backNavRef.current;
      const keepCurrentEntry = () => {
        if (historyDepthRef.current > 0) {
          try {
            window.history.pushState(
              {
                ...(window.history.state || {}),
                tlTab: state.activeTab,
                tlSub: state.settingsSubPage,
              },
              '',
              window.location.href,
            );
          } catch {
            // Ignore history API restrictions
          }
        }
      };
      if (state.lobbyIdentityOpen) {
        setLobbyIdentityOpen(false);
        keepCurrentEntry();
        return;
      }
      if (state.viewerActionsOpen) {
        setViewerActionsOpen(false);
        keepCurrentEntry();
        return;
      }
      if (state.helpOpen) {
        setHelpOpen(false);
        keepCurrentEntry();
        return;
      }
      if (state.hasActiveTrip && state.activeTab === 'settings' && state.settingsSubPage !== 'none') {
        historyDepthRef.current = Math.max(0, historyDepthRef.current - 1);
        setSettingsSubPage('none');
        return;
      }
      if (state.hasActiveTrip && state.activeTab !== 'overview') {
        historyDepthRef.current = 0;
        setActiveTab('overview');
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || Capacitor.isNativePlatform()) return;

    if (!hasActiveTrip) {
      historyDepthRef.current = 0;
      return;
    }

    const targetDepth =
      activeTab === 'overview'
        ? 0
        : activeTab === 'settings' && settingsSubPage !== 'none'
          ? 2
          : 1;
    const currentDepth = historyDepthRef.current;

    if (targetDepth > currentDepth) {
      try {
        for (let d = currentDepth + 1; d <= targetDepth; d += 1) {
          window.history.pushState(
            {
              ...(window.history.state || {}),
              tlTab: activeTab,
              tlSub: d === 2 ? settingsSubPage : 'none',
            },
            '',
            window.location.href,
          );
        }
        historyDepthRef.current = targetDepth;
      } catch {
        // Ignore history API restrictions in embedded sandboxes
      }
    } else if (targetDepth < currentDepth) {
      const delta = targetDepth - currentDepth;
      historyDepthRef.current = targetDepth;
      skipNextPopRef.current = true;
      try {
        window.history.go(delta);
      } catch {
        skipNextPopRef.current = false;
      }
    } else if (targetDepth > 0) {
      try {
        window.history.replaceState(
          {
            ...(window.history.state || {}),
            tlTab: activeTab,
            tlSub: settingsSubPage,
          },
          '',
          window.location.href,
        );
      } catch {
        // Ignore history API restrictions
      }
    }
  }, [hasActiveTrip, activeTab, settingsSubPage]);

  const effectiveSelectedMemberId = useMemo(() => {
    if (!trip || trip.members.length === 0) return '';
    if (trip.members.some((m) => m.id === selectedMemberId)) {
      return selectedMemberId;
    }
    return trip.members[0].id;
  }, [trip, selectedMemberId]);

  const scheduleCloudHeaderUpdate = useCallback(
    (
      tripId: string,
      role: 'owner' | 'editor',
      patch: {
        tripName?: string;
        currency?: string;
        categories?: string[];
        members?: MemberSlot[];
        showUpiInLobby?: boolean;
      },
    ) => {
      if (cloudHeaderDebounceRef.current !== null) {
        window.clearTimeout(cloudHeaderDebounceRef.current);
      }
      setCloudSyncStatus((prev) => ({ ...prev, state: 'syncing' }));
      cloudHeaderDebounceRef.current = window.setTimeout(async () => {
        cloudHeaderDebounceRef.current = null;
        try {
          await updateCloudTripHeader(tripId, role, patch);
          setCloudSyncStatus({
            state: 'synced',
            lastSyncedAt: new Date().toISOString(),
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Cloud save failed';
          setCloudSyncStatus({ state: 'error', message: msg });
          showToast(msg, 'error');
        }
      }, 650);
    },
    [showToast],
  );

  const updateTrip = (updater: (prev: TripState) => TripState) => {
    if (activeCloudTripId && cloudActiveTrip) {
      if (cloudActiveTrip.cloud?.role === 'viewer') return;
      const role = cloudActiveTrip.cloud?.role === 'owner' ? 'owner' : 'editor';
      const next = {
        ...updater(cloudActiveTrip),
        updatedAt: new Date().toISOString(),
      };
      setCloudActiveTrip(next);
      scheduleCloudHeaderUpdate(activeCloudTripId, role, {
        tripName: next.tripName,
        currency: next.currency,
        categories: next.categories,
        ...(role === 'owner'
          ? {
              members: next.members,
              showUpiInLobby: next.cloud?.showUpiInLobby,
            }
          : {}),
      });
      return;
    }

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

  const handlePublishLocalTripToCloud = useCallback(
    async (localTripId: string) => {
      const target =
        vault.trips.find((t) => t.id === localTripId) ??
        (trip && !trip.cloud && trip.id === localTripId ? trip : null);
      if (!target) {
        throw new Error('Could not find that local trip to publish.');
      }
      const user = googleSession.user;
      if (!user) {
        throw new Error('Please sign in with Google first.');
      }
      const created = await publishTripToCloud(target, {
        uid: user.uid,
        displayName: user.displayName || user.email || 'Trip Organizer',
      });
      commitVault((prev) => ({
        trips: prev.trips.filter((t) => t.id !== localTripId),
        activeTripId: prev.activeTripId === localTripId ? null : prev.activeTripId,
      }));
      setCloudTrips((prev) => [created, ...prev.filter((c) => c.id !== created.id)]);
      setActiveCloudTripId(created.id);
      setCloudActiveTrip(created);
      setSelectedMemberId(created.members[0]?.id ?? '');
      setActiveTab('overview');
      showToast('Trip synced to cloud with a live Lobby code.');
    },
    [vault.trips, trip, googleSession.user, commitVault, showToast],
  );

  const handleCreateTrip = async (
    nextTrip: TripState,
    options?: { syncToCloud?: boolean },
  ) => {
    const stamped: TripState = {
      ...nextTrip,
      updatedAt: new Date().toISOString(),
    };

    if (options?.syncToCloud) {
      const user = googleSession.user;
      if (!user) {
        throw new Error('Sign in with Google to enable cloud sync.');
      }
      const created = await publishTripToCloud(stamped, {
        uid: user.uid,
        displayName: user.displayName || user.email || 'Trip Organizer',
      });
      commitVault((prev) => ({ ...prev, activeTripId: null }));
      setCloudTrips((prev) => [created, ...prev.filter((c) => c.id !== created.id)]);
      setActiveCloudTripId(created.id);
      setCloudActiveTrip(created);
      setSelectedMemberId(created.members[0]?.id ?? '');
      setActiveTab('overview');
      showToast('Cloud trip created & Live Lobby is ON.');
      return;
    }

    setActiveCloudTripId(null);
    setCloudActiveTrip(null);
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

  const handleReplaceTrip = (nextTrip: TripState) => {
    if (activeCloudTripId && cloudActiveTrip) {
      // Importing a workbook while inside a cloud trip opens it as a new local trip safely
      setActiveCloudTripId(null);
      setCloudActiveTrip(null);
    }
    handleCreateTrip(nextTrip, { syncToCloud: false });
  };

  const handleOpenTrip = (tripId: string, isCloud?: boolean) => {
    if (isCloud) {
      commitVault((prev) => ({ ...prev, activeTripId: null }));
      setCloudActiveTrip((prev) => (prev && prev.id === tripId ? prev : null));
      setActiveCloudTripId(tripId);
      setActiveTab('overview');
      const existing = cloudTrips.find((t) => t.id === tripId);
      if (existing) {
        setSelectedMemberId(existing.members[0]?.id ?? '');
      }
      return;
    }
    const target = vault.trips.find((t) => t.id === tripId);
    if (!target) return;
    setActiveCloudTripId(null);
    setCloudActiveTrip(null);
    commitVault((prev) => ({
      ...prev,
      activeTripId: tripId,
    }));
    setSelectedMemberId(target.members[0]?.id ?? '');
    setActiveTab('overview');
  };

  const handleDeleteSavedTrip = async (tripId: string, isCloud?: boolean) => {
    if (isCloud) {
      if (activeCloudTripId === tripId && cloudHeaderDebounceRef.current !== null) {
        window.clearTimeout(cloudHeaderDebounceRef.current);
        cloudHeaderDebounceRef.current = null;
      }
      const target = cloudTrips.find((t) => t.id === tripId);
      await deleteCloudTripPermanently(tripId, target?.cloud?.lobbyCode);
      setCloudTrips((prev) => prev.filter((t) => t.id !== tripId));
      if (activeCloudTripId === tripId) {
        clearActiveCloudSession();
        setActiveCloudTripId(null);
        setCloudActiveTrip(null);
        setSelectedMemberId('');
        setActiveTab('overview');
      }
      showToast('Cloud trip permanently deleted from database.');
      return;
    }
    commitVault((prev) => ({
      trips: prev.trips.filter((t) => t.id !== tripId),
      activeTripId: prev.activeTripId === tripId ? null : prev.activeTripId,
    }));
  };

  const handleAcceptInvite = async (invite: UserInviteSummary) => {
    const user = googleSession.user;
    if (!user?.email) return;
    await acceptCoEditorInvite(invite, {
      uid: user.uid,
      email: user.email,
      displayName: user.displayName || user.email,
    });
    setPendingInvites((prev) => prev.filter((i) => i.tripId !== invite.tripId));
    await refreshCloudLists();
    commitVault((prev) => ({ ...prev, activeTripId: null }));
    setActiveCloudTripId(invite.tripId);
    setActiveTab('overview');
    showToast(`Joined "${invite.tripName}" as Co-Editor.`);
  };

  const handleDeclineInvite = async (invite: UserInviteSummary) => {
    const user = googleSession.user;
    if (!user?.email) return;
    await declineCoEditorInvite(invite.tripId, user.email);
    setPendingInvites((prev) => prev.filter((i) => i.tripId !== invite.tripId));
  };

  const handleBackToWelcome = () => {
    if (typeof window !== 'undefined' && window.location.search.includes('lobby=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    clearActiveCloudSession();
    lobbyPromptedTripRef.current = null;
    lobbyInitializedMemberTripRef.current = null;
    setLobbyEntryPendingPrompt(false);
    setLobbyIdentityOpen(false);
    setActiveCloudTripId(null);
    setCloudActiveTrip(null);
    commitVault((prev) => ({
      ...prev,
      activeTripId: null,
    }));
    setActiveTab('overview');
    if (googleSession.isSignedIn) {
      refreshCloudLists();
    }
  };

  const handleDeleteActiveTrip = async () => {
    if (!trip) return;
    if (trip.cloud) {
      if (cloudHeaderDebounceRef.current !== null) {
        window.clearTimeout(cloudHeaderDebounceRef.current);
        cloudHeaderDebounceRef.current = null;
      }
      await deleteCloudTripPermanently(trip.id, trip.cloud.lobbyCode);
      setCloudTrips((prev) => prev.filter((t) => t.id !== trip.id));
      clearActiveCloudSession();
      setActiveCloudTripId(null);
      setCloudActiveTrip(null);
      setSelectedMemberId('');
      setActiveTab('overview');
      showToast('Trip & Lobby permanently deleted from database.');
      return;
    }
    const idToDelete = trip.id;
    commitVault((prev) => ({
      trips: prev.trips.filter((t) => t.id !== idToDelete),
      activeTripId: null,
    }));
    setSelectedMemberId('');
    setActiveTab('overview');
  };

  const handleToggleShowUpiInLobby = async (show: boolean) => {
    if (!trip?.cloud || trip.cloud.role !== 'owner') return;
    setCloudActiveTrip((prev) =>
      prev && prev.cloud
        ? { ...prev, cloud: { ...prev.cloud, showUpiInLobby: show } }
        : prev,
    );
    await updateCloudTripHeader(trip.id, 'owner', { showUpiInLobby: show });
  };

  // Expense, Deposit & Settlement CRUD (routes directly to Firestore when in a cloud trip)
  const handleSaveExpense = async (expense: TripExpense): Promise<void> => {
    if (activeCloudTripId) {
      if (!cloudActiveTrip || cloudActiveTrip.id !== activeCloudTripId) {
        throw new Error('Trip is still syncing. Please wait a second and try again.');
      }
      if (cloudActiveTrip.cloud?.role === 'viewer') return;
      const role = cloudActiveTrip.cloud?.role === 'owner' ? 'owner' : 'editor';
      const cleanCat = expense.category.trim();
      const hasCat = cloudActiveTrip.categories.some(
        (c) => c.toLowerCase() === cleanCat.toLowerCase(),
      );
      const nextCategories =
        cleanCat && !hasCat && cloudActiveTrip.categories.length < MAX_CATEGORIES
          ? [...cloudActiveTrip.categories, cleanCat]
          : cloudActiveTrip.categories;

      setCloudSyncStatus((prev) => ({ ...prev, state: 'syncing' }));
      try {
        await saveCloudExpense(activeCloudTripId, expense);
        let categoriesSaved = nextCategories;
        if (nextCategories !== cloudActiveTrip.categories) {
          if (cloudHeaderDebounceRef.current !== null) {
            window.clearTimeout(cloudHeaderDebounceRef.current);
            cloudHeaderDebounceRef.current = null;
          }
          try {
            await updateCloudTripHeader(activeCloudTripId, role, {
              categories: nextCategories,
            });
          } catch {
            // Expense is already persisted in Firestore; keep the expense visible and avoid misleading failure
            categoriesSaved = cloudActiveTrip.categories;
          }
        }
        setCloudActiveTrip((prev) => {
          if (!prev || prev.id !== activeCloudTripId) return prev;
          const exists = prev.expenses.some((e) => e.id === expense.id);
          return {
            ...prev,
            categories: categoriesSaved,
            expenses: exists
              ? prev.expenses.map((e) => (e.id === expense.id ? expense : e))
              : [expense, ...prev.expenses],
          };
        });
        setCloudSyncStatus({
          state: 'synced',
          lastSyncedAt: new Date().toISOString(),
        });
        showToast('Expense saved');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to save expense.';
        setCloudSyncStatus({ state: 'error', message: msg });
        showToast(msg, 'error');
        throw err instanceof Error ? err : new Error(msg);
      }
      return;
    }

    updateTrip((prev) => {
      const exists = prev.expenses.some((e) => e.id === expense.id);
      const cleanCat = expense.category.trim();
      const hasCat = prev.categories.some(
        (c) => c.toLowerCase() === cleanCat.toLowerCase(),
      );
      const nextCategories =
        cleanCat && !hasCat && prev.categories.length < MAX_CATEGORIES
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
    showToast('Expense saved');
  };

  const handleAddLeadWithExpenses = async (
    newMember: MemberSlot,
    updatedExpenses: TripExpense[],
  ): Promise<void> => {
    const expenseById = new Map(updatedExpenses.map((e) => [e.id, e]));
    if (activeCloudTripId && cloudActiveTrip) {
      if (cloudActiveTrip.cloud?.role !== 'owner') return;
      const nextMembers = [...cloudActiveTrip.members, newMember];
      setCloudSyncStatus((prev) => ({ ...prev, state: 'syncing' }));
      // Save updated expenses first so existing splits stay locked before the new member syncs
      try {
        await Promise.all(
          updatedExpenses.map((exp) => saveCloudExpense(activeCloudTripId, exp)),
        );
        setCloudActiveTrip((prev) =>
          prev && prev.id === activeCloudTripId
            ? {
                ...prev,
                members: nextMembers,
                expenses: prev.expenses.map((e) => expenseById.get(e.id) ?? e),
                updatedAt: new Date().toISOString(),
              }
            : prev,
        );
        scheduleCloudHeaderUpdate(activeCloudTripId, 'owner', {
          members: nextMembers,
        });
        showToast(`Added ${newMember.name} without changing previous splits`);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Failed to update previous expenses.';
        setCloudSyncStatus({ state: 'error', message: msg });
        showToast(msg, 'error');
        throw err instanceof Error ? err : new Error(msg);
      }
      return;
    }

    updateTrip((prev) => ({
      ...prev,
      members: [...prev.members, newMember],
      expenses: prev.expenses.map((e) => expenseById.get(e.id) ?? e),
    }));
    showToast(`Added ${newMember.name} without changing previous splits`);
  };

  const handleAddCategory = (categoryName: string) => {
    const clean = categoryName.trim();
    if (!clean) return;
    updateTrip((prev) => {
      if (prev.categories.length >= MAX_CATEGORIES) return prev;
      if (prev.categories.some((c) => c.toLowerCase() === clean.toLowerCase())) {
        return prev;
      }
      return {
        ...prev,
        categories: [...prev.categories, clean],
      };
    });
  };

  const handleDeleteExpense = async (id: string): Promise<void> => {
    if (activeCloudTripId) {
      if (!cloudActiveTrip || cloudActiveTrip.id !== activeCloudTripId) {
        throw new Error('Trip is still syncing. Please wait a second and try again.');
      }
      if (cloudActiveTrip.cloud?.role === 'viewer') return;
      setCloudSyncStatus((prev) => ({ ...prev, state: 'syncing' }));
      try {
        await deleteCloudExpense(activeCloudTripId, id);
        setCloudActiveTrip((prev) =>
          prev && prev.id === activeCloudTripId
            ? { ...prev, expenses: prev.expenses.filter((e) => e.id !== id) }
            : prev,
        );
        setCloudSyncStatus({
          state: 'synced',
          lastSyncedAt: new Date().toISOString(),
        });
        showToast('Expense deleted');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to delete expense.';
        setCloudSyncStatus({ state: 'error', message: msg });
        showToast(msg, 'error');
        throw err instanceof Error ? err : new Error(msg);
      }
      return;
    }
    updateTrip((prev) => ({
      ...prev,
      expenses: prev.expenses.filter((e) => e.id !== id),
    }));
    showToast('Expense deleted');
  };

  const handleSaveDeposit = async (deposit: PoolDeposit): Promise<void> => {
    if (activeCloudTripId) {
      if (!cloudActiveTrip || cloudActiveTrip.id !== activeCloudTripId) {
        throw new Error('Trip is still syncing. Please wait a second and try again.');
      }
      if (cloudActiveTrip.cloud?.role === 'viewer') return;
      setCloudSyncStatus((prev) => ({ ...prev, state: 'syncing' }));
      try {
        await saveCloudDeposit(activeCloudTripId, deposit);
        setCloudActiveTrip((prev) => {
          if (!prev || prev.id !== activeCloudTripId) return prev;
          const exists = prev.poolDeposits.some((d) => d.id === deposit.id);
          return {
            ...prev,
            poolDeposits: exists
              ? prev.poolDeposits.map((d) => (d.id === deposit.id ? deposit : d))
              : [deposit, ...prev.poolDeposits],
          };
        });
        setCloudSyncStatus({
          state: 'synced',
          lastSyncedAt: new Date().toISOString(),
        });
        showToast('Pool deposit saved');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to save deposit.';
        setCloudSyncStatus({ state: 'error', message: msg });
        showToast(msg, 'error');
        throw err instanceof Error ? err : new Error(msg);
      }
      return;
    }
    updateTrip((prev) => {
      const exists = prev.poolDeposits.some((d) => d.id === deposit.id);
      return {
        ...prev,
        poolDeposits: exists
          ? prev.poolDeposits.map((d) => (d.id === deposit.id ? deposit : d))
          : [deposit, ...prev.poolDeposits],
      };
    });
    showToast('Pool deposit saved');
  };

  const handleDeleteDeposit = async (id: string): Promise<void> => {
    if (activeCloudTripId) {
      if (!cloudActiveTrip || cloudActiveTrip.id !== activeCloudTripId) {
        throw new Error('Trip is still syncing. Please wait a second and try again.');
      }
      if (cloudActiveTrip.cloud?.role === 'viewer') return;
      setCloudSyncStatus((prev) => ({ ...prev, state: 'syncing' }));
      try {
        await deleteCloudDeposit(activeCloudTripId, id);
        setCloudActiveTrip((prev) =>
          prev && prev.id === activeCloudTripId
            ? { ...prev, poolDeposits: prev.poolDeposits.filter((d) => d.id !== id) }
            : prev,
        );
        setCloudSyncStatus({
          state: 'synced',
          lastSyncedAt: new Date().toISOString(),
        });
        showToast('Pool deposit deleted');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to delete deposit.';
        setCloudSyncStatus({ state: 'error', message: msg });
        showToast(msg, 'error');
        throw err instanceof Error ? err : new Error(msg);
      }
      return;
    }
    updateTrip((prev) => ({
      ...prev,
      poolDeposits: prev.poolDeposits.filter((d) => d.id !== id),
    }));
    showToast('Pool deposit deleted');
  };

  const handleAddSettledTransfer = async (record: SettledTransfer): Promise<void> => {
    if (activeCloudTripId) {
      if (!cloudActiveTrip || cloudActiveTrip.id !== activeCloudTripId) {
        throw new Error('Trip is still syncing. Please wait a second and try again.');
      }
      if (cloudActiveTrip.cloud?.role === 'viewer') return;
      setCloudSyncStatus((prev) => ({ ...prev, state: 'syncing' }));
      try {
        await saveCloudSettlement(activeCloudTripId, record);
        setCloudActiveTrip((prev) =>
          prev && prev.id === activeCloudTripId
            ? { ...prev, settledTransfers: [...prev.settledTransfers, record] }
            : prev,
        );
        setCloudSyncStatus({
          state: 'synced',
          lastSyncedAt: new Date().toISOString(),
        });
        showToast('Settlement recorded');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to mark transfer paid.';
        setCloudSyncStatus({ state: 'error', message: msg });
        showToast(msg, 'error');
        throw err instanceof Error ? err : new Error(msg);
      }
      return;
    }
    updateTrip((prev) => ({
      ...prev,
      settledTransfers: [...prev.settledTransfers, record],
    }));
    showToast('Settlement recorded');
  };

  const handleRemoveSettledTransfer = async (id: string): Promise<void> => {
    if (activeCloudTripId) {
      if (!cloudActiveTrip || cloudActiveTrip.id !== activeCloudTripId) {
        throw new Error('Trip is still syncing. Please wait a second and try again.');
      }
      if (cloudActiveTrip.cloud?.role === 'viewer') return;
      setCloudSyncStatus((prev) => ({ ...prev, state: 'syncing' }));
      try {
        await deleteCloudSettlement(activeCloudTripId, id);
        setCloudActiveTrip((prev) =>
          prev && prev.id === activeCloudTripId
            ? {
                ...prev,
                settledTransfers: prev.settledTransfers.filter((s) => s.id !== id),
              }
            : prev,
        );
        setCloudSyncStatus({
          state: 'synced',
          lastSyncedAt: new Date().toISOString(),
        });
        showToast('Settlement undone');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to undo settlement.';
        setCloudSyncStatus({ state: 'error', message: msg });
        showToast(msg, 'error');
        throw err instanceof Error ? err : new Error(msg);
      }
      return;
    }
    updateTrip((prev) => ({
      ...prev,
      settledTransfers: prev.settledTransfers.filter((s) => s.id !== id),
    }));
    showToast('Settlement undone');
  };

  const handleQuickExport = async () => {
    if (!trip) return;
    try {
      const { exportTripExcel } = await import('./utils/excelWorkbook');
      const res = await exportTripExcel(trip, 'download');
      showToast(res === 'shared' ? 'Workbook shared' : 'Excel (.xlsx) downloaded');
    } catch {
      showToast('Could not export Excel', 'error');
    }
  };

  if (!hydrated) {
    return (
      <div className="min-h-dvh bg-[#F5F7F8] dark:bg-[#0B0F17] flex items-center justify-center">
        <div className="text-sm font-medium text-slate-500 dark:text-slate-400">
          Loading TripLedger...
        </div>
      </div>
    );
  }

  if (activeCloudTripId && (!googleSession.ready || cloudLoadingActive) && !cloudActiveTrip) {
    return (
      <div className="min-h-dvh bg-[#F5F7F8] dark:bg-[#0B0F17] flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-6 h-6 animate-spin text-teal-700 dark:text-teal-400" />
        <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
          Restoring your live trip...
        </p>
      </div>
    );
  }

  if (!trip || !analytics) {
    return (
      <>
        <OnboardingSetup
          savedTrips={vault.trips}
          cloudTrips={cloudTrips}
          pendingInvites={pendingInvites}
          loadingCloud={loadingCloud}
          theme={theme}
          googleSession={googleSession}
          onGoogleSignIn={handleGoogleSignInAction}
          onGoogleSignOut={handleGoogleSignOutAction}
          onPublishSavedTripToCloud={handlePublishLocalTripToCloud}
          onAcceptInvite={handleAcceptInvite}
          onDeclineInvite={handleDeclineInvite}
          onEnterLobby={handleEnterLobby}
          onRefreshCloud={refreshCloudLists}
          onToggleTheme={handleToggleTheme}
          onOpenTrip={handleOpenTrip}
          onDeleteSavedTrip={handleDeleteSavedTrip}
          onCreateTrip={handleCreateTrip}
          onImportTrip={(imported) => handleCreateTrip(imported, { syncToCloud: false })}
          onOpenHelp={() => setHelpOpen(true)}
        />
        <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
        <BottomSheet
          open={receiptTripPickerOpen && Boolean(pendingSharedReceipt)}
          onClose={() => {
            setReceiptTripPickerOpen(false);
            setPendingSharedReceipt(null);
          }}
          title="Add Shared Receipt To..."
          subtitle="Select which trip should receive this UPI payment"
        >
          <div className="space-y-2">
            {editableTripsForReceipt.map(({ trip: t, isCloud }) => (
              <button
                key={`${isCloud ? 'c' : 'l'}-${t.id}`}
                type="button"
                onClick={() => {
                  if (!pendingSharedReceipt) return;
                  if (isCloud) {
                    commitVault((prev) => ({ ...prev, activeTripId: null }));
                    setCloudActiveTrip(t);
                    setActiveCloudTripId(t.id);
                  } else {
                    setActiveCloudTripId(null);
                    setCloudActiveTrip(null);
                    commitVault((prev) => ({ ...prev, activeTripId: t.id }));
                  }
                  setSelectedMemberId(t.members[0]?.id ?? '');
                  startReceiptParseIntoTrip(pendingSharedReceipt, t);
                }}
                className="w-full p-3.5 rounded-xl border border-slate-200 dark:border-white/[0.10] bg-white dark:bg-[#131A26] hover:border-teal-600 dark:hover:border-teal-400 text-left flex items-center justify-between gap-3 transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-950 dark:text-white truncate">
                    {t.tripName}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isCloud ? 'Cloud Trip' : 'Offline Trip'} · {t.currency}
                  </p>
                </div>
                <Receipt className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              </button>
            ))}
          </div>
        </BottomSheet>
        {toastNotice && (
          <div
            className={`fixed top-16 right-4 z-50 px-4 py-2.5 rounded-xl text-white text-xs font-semibold shadow-lg animate-pop-in flex items-center gap-2 ${
              toastNotice.tone === 'error'
                ? 'bg-rose-700'
                : 'bg-slate-900 dark:bg-[#192231] border border-slate-700/60 dark:border-teal-400/30'
            }`}
          >
            {toastNotice.tone === 'error' && <AlertCircle className="w-3.5 h-3.5 shrink-0" />}
            <span>{toastNotice.text}</span>
          </div>
        )}
      </>
    );
  }

  const activeNavIndex = Math.max(
    0,
    navItems.findIndex((n) => n.id === activeTab),
  );
  const activeNav = navItems[activeNavIndex] ?? navItems[0];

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
            {isReadOnlyLobby && (
              <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-400/25 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
                <Eye className="w-3 h-3 shrink-0" />
                <span>Read-Only Lobby</span>
              </div>
            )}
          </div>
        </div>

        <nav
          ref={sidebarNavRef}
          className="relative flex-1 px-3 py-4 space-y-1"
          aria-label="Main navigation"
        >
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

          {navItems.map((item) => {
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
          {isReadOnlyLobby && (
            <button
              type="button"
              onClick={() => setViewerActionsOpen(true)}
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <User className="w-4 h-4" />
              <span>Lobby Options &amp; UPI</span>
            </button>
          )}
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
        {/* Compact Sticky Top App Bar */}
        <header className="sticky top-0 z-30 pt-safe bg-white/95 dark:bg-[#111824]/92 backdrop-blur-md border-b border-slate-200/80 dark:border-white/[0.08]">
          <div className="h-[52px] lg:h-16 px-3 sm:px-4 lg:px-8 flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1 flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (activeTab === 'settings' && settingsSubPage !== 'none') {
                    setSettingsSubPage('none');
                  } else if (activeTab !== 'overview') {
                    setActiveTab('overview');
                  } else {
                    handleBackToWelcome();
                  }
                }}
                aria-label={
                  activeTab === 'settings' && settingsSubPage !== 'none'
                    ? 'Back to settings'
                    : activeTab !== 'overview'
                      ? 'Back to overview'
                      : 'Back to all trips'
                }
                title={
                  activeTab === 'settings' && settingsSubPage !== 'none'
                    ? 'Settings'
                    : activeTab !== 'overview'
                      ? 'Overview'
                      : 'All Trips'
                }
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

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {isReadOnlyLobby ? (
                <button
                  type="button"
                  onClick={() => setViewerActionsOpen(true)}
                  className="min-h-[34px] sm:min-h-[38px] px-2 sm:px-3 py-1 rounded-xl border border-amber-300/80 dark:border-amber-400/35 bg-amber-50 dark:bg-amber-500/15 text-amber-900 dark:text-amber-200 text-[11px] font-semibold inline-flex items-center gap-1 sm:gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Eye className="w-3.5 h-3.5 shrink-0" />
                  <span className="sm:hidden">Lobby</span>
                  <span className="hidden sm:inline">Lobby Options</span>
                </button>
              ) : (
                isCloudTrip && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('settings')}
                    title="Manage live Trip Lobby & Co-Editors"
                    className="min-h-[38px] px-2.5 py-1.5 rounded-xl border border-emerald-200 dark:border-emerald-400/25 bg-emerald-50 dark:bg-emerald-500/12 text-emerald-800 dark:text-emerald-300 text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    {cloudSyncStatus.state === 'syncing' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    ) : (
                      <Cloud className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span className="hidden md:inline font-mono">
                      {trip.cloud?.lobbyCode || 'Live'}
                    </span>
                  </button>
                )
              )}

              {isReadOnlyLobby ? (
                confirmedLobbyMember ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedMemberId(confirmedLobbyMember.id);
                      setActiveTab('myview');
                    }}
                    title={`Locked Lobby Identity: ${confirmedLobbyMember.name}`}
                    className="min-h-[38px] max-w-[130px] sm:max-w-[175px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-white/[0.10] bg-slate-50 dark:bg-[#192231] hover:bg-slate-100 dark:hover:bg-[#222D40] text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Lock className="w-3 h-3 text-teal-700 dark:text-teal-400 shrink-0" />
                    <span className="truncate">{confirmedLobbyMember.name}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setLobbyIdentityOpen(true)}
                    className="min-h-[38px] px-2.5 py-1.5 rounded-xl border border-teal-200 dark:border-teal-400/30 bg-teal-50 dark:bg-teal-500/15 hover:bg-teal-100 dark:hover:bg-teal-500/25 text-xs font-semibold text-teal-800 dark:text-teal-300 inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                  >
                    <User className="w-3.5 h-3.5 shrink-0" />
                    <span>Pick Name</span>
                  </button>
                )
              ) : (
                <>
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
                    className="min-h-[40px] max-w-[115px] sm:max-w-[165px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-white/[0.10] bg-slate-50 dark:bg-[#192231] text-xs font-semibold text-slate-800 dark:text-slate-100 truncate focus:outline-none focus:ring-2 focus:ring-teal-700/20 dark:focus:ring-teal-400/25"
                  >
                    <option value="__creator__">Creator View</option>
                    {trip.members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </>
              )}

              <button
                type="button"
                onClick={() => setHelpOpen(true)}
                aria-label="Open help guide"
                className="hidden sm:flex min-h-[40px] min-w-[40px] rounded-xl bg-slate-100 dark:bg-[#192231] hover:bg-slate-200/70 dark:hover:bg-[#222D40] text-slate-700 dark:text-slate-200 items-center justify-center transition-colors"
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

        {/* Feedback Toast */}
        {toastNotice && (
          <div
            className={`fixed top-16 right-4 z-50 px-4 py-2.5 rounded-xl text-white text-xs font-semibold shadow-lg animate-pop-in flex items-center gap-2 ${
              toastNotice.tone === 'error'
                ? 'bg-rose-700'
                : 'bg-slate-900 dark:bg-[#192231] border border-slate-700/60 dark:border-teal-400/30'
            }`}
          >
            {toastNotice.tone === 'error' && <AlertCircle className="w-3.5 h-3.5 shrink-0" />}
            <span>{toastNotice.text}</span>
          </div>
        )}

        {/* Scrollable Workspace Content */}
        <main className="flex-1 w-full max-w-7xl mx-auto px-3.5 sm:px-5 lg:px-8 py-5 sm:py-6 pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] lg:pb-12">
          <div key={activeTab} className="animate-panel-enter">
            {activeTab === 'overview' && (
              <CreatorOverviewTab
                trip={trip}
                analytics={analytics}
                readOnly={isReadOnlyLobby}
                currentMemberId={
                  isReadOnlyLobby
                    ? confirmedLobbyMemberId
                    : findMatchingMemberId(
                        trip.members,
                        googleSession.user?.displayName || trip.cloud?.ownerName,
                      )
                }
                onAddSettledTransfer={handleAddSettledTransfer}
                onRemoveSettledTransfer={handleRemoveSettledTransfer}
                onSelectMemberView={(memberId) => {
                  setSelectedMemberId(memberId);
                  setActiveTab('myview');
                }}
                onQuickAddExpense={() => {
                  if (isReadOnlyLobby) return;
                  setActiveTab('expenses');
                  setOpenAddExpenseRequest(true);
                }}
              />
            )}

            {activeTab === 'report' && isReadOnlyLobby && (
              <CombinedReportView trip={trip} analytics={analytics} />
            )}

            {activeTab === 'myview' && (
              <MyViewTab
                trip={trip}
                analytics={analytics}
                readOnly={isReadOnlyLobby}
                selectedMemberId={effectiveSelectedMemberId}
                currentMemberId={
                  isReadOnlyLobby ? confirmedLobbyMemberId : undefined
                }
                onSelectMemberId={setSelectedMemberId}
                onAddSettledTransfer={handleAddSettledTransfer}
              />
            )}

            {!isReadOnlyLobby && activeTab === 'expenses' && (
              <ExpensesTab
                trip={trip}
                analytics={analytics}
                onSaveExpense={handleSaveExpense}
                onDeleteExpense={handleDeleteExpense}
                onAddCategory={handleAddCategory}
                openAddRequest={openAddExpenseRequest}
                onConsumeAddRequest={() => setOpenAddExpenseRequest(false)}
                sharedReceiptDraft={sharedReceiptDraft}
                onDismissSharedReceipt={() => setSharedReceiptDraft(null)}
              />
            )}

            {!isReadOnlyLobby && activeTab === 'pool' && (
              <PoolDepositsTab
                trip={trip}
                analytics={analytics}
                onSaveDeposit={handleSaveDeposit}
                onDeleteDeposit={handleDeleteDeposit}
              />
            )}

            {!isReadOnlyLobby && activeTab === 'settings' && (
              <SettingsSyncTab
                trip={trip}
                analytics={analytics}
                theme={theme}
                googleSession={googleSession}
                syncStatus={cloudSyncStatus}
                activeSubPage={settingsSubPage}
                onSubPageChange={setSettingsSubPage}
                onGoogleSignIn={handleGoogleSignInAction}
                onGoogleSignOut={handleGoogleSignOutAction}
                onPublishToCloud={() => handlePublishLocalTripToCloud(trip.id)}
                onToggleShowUpiInLobby={handleToggleShowUpiInLobby}
                onToggleTheme={handleToggleTheme}
                onUpdateTrip={updateTrip}
                onAddLeadWithExpenses={handleAddLeadWithExpenses}
                onReplaceTrip={handleReplaceTrip}
                onBackToAllTrips={handleBackToWelcome}
                onDeleteTrip={handleDeleteActiveTrip}
                onOpenHelp={() => setHelpOpen(true)}
              />
            )}
          </div>
        </main>
      </div>

      {/* Global Floating Add Expense Button (hidden for Viewers & Pool tab) */}
      {!isReadOnlyLobby && activeTab !== 'pool' && (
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
      <BottomSheet
        open={receiptTripPickerOpen && Boolean(pendingSharedReceipt)}
        onClose={() => {
          setReceiptTripPickerOpen(false);
          setPendingSharedReceipt(null);
        }}
        title="Add Shared Receipt To..."
        subtitle="Select which trip should receive this UPI payment"
      >
        <div className="space-y-2">
          {editableTripsForReceipt.map(({ trip: t, isCloud }) => (
            <button
              key={`${isCloud ? 'c' : 'l'}-${t.id}`}
              type="button"
              onClick={() => {
                if (!pendingSharedReceipt) return;
                if (isCloud) {
                  commitVault((prev) => ({ ...prev, activeTripId: null }));
                  setCloudActiveTrip(t);
                  setActiveCloudTripId(t.id);
                } else {
                  setActiveCloudTripId(null);
                  setCloudActiveTrip(null);
                  commitVault((prev) => ({ ...prev, activeTripId: t.id }));
                }
                setSelectedMemberId(t.members[0]?.id ?? '');
                startReceiptParseIntoTrip(pendingSharedReceipt, t);
              }}
              className="w-full p-3.5 rounded-xl border border-slate-200 dark:border-white/[0.10] bg-white dark:bg-[#131A26] hover:border-teal-600 dark:hover:border-teal-400 text-left flex items-center justify-between gap-3 transition-colors"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-950 dark:text-white truncate">
                  {t.tripName}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isCloud ? 'Cloud Trip' : 'Offline Trip'} · {t.currency}
                </p>
              </div>
              <Receipt className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            </button>
          ))}
        </div>
      </BottomSheet>

      {isReadOnlyLobby && (
        <>
          <LobbyIdentitySheet
            open={lobbyIdentityOpen && !confirmedLobbyMember}
            onClose={() => setLobbyIdentityOpen(false)}
            trip={trip}
            initialMemberId=""
            googleSession={googleSession}
            onConfirm={(memberId, submittedUpiMessage) => {
              const targetId = confirmedLobbyMemberId || memberId;
              lockLobbyMember(trip.id, targetId, trip.members);
              lobbyInitializedMemberTripRef.current = trip.id;
              setSelectedMemberId(targetId);
              setLobbyIdentityOpen(false);
              if (submittedUpiMessage) {
                showToast(submittedUpiMessage);
              } else {
                const chosen = trip.members.find((m) => m.id === targetId);
                if (chosen) {
                  showToast(`Viewing lobby as ${chosen.name}`);
                }
              }
            }}
          />
          <LobbyViewerActionsSheet
            open={viewerActionsOpen}
            onClose={() => setViewerActionsOpen(false)}
            trip={trip}
            googleSession={googleSession}
            lockedMemberId={confirmedLobbyMemberId}
            onConfirmIdentity={(id) => {
              if (confirmedLobbyMemberId) return;
              lockLobbyMember(trip.id, id, trip.members);
              lobbyInitializedMemberTripRef.current = trip.id;
              setSelectedMemberId(id);
            }}
            onGoogleSignIn={handleGoogleSignInAction}
          />
        </>
      )}

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label="Mobile bottom navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#111824]/95 backdrop-blur-md border-t border-slate-200/90 dark:border-white/[0.08] pb-safe select-none"
      >
        <div
          className={`relative grid h-[60px] items-center ${
            isReadOnlyLobby ? 'grid-cols-3' : 'grid-cols-5'
          }`}
        >
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute inset-y-1.5 left-0 px-1.5 sliding-indicator ${
              isReadOnlyLobby ? 'w-1/3' : 'w-1/5'
            }`}
            style={{
              transform: `translate3d(${activeNavIndex * 100}%, 0, 0)`,
            }}
          >
            <span className="block w-full h-full rounded-xl bg-teal-50/85 dark:bg-teal-500/12" />
          </span>
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute top-0 left-0 flex justify-center sliding-indicator ${
              isReadOnlyLobby ? 'w-1/3' : 'w-1/5'
            }`}
            style={{
              transform: `translate3d(${activeNavIndex * 100}%, 0, 0)`,
            }}
          >
            <span className="w-8 h-[2.5px] rounded-b-full bg-teal-700 dark:bg-teal-400" />
          </span>

          {navItems.map((item) => {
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
