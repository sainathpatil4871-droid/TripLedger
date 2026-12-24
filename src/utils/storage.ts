import { DEFAULT_CATEGORIES, MAX_SLOTS, TripState } from '../types/trip';

const DB_NAME = 'TripLedgerOfflineDB';
const DB_VERSION = 1;
const STORE_NAME = 'trips';

const VAULT_KEY = 'vault_v2';
const LS_VAULT_KEY = 'triplegder_trips_vault_v2';

// Legacy v1 keys for seamless migration
const LEGACY_ACTIVE_KEY = 'active_trip';
const LEGACY_LS_KEY = 'triplegder_active_trip_v1';

export interface StoredTripsVault {
  trips: TripState[];
  activeTripId: string | null;
  savedAt?: number;
}

let persistenceRequested = false;

function requestPersistentStorage(): void {
  if (persistenceRequested) return;
  persistenceRequested = true;
  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.storage &&
      typeof navigator.storage.persist === 'function'
    ) {
      navigator.storage.persist().catch(() => {});
    }
  } catch {
    // ignore
  }
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const LEGACY_CATEGORY_MAP: Record<string, string> = {
  'breakfast & snacks': 'Snacks & Drinks',
  lunch: 'Food & Dining',
  dinner: 'Food & Dining',
  'lunch & dinner': 'Food & Dining',
  'accommodation / room': 'Accommodation / Stay',
  fish: 'Shopping & Groceries',
  'making charges': 'Food & Dining',
  misc: 'Miscellaneous',
};

function migrateLegacyV1Categories(trip: TripState): TripState {
  const cats = Array.isArray(trip.categories) ? trip.categories : [];
  const exps = Array.isArray(trip.expenses) ? trip.expenses : [];

  const hasLegacyCat =
    cats.some((c) => c.trim().toLowerCase() in LEGACY_CATEGORY_MAP) ||
    exps.some((e) => (e.category || '').trim().toLowerCase() in LEGACY_CATEGORY_MAP);

  if (!hasLegacyCat) {
    return trip;
  }

  const mappedExpenses = exps.map((exp) => {
    const key = (exp.category || '').trim().toLowerCase();
    const mapped = LEGACY_CATEGORY_MAP[key];
    return mapped ? { ...exp, category: mapped } : exp;
  });

  const customCats = cats.filter((c) => {
    const lower = c.trim().toLowerCase();
    if (!lower) return false;
    if (lower in LEGACY_CATEGORY_MAP) return false;
    return !DEFAULT_CATEGORIES.some((dc) => dc.toLowerCase() === lower);
  });

  const mergedCategories = [...DEFAULT_CATEGORIES, ...customCats].slice(
    0,
    MAX_SLOTS,
  );

  return {
    ...trip,
    categories: mergedCategories,
    expenses: mappedExpenses,
  };
}

function normalizeVault(raw: unknown): StoredTripsVault | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<StoredTripsVault>;
  if (!Array.isArray(obj.trips)) return null;
  const validTrips = obj.trips
    .filter(
      (t): t is TripState =>
        Boolean(
          t &&
            typeof t === 'object' &&
            typeof t.id === 'string' &&
            typeof t.tripName === 'string',
        ),
    )
    .map((t) => ({
      ...t,
      categories: Array.isArray(t.categories) ? t.categories : [...DEFAULT_CATEGORIES],
    }));
  const activeTripId =
    typeof obj.activeTripId === 'string' &&
    validTrips.some((t) => t.id === obj.activeTripId)
      ? obj.activeTripId
      : null;
  return {
    trips: validTrips,
    activeTripId,
    savedAt: typeof obj.savedAt === 'number' ? obj.savedAt : 0,
  };
}

export async function loadTripsVault(): Promise<StoredTripsVault> {
  requestPersistentStorage();

  let idbNormalized: StoredTripsVault | null = null;
  let lsNormalized: StoredTripsVault | null = null;

  // 1. Read IndexedDB v2 vault
  try {
    const db = await openDB();
    const idbVault = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(VAULT_KEY);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
    idbNormalized = normalizeVault(idbVault);
  } catch {
    // Fallback to localStorage below
  }

  // 2. Read localStorage v2 vault
  try {
    const raw = localStorage.getItem(LS_VAULT_KEY);
    if (raw) {
      lsNormalized = normalizeVault(JSON.parse(raw));
    }
  } catch {
    // ignore
  }

  if (idbNormalized && lsNormalized) {
    return (lsNormalized.savedAt ?? 0) > (idbNormalized.savedAt ?? 0)
      ? lsNormalized
      : idbNormalized;
  }
  if (idbNormalized) return idbNormalized;
  if (lsNormalized) return lsNormalized;

  // 3. Migrate legacy v1 single trip if present
  try {
    const db = await openDB();
    const legacy = await new Promise<TripState | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(LEGACY_ACTIVE_KEY);
      req.onsuccess = () => resolve((req.result as TripState) ?? null);
      req.onerror = () => reject(req.error);
    });
    if (legacy && legacy.id) {
      const migrated: StoredTripsVault = {
        trips: [migrateLegacyV1Categories(legacy)],
        activeTripId: legacy.id,
        savedAt: Date.now(),
      };
      await saveTripsVault(migrated);
      return migrated;
    }
  } catch {
    // ignore
  }

  try {
    const legacyRaw = localStorage.getItem(LEGACY_LS_KEY);
    if (legacyRaw) {
      const legacyTrip = JSON.parse(legacyRaw) as TripState;
      if (legacyTrip && legacyTrip.id) {
        const migrated: StoredTripsVault = {
          trips: [migrateLegacyV1Categories(legacyTrip)],
          activeTripId: legacyTrip.id,
          savedAt: Date.now(),
        };
        await saveTripsVault(migrated);
        return migrated;
      }
    }
  } catch {
    // ignore
  }

  return { trips: [], activeTripId: null };
}

function filterVaultForLocalPersistence(vault: StoredTripsVault): StoredTripsVault {
  // Store local trips + cached metadata only; cloud-only trips still re-fetch fresh from Firestore
  const localTrips = vault.trips.filter((t) => !t.cloud);
  const activeTripId =
    vault.activeTripId && localTrips.some((t) => t.id === vault.activeTripId)
      ? vault.activeTripId
      : null;
  return {
    trips: localTrips,
    activeTripId,
    savedAt: Date.now(),
  };
}

export function saveTripsVaultSync(vault: StoredTripsVault): void {
  try {
    const stamped = filterVaultForLocalPersistence(vault);
    localStorage.setItem(LS_VAULT_KEY, JSON.stringify(stamped));
  } catch {
    // ignore quota error
  }
}

export async function saveTripsVault(vault: StoredTripsVault): Promise<void> {
  requestPersistentStorage();
  const stamped = filterVaultForLocalPersistence(vault);
  try {
    localStorage.setItem(LS_VAULT_KEY, JSON.stringify(stamped));
  } catch {
    // ignore quota error
  }

  try {
    const db = await openDB();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
        store.put(stamped, VAULT_KEY);
      });
    } finally {
      db.close();
    }
  } catch {
    // localStorage already saved synchronously
  }
}

export function createId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

const LS_SESSION_KEY = 'tripledger_active_session_v1';

export interface ActiveSessionSnapshot {
  cloudTripId: string | null;
  activeTab: 'overview' | 'report' | 'myview' | 'expenses' | 'pool' | 'settings';
  selectedMemberId: string;
}

const VALID_SESSION_TABS = new Set<ActiveSessionSnapshot['activeTab']>([
  'overview',
  'report',
  'myview',
  'expenses',
  'pool',
  'settings',
]);

export function loadActiveSession(): ActiveSessionSnapshot {
  const fallback: ActiveSessionSnapshot = {
    cloudTripId: null,
    activeTab: 'overview',
    selectedMemberId: '',
  };
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(LS_SESSION_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ActiveSessionSnapshot>;
    return {
      cloudTripId:
        typeof parsed.cloudTripId === 'string' && parsed.cloudTripId.trim()
          ? parsed.cloudTripId.trim()
          : null,
      activeTab:
        typeof parsed.activeTab === 'string' &&
        VALID_SESSION_TABS.has(parsed.activeTab as ActiveSessionSnapshot['activeTab'])
          ? (parsed.activeTab as ActiveSessionSnapshot['activeTab'])
          : 'overview',
      selectedMemberId:
        typeof parsed.selectedMemberId === 'string' ? parsed.selectedMemberId : '',
    };
  } catch {
    return fallback;
  }
}

export function saveActiveSession(session: ActiveSessionSnapshot): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(LS_SESSION_KEY, JSON.stringify(session));
  } catch {
    // ignore quota/storage restrictions
  }
}

export function clearActiveCloudSession(): void {
  const current = loadActiveSession();
  saveActiveSession({
    ...current,
    cloudTripId: null,
    activeTab: 'overview',
  });
}

