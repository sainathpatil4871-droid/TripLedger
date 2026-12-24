import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { getFirebaseDb, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  CloudTripMeta,
  DEFAULT_CATEGORIES,
  MAX_CATEGORIES,
  MAX_EDITORS,
  MAX_SLOTS,
  MemberSlot,
  PoolDeposit,
  SettledTransfer,
  TripEditorProfile,
  TripEditRequest,
  TripExpense,
  TripInviteRecord,
  TripLobbyVisitor,
  TripState,
  TripUpiRequest,
  UserInviteSummary,
} from '../types/trip';
import { createId } from './storage';
import { isValidUpiId, normalizeUpiId } from './upi';

const LOBBY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LOBBY_CODE_REGEX = /^[A-Z0-9-]{6,12}$/;
const SAFE_DOC_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export function normalizeLobbyCode(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const urlMatch = trimmed.match(/[?&]lobby=([A-Za-z0-9-]{6,12})/i);
  const candidate = urlMatch ? urlMatch[1] : trimmed;
  const cleaned = candidate.toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (!cleaned.includes('-') && /^[A-Z0-9]{8}$/.test(cleaned)) {
    return `${cleaned.slice(0, 4)}-${cleaned.slice(4)}`;
  }
  return cleaned;
}

export function isValidLobbyCodeFormat(raw: string): boolean {
  return LOBBY_CODE_REGEX.test(normalizeLobbyCode(raw));
}

export function generateLobbyCode(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 8; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let code = '';
  for (let i = 0; i < 8; i++) {
    code += LOBBY_ALPHABET[bytes[i] % LOBBY_ALPHABET.length];
    if (i === 3) code += '-';
  }
  return code; // e.g. 7K2M-9P4X
}

export function buildLobbyShareUrl(lobbyCode: string): string {
  const clean = normalizeLobbyCode(lobbyCode);
  if (typeof window !== 'undefined' && window.location?.origin) {
    const base = window.location.origin.replace(/\/+$/, '');
    return `${base}/?lobby=${encodeURIComponent(clean)}`;
  }
  return `https://tripledger.trip-portal.workers.dev/?lobby=${encodeURIComponent(clean)}`;
}

function sanitizeDocId(raw: string, prefix: string): string {
  const cleaned = (raw || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  if (cleaned && SAFE_DOC_ID_REGEX.test(cleaned)) {
    return cleaned;
  }
  return createId(prefix);
}

function clampString(val: string | undefined | null, maxLen: number, fallback = ''): string {
  const trimmed = (val ?? '').trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

function clampAmount(val: number): number {
  if (!Number.isFinite(val) || val < 0) return 0;
  return Math.min(100000000, Math.round(val * 100) / 100);
}

function timestampToIso(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function serializeMembers(members: MemberSlot[]): Array<Record<string, unknown>> {
  return members.slice(0, MAX_SLOTS).map((m, idx) => {
    const cleanUpi = m.upiId ? normalizeUpiId(m.upiId) : '';
    const cleanPhone = m.phone ? clampString(m.phone, 24) : '';
    const entry: Record<string, unknown> = {
      id: sanitizeDocId(m.id, `m${idx + 1}`),
      name: clampString(m.name, 60, `Lead ${idx + 1}`),
      defaultHeadcount: Math.max(1, Math.min(99, Math.round(Number(m.defaultHeadcount) || 1))),
    };
    if (cleanPhone) {
      entry.phone = cleanPhone;
    }
    if (cleanUpi && isValidUpiId(cleanUpi)) {
      entry.upiId = cleanUpi;
      entry.upiVerified = Boolean(m.upiVerified);
    }
    return entry;
  });
}

function parseMembers(raw: unknown): MemberSlot[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .slice(0, MAX_SLOTS)
    .map((m, idx) => {
      const upiId = typeof m.upiId === 'string' && isValidUpiId(m.upiId) ? m.upiId.trim() : undefined;
      const phone = typeof m.phone === 'string' && m.phone.trim() ? m.phone.trim().slice(0, 24) : undefined;
      return {
        id: typeof m.id === 'string' && m.id ? m.id : `m_${idx + 1}`,
        name: typeof m.name === 'string' && m.name ? m.name : `Lead ${idx + 1}`,
        defaultHeadcount:
          typeof m.defaultHeadcount === 'number' && Number.isFinite(m.defaultHeadcount)
            ? Math.max(1, Math.round(m.defaultHeadcount))
            : 1,
        ...(phone ? { phone } : {}),
        ...(upiId ? { upiId, upiVerified: Boolean(m.upiVerified) } : {}),
      };
    });
}

function serializeCategories(categories: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const c of categories) {
    const clean = clampString(c, 80);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= MAX_CATEGORIES) break;
  }
  return out.length > 0 ? out : [...DEFAULT_CATEGORIES];
}

function serializeExpense(exp: TripExpense): Record<string, unknown> {
  const id = sanitizeDocId(exp.id, 'exp');
  const partialHeads: Record<string, number | null> = {};
  if (exp.partialHeads && typeof exp.partialHeads === 'object') {
    const keys = Object.keys(exp.partialHeads).slice(0, MAX_SLOTS);
    for (const k of keys) {
      const v = exp.partialHeads[k];
      partialHeads[k] = typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
    }
  }
  return {
    id,
    date: clampString(exp.date, 20),
    category: clampString(exp.category, 80, 'Miscellaneous'),
    description: clampString(exp.description, 200),
    amount: clampAmount(exp.amount),
    paidBy: clampString(exp.paidBy, 80, 'Common Pool'),
    notes: clampString(exp.notes, 300),
    isPartialSplit: Boolean(exp.isPartialSplit),
    partialHeads,
    updatedAt: serverTimestamp(),
  };
}

function serializeDeposit(dep: PoolDeposit): Record<string, unknown> {
  return {
    id: sanitizeDocId(dep.id, 'dep'),
    date: clampString(dep.date, 20),
    memberId: clampString(dep.memberId, 80, 'unknown'),
    amount: clampAmount(dep.amount),
    paymentMode: clampString(dep.paymentMode, 60, 'UPI / GPay / PhonePe'),
    notes: clampString(dep.notes, 300),
    updatedAt: serverTimestamp(),
  };
}

function serializeSettlement(st: SettledTransfer): Record<string, unknown> {
  return {
    id: sanitizeDocId(st.id, 'stl'),
    fromId: clampString(st.fromId, 80, 'unknown'),
    toId: clampString(st.toId, 80, 'unknown'),
    amount: clampAmount(st.amount),
    paymentMode: clampString(st.paymentMode, 60, 'UPI / GPay / PhonePe'),
    datePaid: clampString(st.datePaid, 20),
    remarks: clampString(st.remarks, 300),
    updatedAt: serverTimestamp(),
  };
}

function parseTripHeader(
  tripId: string,
  data: Record<string, unknown>,
  currentUid?: string | null,
): {
  tripName: string;
  currency: string;
  members: MemberSlot[];
  categories: string[];
  updatedAt: string;
  cloud: CloudTripMeta;
} {
  const ownerId = typeof data.ownerId === 'string' ? data.ownerId : '';
  const editorIds = Array.isArray(data.editorIds)
    ? data.editorIds.filter((x): x is string => typeof x === 'string')
    : [];
  const role: CloudTripMeta['role'] =
    currentUid && ownerId === currentUid
      ? 'owner'
      : currentUid && editorIds.includes(currentUid)
        ? 'editor'
        : 'viewer';

  const updatedAt = timestampToIso(data.updatedAt);

  return {
    tripName: typeof data.tripName === 'string' ? data.tripName : 'Untitled Trip',
    currency: typeof data.currency === 'string' ? data.currency : '₹',
    members: parseMembers(data.members),
    categories: Array.isArray(data.categories)
      ? data.categories.filter((c): c is string => typeof c === 'string')
      : [...DEFAULT_CATEGORIES],
    updatedAt,
    cloud: {
      tripId,
      ownerId,
      ownerName: typeof data.ownerName === 'string' ? data.ownerName : 'Trip Organizer',
      lobbyCode: typeof data.lobbyCode === 'string' ? data.lobbyCode : '',
      lobbyEnabled: Boolean(data.lobbyEnabled),
      showUpiInLobby: data.showUpiInLobby !== false,
      editorIds,
      role,
      lastSyncedAt: updatedAt,
    },
  };
}

function requireDb() {
  const db = getFirebaseDb();
  if (!db) {
    throw new Error('Cloud database is unavailable in this environment.');
  }
  return db;
}

/**
 * Look up a tripId by exact Lobby code (1 read). Works with zero sign-in.
 */
export async function lookupLobbyTripId(rawCode: string): Promise<{
  tripId: string;
  enabled: boolean;
} | null> {
  const code = normalizeLobbyCode(rawCode);
  if (!isValidLobbyCodeFormat(code)) return null;
  const db = requireDb();
  const path = `lobbies/${code}`;
  try {
    const snap = await getDoc(doc(db, 'lobbies', code));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      tripId: String(data.tripId || ''),
      enabled: Boolean(data.enabled),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // Permission denied on /lobbies/{code} usually means code is paused or invalid
    if (message.toLowerCase().includes('permission')) {
      return null;
    }
    throw handleFirestoreError(err, OperationType.GET, path);
  }
}

/**
 * Fetch the list of trips the signed-in user owns or co-edits (one-time bounded queries).
 */
export async function listMyCloudTrips(uid: string): Promise<TripState[]> {
  const db = requireDb();
  const tripMap = new Map<string, TripState>();

  try {
    const [ownedSnap, editedSnap] = await Promise.all([
      getDocs(query(collection(db, 'trips'), where('ownerId', '==', uid), limit(30))),
      getDocs(
        query(collection(db, 'trips'), where('editorIds', 'array-contains', uid), limit(30)),
      ),
    ]);

    for (const d of [...ownedSnap.docs, ...editedSnap.docs]) {
      if (tripMap.has(d.id)) continue;
      const header = parseTripHeader(d.id, d.data() as Record<string, unknown>, uid);
      tripMap.set(d.id, {
        id: d.id,
        ...header,
        poolDeposits: [],
        expenses: [],
        settledTransfers: [],
      });
    }
  } catch (err) {
    throw handleFirestoreError(err, OperationType.LIST, 'trips');
  }

  return Array.from(tripMap.values()).sort((a, b) =>
    (b.updatedAt || '').localeCompare(a.updatedAt || ''),
  );
}

/**
 * Upload a brand-new or existing local trip to Firestore and activate its Lobby code.
 */
export async function publishTripToCloud(
  localTrip: TripState,
  owner: { uid: string; displayName: string },
  options?: { lobbyEnabled?: boolean; showUpiInLobby?: boolean },
): Promise<TripState> {
  const db = requireDb();
  const tripId = sanitizeDocId(localTrip.id, 'trip');
  const lobbyCode = generateLobbyCode();
  const lobbyEnabled = options?.lobbyEnabled ?? true;
  const showUpiInLobby = options?.showUpiInLobby ?? true;
  const cleanMembers = serializeMembers(localTrip.members);
  const cleanCategories = serializeCategories(localTrip.categories);
  const ownerName = clampString(owner.displayName, 80, 'Trip Organizer');
  const tripName = clampString(localTrip.tripName, 100, 'Untitled Trip');
  const currency = clampString(localTrip.currency, 10, '₹');

  try {
    // 1. Create parent /trips/{tripId} first so /lobbies rule can verify isTripOwner(tripId)
    await setDoc(doc(db, 'trips', tripId), {
      tripName,
      currency,
      ownerId: owner.uid,
      ownerName,
      members: cleanMembers,
      categories: cleanCategories,
      lobbyCode,
      lobbyEnabled,
      showUpiInLobby,
      editorIds: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 2. Create /lobbies/{lobbyCode} + subcollection docs in bounded batches
    const operations: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [
      {
        ref: doc(db, 'lobbies', lobbyCode),
        data: {
          tripId,
          enabled: lobbyEnabled,
          ownerId: owner.uid,
          updatedAt: serverTimestamp(),
        },
      },
    ];

    const normalizedExpenses: TripExpense[] = localTrip.expenses.slice(0, 200).map((e) => ({
      ...e,
      id: sanitizeDocId(e.id, 'exp'),
    }));
    const normalizedDeposits: PoolDeposit[] = localTrip.poolDeposits.slice(0, 120).map((d) => ({
      ...d,
      id: sanitizeDocId(d.id, 'dep'),
    }));
    const normalizedSettlements: SettledTransfer[] = localTrip.settledTransfers
      .slice(0, 120)
      .map((s) => ({
        ...s,
        id: sanitizeDocId(s.id, 'stl'),
      }));

    for (const exp of normalizedExpenses) {
      operations.push({
        ref: doc(db, 'trips', tripId, 'expenses', exp.id),
        data: serializeExpense(exp),
      });
    }
    for (const dep of normalizedDeposits) {
      operations.push({
        ref: doc(db, 'trips', tripId, 'deposits', dep.id),
        data: serializeDeposit(dep),
      });
    }
    for (const st of normalizedSettlements) {
      operations.push({
        ref: doc(db, 'trips', tripId, 'settlements', st.id),
        data: serializeSettlement(st),
      });
    }

    for (let i = 0; i < operations.length; i += 400) {
      const batch = writeBatch(db);
      for (const op of operations.slice(i, i + 400)) {
        batch.set(op.ref, op.data);
      }
      await batch.commit();
    }

    const nowIso = new Date().toISOString();
    return {
      ...localTrip,
      id: tripId,
      tripName,
      currency,
      members: parseMembers(cleanMembers),
      categories: cleanCategories,
      expenses: normalizedExpenses,
      poolDeposits: normalizedDeposits,
      settledTransfers: normalizedSettlements,
      updatedAt: nowIso,
      cloud: {
        tripId,
        ownerId: owner.uid,
        ownerName,
        lobbyCode,
        lobbyEnabled,
        showUpiInLobby,
        editorIds: [],
        role: 'owner',
        lastSyncedAt: nowIso,
      },
    };
  } catch (err) {
    throw handleFirestoreError(err, OperationType.WRITE, `trips/${tripId}`);
  }
}

/**
 * Subscribe live to the currently active cloud trip (works for Owner, Co-Editor, AND unauthenticated Lobby Viewer).
 */
export function subscribeActiveCloudTrip(
  tripId: string,
  currentUid: string | null | undefined,
  callbacks: {
    onTripHeader: (header: ReturnType<typeof parseTripHeader>) => void;
    onExpenses: (expenses: TripExpense[]) => void;
    onDeposits: (deposits: PoolDeposit[]) => void;
    onSettlements: (settlements: SettledTransfer[]) => void;
    onMissingOrClosed: () => void;
    onError: (err: Error) => void;
  },
): () => void {
  const db = getFirebaseDb();
  if (!db) {
    callbacks.onError(new Error('Cloud database unavailable.'));
    return () => {};
  }

  const unsubs: Array<() => void> = [];

  unsubs.push(
    onSnapshot(
      doc(db, 'trips', tripId),
      (snap) => {
        if (!snap.exists()) {
          callbacks.onMissingOrClosed();
          return;
        }
        callbacks.onTripHeader(
          parseTripHeader(snap.id, snap.data() as Record<string, unknown>, currentUid),
        );
      },
      (err) => {
        const msg = err.message.toLowerCase();
        if (msg.includes('permission')) {
          callbacks.onMissingOrClosed();
          return;
        }
        callbacks.onError(handleFirestoreError(err, OperationType.GET, `trips/${tripId}`));
      },
    ),
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'trips', tripId, 'expenses'), limit(200)),
      (snap) => {
        const items: TripExpense[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            date: String(data.date || ''),
            category: String(data.category || 'Miscellaneous'),
            description: String(data.description || ''),
            amount: Number(data.amount || 0),
            paidBy: String(data.paidBy || 'Common Pool'),
            notes: String(data.notes || ''),
            isPartialSplit: Boolean(data.isPartialSplit),
            partialHeads:
              data.partialHeads && typeof data.partialHeads === 'object'
                ? (data.partialHeads as Record<string, number | null>)
                : {},
          };
        });
        items.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
        callbacks.onExpenses(items);
      },
      (err) => {
        callbacks.onError(
          handleFirestoreError(err, OperationType.LIST, `trips/${tripId}/expenses`),
        );
      },
    ),
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'trips', tripId, 'deposits'), limit(120)),
      (snap) => {
        const items: PoolDeposit[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            date: String(data.date || ''),
            memberId: String(data.memberId || ''),
            amount: Number(data.amount || 0),
            paymentMode: String(data.paymentMode || 'UPI / GPay / PhonePe'),
            notes: String(data.notes || ''),
          };
        });
        items.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
        callbacks.onDeposits(items);
      },
      (err) => {
        callbacks.onError(
          handleFirestoreError(err, OperationType.LIST, `trips/${tripId}/deposits`),
        );
      },
    ),
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'trips', tripId, 'settlements'), limit(120)),
      (snap) => {
        const items: SettledTransfer[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            fromId: String(data.fromId || ''),
            toId: String(data.toId || ''),
            amount: Number(data.amount || 0),
            paymentMode: String(data.paymentMode || 'UPI / GPay / PhonePe'),
            datePaid: String(data.datePaid || ''),
            remarks: String(data.remarks || ''),
          };
        });
        callbacks.onSettlements(items);
      },
      (err) => {
        callbacks.onError(
          handleFirestoreError(err, OperationType.LIST, `trips/${tripId}/settlements`),
        );
      },
    ),
  );

  return () => {
    for (const u of unsubs) u();
  };
}

// =========================================================================
// Live Cloud CRUD Mutations
// =========================================================================

export async function saveCloudExpense(tripId: string, expense: TripExpense): Promise<void> {
  const db = requireDb();
  const id = sanitizeDocId(expense.id, 'exp');
  const path = `trips/${tripId}/expenses/${id}`;
  try {
    await setDoc(doc(db, 'trips', tripId, 'expenses', id), serializeExpense({ ...expense, id }));
  } catch (err) {
    throw handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteCloudExpense(tripId: string, expenseId: string): Promise<void> {
  const db = requireDb();
  const path = `trips/${tripId}/expenses/${expenseId}`;
  try {
    await deleteDoc(doc(db, 'trips', tripId, 'expenses', expenseId));
  } catch (err) {
    throw handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveCloudDeposit(tripId: string, deposit: PoolDeposit): Promise<void> {
  const db = requireDb();
  const id = sanitizeDocId(deposit.id, 'dep');
  const path = `trips/${tripId}/deposits/${id}`;
  try {
    await setDoc(doc(db, 'trips', tripId, 'deposits', id), serializeDeposit({ ...deposit, id }));
  } catch (err) {
    throw handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteCloudDeposit(tripId: string, depositId: string): Promise<void> {
  const db = requireDb();
  const path = `trips/${tripId}/deposits/${depositId}`;
  try {
    await deleteDoc(doc(db, 'trips', tripId, 'deposits', depositId));
  } catch (err) {
    throw handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveCloudSettlement(tripId: string, st: SettledTransfer): Promise<void> {
  const db = requireDb();
  const id = sanitizeDocId(st.id, 'stl');
  const path = `trips/${tripId}/settlements/${id}`;
  try {
    await setDoc(doc(db, 'trips', tripId, 'settlements', id), serializeSettlement({ ...st, id }));
  } catch (err) {
    throw handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteCloudSettlement(tripId: string, settlementId: string): Promise<void> {
  const db = requireDb();
  const path = `trips/${tripId}/settlements/${settlementId}`;
  try {
    await deleteDoc(doc(db, 'trips', tripId, 'settlements', settlementId));
  } catch (err) {
    throw handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function updateCloudTripHeader(
  tripId: string,
  role: 'owner' | 'editor',
  patch: {
    tripName?: string;
    currency?: string;
    categories?: string[];
    members?: MemberSlot[];
    showUpiInLobby?: boolean;
  },
): Promise<void> {
  const db = requireDb();
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.tripName !== undefined) {
    payload.tripName = clampString(patch.tripName, 100, 'Untitled Trip');
  }
  if (patch.currency !== undefined) {
    payload.currency = clampString(patch.currency, 10, '₹');
  }
  if (patch.categories !== undefined) {
    payload.categories = serializeCategories(patch.categories);
  }
  // Only the Owner may mutate members (including UPI IDs) and showUpiInLobby
  if (role === 'owner') {
    if (patch.members !== undefined) {
      payload.members = serializeMembers(patch.members);
    }
    if (patch.showUpiInLobby !== undefined) {
      payload.showUpiInLobby = Boolean(patch.showUpiInLobby);
    }
  }
  try {
    await updateDoc(doc(db, 'trips', tripId), payload);
  } catch (err) {
    throw handleFirestoreError(err, OperationType.UPDATE, `trips/${tripId}`);
  }
}

// =========================================================================
// Owner Lobby Controls (ON/OFF, Rotate Code)
// =========================================================================

export async function toggleCloudLobbyEnabled(
  tripId: string,
  lobbyCode: string,
  ownerId: string,
  enabled: boolean,
): Promise<void> {
  const db = requireDb();
  const cleanCode = normalizeLobbyCode(lobbyCode);
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'trips', tripId), {
      lobbyEnabled: enabled,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'lobbies', cleanCode), {
      tripId,
      enabled,
      ownerId,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    throw handleFirestoreError(err, OperationType.WRITE, `lobbies/${cleanCode}`);
  }
}

export async function rotateCloudLobbyCode(
  tripId: string,
  oldLobbyCode: string,
  ownerId: string,
  lobbyEnabled: boolean,
): Promise<string> {
  const db = requireDb();
  const newCode = generateLobbyCode();
  const cleanOld = normalizeLobbyCode(oldLobbyCode);
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'trips', tripId), {
      lobbyCode: newCode,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'lobbies', newCode), {
      tripId,
      enabled: lobbyEnabled,
      ownerId,
      updatedAt: serverTimestamp(),
    });
    if (cleanOld && cleanOld !== newCode) {
      batch.delete(doc(db, 'lobbies', cleanOld));
    }
    await batch.commit();
    return newCode;
  } catch (err) {
    throw handleFirestoreError(err, OperationType.WRITE, `lobbies/${newCode}`);
  }
}

// =========================================================================
// Co-Editor Invites, Direct Gmail Add, and Edit Access Requests
// =========================================================================

export async function inviteCoEditorByEmail(params: {
  tripId: string;
  tripName: string;
  ownerId: string;
  ownerName: string;
  lobbyCode: string;
  email: string;
}): Promise<void> {
  const db = requireDb();
  const emailLower = params.email.trim().toLowerCase();
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(emailLower)) {
    throw new Error('Please enter a valid Google email address.');
  }
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'trips', params.tripId, 'invites', emailLower), {
      email: emailLower,
      ownerId: params.ownerId,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'userInvites', emailLower, 'trips', params.tripId), {
      tripId: params.tripId,
      tripName: clampString(params.tripName, 100, 'Untitled Trip'),
      ownerName: clampString(params.ownerName, 80, 'Trip Organizer'),
      lobbyCode: normalizeLobbyCode(params.lobbyCode),
      ownerId: params.ownerId,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    throw handleFirestoreError(err, OperationType.WRITE, `trips/${params.tripId}/invites/${emailLower}`);
  }
}

export async function cancelCoEditorInvite(
  tripId: string,
  email: string,
): Promise<void> {
  const db = requireDb();
  const emailLower = email.trim().toLowerCase();
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'trips', tripId, 'invites', emailLower));
    batch.delete(doc(db, 'userInvites', emailLower, 'trips', tripId));
    await batch.commit();
  } catch (err) {
    throw handleFirestoreError(err, OperationType.DELETE, `trips/${tripId}/invites/${emailLower}`);
  }
}

export async function listMyPendingInvites(userEmail: string): Promise<UserInviteSummary[]> {
  const db = requireDb();
  const emailLower = userEmail.trim().toLowerCase();
  if (!emailLower) return [];
  try {
    const snap = await getDocs(query(collection(db, 'userInvites', emailLower, 'trips'), limit(20)));
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        tripId: String(data.tripId || d.id),
        tripName: String(data.tripName || 'Shared Trip'),
        ownerName: String(data.ownerName || 'Trip Organizer'),
        lobbyCode: String(data.lobbyCode || ''),
        ownerId: String(data.ownerId || ''),
        createdAt: timestampToIso(data.createdAt),
      };
    });
  } catch (err) {
    throw handleFirestoreError(err, OperationType.LIST, `userInvites/${emailLower}/trips`);
  }
}

export async function acceptCoEditorInvite(
  invite: UserInviteSummary,
  user: { uid: string; email: string; displayName: string },
): Promise<void> {
  const db = requireDb();
  const emailLower = user.email.trim().toLowerCase();
  try {
    // 1. Add self to trip.editorIds (rule verifies invite doc exists)
    await updateDoc(doc(db, 'trips', invite.tripId), {
      editorIds: arrayUnion(user.uid),
      updatedAt: serverTimestamp(),
    });
    // 2. Write private editor profile & remove consumed invite docs
    const batch = writeBatch(db);
    batch.set(doc(db, 'trips', invite.tripId, 'editorProfiles', user.uid), {
      uid: user.uid,
      displayName: clampString(user.displayName, 80, user.email),
      email: clampString(user.email, 160),
      ownerId: invite.ownerId,
      addedAt: serverTimestamp(),
    });
    batch.delete(doc(db, 'trips', invite.tripId, 'invites', emailLower));
    batch.delete(doc(db, 'userInvites', emailLower, 'trips', invite.tripId));
    await batch.commit();
  } catch (err) {
    throw handleFirestoreError(err, OperationType.UPDATE, `trips/${invite.tripId}`);
  }
}

export async function declineCoEditorInvite(tripId: string, userEmail: string): Promise<void> {
  const db = requireDb();
  const emailLower = userEmail.trim().toLowerCase();
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'trips', tripId, 'invites', emailLower));
    batch.delete(doc(db, 'userInvites', emailLower, 'trips', tripId));
    await batch.commit();
  } catch (err) {
    throw handleFirestoreError(err, OperationType.DELETE, `userInvites/${emailLower}/trips/${tripId}`);
  }
}

export async function submitEditAccessRequest(
  tripId: string,
  user: { uid: string; email: string; displayName: string },
): Promise<void> {
  const db = requireDb();
  const path = `trips/${tripId}/editRequests/${user.uid}`;
  try {
    await setDoc(doc(db, 'trips', tripId, 'editRequests', user.uid), {
      uid: user.uid,
      displayName: clampString(user.displayName, 80, user.email),
      email: clampString(user.email, 160),
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    throw handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function getMyEditRequestStatus(
  tripId: string,
  uid: string,
): Promise<TripEditRequest['status'] | null> {
  const db = requireDb();
  try {
    const snap = await getDoc(doc(db, 'trips', tripId, 'editRequests', uid));
    if (!snap.exists()) return null;
    const status = snap.data().status;
    return status === 'approved' || status === 'rejected' || status === 'pending'
      ? status
      : null;
  } catch {
    return null;
  }
}

export async function approveEditAccessRequest(
  tripId: string,
  ownerId: string,
  req: TripEditRequest,
): Promise<void> {
  const db = requireDb();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'trips', tripId), {
      editorIds: arrayUnion(req.uid),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'trips', tripId, 'editorProfiles', req.uid), {
      uid: req.uid,
      displayName: clampString(req.displayName, 80, req.email),
      email: clampString(req.email, 160),
      ownerId,
      addedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'trips', tripId, 'editRequests', req.uid), {
      status: 'approved',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    throw handleFirestoreError(err, OperationType.UPDATE, `trips/${tripId}/editRequests/${req.uid}`);
  }
}

export async function rejectEditAccessRequest(
  tripId: string,
  requesterUid: string,
): Promise<void> {
  const db = requireDb();
  try {
    await updateDoc(doc(db, 'trips', tripId, 'editRequests', requesterUid), {
      status: 'rejected',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    throw handleFirestoreError(
      err,
      OperationType.UPDATE,
      `trips/${tripId}/editRequests/${requesterUid}`,
    );
  }
}

export async function removeCoEditor(tripId: string, editorUid: string): Promise<void> {
  const db = requireDb();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'trips', tripId), {
      editorIds: arrayRemove(editorUid),
      updatedAt: serverTimestamp(),
    });
    batch.delete(doc(db, 'trips', tripId, 'editorProfiles', editorUid));
    await batch.commit();
  } catch (err) {
    throw handleFirestoreError(err, OperationType.UPDATE, `trips/${tripId}`);
  }
}

// =========================================================================
// Optional Member UPI ID Submissions (Owner Approves & Locks on member.id)
// =========================================================================

export async function submitOptionalMemberUpi(params: {
  tripId: string;
  memberId: string;
  memberName: string;
  upiId: string;
  user?: { uid: string; email: string; displayName: string } | null;
}): Promise<void> {
  const db = requireDb();
  const cleanUpi = normalizeUpiId(params.upiId);
  if (!isValidUpiId(cleanUpi)) {
    throw new Error('Enter a valid UPI ID (example: name@okaxis or 9876543210@ybl).');
  }
  const memberId = sanitizeDocId(params.memberId, 'm');
  const memberName = clampString(params.memberName, 60, 'Lead');
  const path = `trips/${params.tripId}/upiRequests/${memberId}`;
  const isSignedInUser = Boolean(params.user && params.user.uid && params.user.email);
  try {
    await setDoc(doc(db, 'trips', params.tripId, 'upiRequests', memberId), {
      memberId,
      memberName,
      upiId: cleanUpi,
      submittedByUid: isSignedInUser ? params.user!.uid : 'guest',
      submittedByName: isSignedInUser
        ? clampString(params.user!.displayName, 80, params.user!.email)
        : memberName,
      submittedByEmail: isSignedInUser
        ? clampString(params.user!.email, 160)
        : 'guest@lobby',
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    throw handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function recordLobbyVisitor(params: {
  tripId: string;
  memberId: string;
  memberName: string;
  user?: { displayName?: string | null; email?: string | null } | null;
}): Promise<void> {
  const db = getFirebaseDb();
  if (!db) return;
  const memberId = sanitizeDocId(params.memberId, 'm');
  const memberName = clampString(params.memberName, 60, 'Lead');
  const hasVerifiedEmail = Boolean(params.user?.email);
  try {
    await setDoc(doc(db, 'trips', params.tripId, 'lobbyVisitors', memberId), {
      memberId,
      memberName,
      enteredBy: hasVerifiedEmail
        ? clampString(params.user?.displayName || params.user?.email || memberName, 80, memberName)
        : memberName,
      enteredByEmail: hasVerifiedEmail ? clampString(params.user!.email!, 160) : '',
      lastEnteredAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking attendance ping — never block entering the lobby
  }
}

export async function approveUpiRequest(
  tripId: string,
  currentMembers: MemberSlot[],
  req: TripUpiRequest,
): Promise<MemberSlot[]> {
  const db = requireDb();
  const updatedMembers = currentMembers.map((m) =>
    m.id === req.memberId
      ? { ...m, upiId: normalizeUpiId(req.upiId), upiVerified: true }
      : m,
  );
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'trips', tripId), {
      members: serializeMembers(updatedMembers),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'trips', tripId, 'upiRequests', req.memberId), {
      status: 'approved',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return updatedMembers;
  } catch (err) {
    throw handleFirestoreError(err, OperationType.UPDATE, `trips/${tripId}/upiRequests/${req.memberId}`);
  }
}

export async function rejectUpiRequest(tripId: string, memberId: string): Promise<void> {
  const db = requireDb();
  try {
    await updateDoc(doc(db, 'trips', tripId, 'upiRequests', memberId), {
      status: 'rejected',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    throw handleFirestoreError(err, OperationType.UPDATE, `trips/${tripId}/upiRequests/${memberId}`);
  }
}

export function subscribeOwnerLobbyAdmin(
  tripId: string,
  callbacks: {
    onEditors?: (editors: TripEditorProfile[]) => void;
    onInvites?: (invites: TripInviteRecord[]) => void;
    onEditRequests?: (reqs: TripEditRequest[]) => void;
    onUpiRequests?: (reqs: TripUpiRequest[]) => void;
    onLobbyVisitors?: (visitors: TripLobbyVisitor[]) => void;
  },
): () => void {
  const db = getFirebaseDb();
  if (!db) return () => {};
  const unsubs: Array<() => void> = [];

  if (callbacks.onEditors) {
    unsubs.push(
      onSnapshot(
        query(collection(db, 'trips', tripId, 'editorProfiles'), limit(MAX_EDITORS)),
        (snap) => {
          callbacks.onEditors?.(
            snap.docs.map((d) => {
              const data = d.data();
              return {
                uid: String(data.uid || d.id),
                displayName: String(data.displayName || 'Co-Editor'),
                email: String(data.email || ''),
                ownerId: String(data.ownerId || ''),
                addedAt: timestampToIso(data.addedAt),
              };
            }),
          );
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, `trips/${tripId}/editorProfiles`);
        },
      ),
    );
  }

  if (callbacks.onInvites) {
    unsubs.push(
      onSnapshot(
        query(collection(db, 'trips', tripId, 'invites'), limit(20)),
        (snap) => {
          callbacks.onInvites?.(
            snap.docs.map((d) => {
              const data = d.data();
              return {
                email: String(data.email || d.id),
                ownerId: String(data.ownerId || ''),
                createdAt: timestampToIso(data.createdAt),
              };
            }),
          );
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, `trips/${tripId}/invites`);
        },
      ),
    );
  }

  if (callbacks.onEditRequests) {
    unsubs.push(
      onSnapshot(
        query(collection(db, 'trips', tripId, 'editRequests'), limit(30)),
        (snap) => {
          callbacks.onEditRequests?.(
            snap.docs
              .map((d) => {
                const data = d.data();
                return {
                  uid: String(data.uid || d.id),
                  displayName: String(data.displayName || 'Visitor'),
                  email: String(data.email || ''),
                  status: (data.status || 'pending') as TripEditRequest['status'],
                  createdAt: timestampToIso(data.createdAt),
                  updatedAt: timestampToIso(data.updatedAt),
                };
              })
              .filter((r) => r.status === 'pending'),
          );
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, `trips/${tripId}/editRequests`);
        },
      ),
    );
  }

  if (callbacks.onUpiRequests) {
    unsubs.push(
      onSnapshot(
        query(collection(db, 'trips', tripId, 'upiRequests'), limit(25)),
        (snap) => {
          callbacks.onUpiRequests?.(
            snap.docs
              .map((d) => {
                const data = d.data();
                return {
                  memberId: String(data.memberId || d.id),
                  memberName: String(data.memberName || 'Lead'),
                  upiId: String(data.upiId || ''),
                  submittedByUid: String(data.submittedByUid || ''),
                  submittedByName: String(data.submittedByName || ''),
                  submittedByEmail: String(data.submittedByEmail || ''),
                  status: (data.status || 'pending') as TripUpiRequest['status'],
                  createdAt: timestampToIso(data.createdAt),
                  updatedAt: timestampToIso(data.updatedAt),
                };
              })
              .filter((r) => r.status === 'pending'),
          );
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, `trips/${tripId}/upiRequests`);
        },
      ),
    );
  }

  if (callbacks.onLobbyVisitors) {
    unsubs.push(
      onSnapshot(
        query(collection(db, 'trips', tripId, 'lobbyVisitors'), limit(MAX_SLOTS)),
        (snap) => {
          callbacks.onLobbyVisitors?.(
            snap.docs
              .map((d) => {
                const data = d.data();
                return {
                  memberId: String(data.memberId || d.id),
                  memberName: String(data.memberName || 'Lead'),
                  enteredBy: String(data.enteredBy || data.memberName || 'Lead'),
                  enteredByEmail: String(data.enteredByEmail || ''),
                  lastEnteredAt: timestampToIso(data.lastEnteredAt),
                };
              })
              .sort((a, b) => (b.lastEnteredAt || '').localeCompare(a.lastEnteredAt || '')),
          );
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, `trips/${tripId}/lobbyVisitors`);
        },
      ),
    );
  }

  return () => {
    for (const u of unsubs) u();
  };
}

// =========================================================================
// Hard-Delete Cascade (removes ALL subcollections, lobby doc, & parent trip)
// =========================================================================

export async function deleteCloudTripPermanently(
  tripId: string,
  lobbyCode?: string,
): Promise<void> {
  const db = requireDb();
  const subcollections = [
    'expenses',
    'deposits',
    'settlements',
    'editorProfiles',
    'invites',
    'editRequests',
    'upiRequests',
    'lobbyVisitors',
  ] as const;

  try {
    // 0. Check parent trip doc first; resolve live lobbyCode if caller didn't pass one
    const tripRef = doc(db, 'trips', tripId);
    const tripSnap = await getDoc(tripRef);
    const resolvedLobbyCode = normalizeLobbyCode(
      lobbyCode || (tripSnap.exists() ? String(tripSnap.data().lobbyCode || '') : ''),
    );

    if (!tripSnap.exists()) {
      // Trip doc was already deleted elsewhere — best-effort cleanup of lobby pointer only
      if (resolvedLobbyCode && isValidLobbyCodeFormat(resolvedLobbyCode)) {
        try {
          await deleteDoc(doc(db, 'lobbies', resolvedLobbyCode));
        } catch {
          // Already removed or rotated
        }
      }
      return;
    }

    // 1. Delete all subcollection documents BEFORE deleting parent trip doc
    // (so Firestore Master Gate isTripOwner(tripId) stays valid for every delete!)
    const inviteEmails: string[] = [];
    const refsToDelete: Array<ReturnType<typeof doc>> = [];

    for (const sub of subcollections) {
      let hasMore = true;
      while (hasMore) {
        const snap = await getDocs(query(collection(db, 'trips', tripId, sub), limit(400)));
        if (snap.empty) {
          hasMore = false;
          break;
        }
        for (const d of snap.docs) {
          refsToDelete.push(d.ref);
          if (sub === 'invites') {
            inviteEmails.push(d.id);
          }
        }
        // Delete immediately in bounded batches to keep memory flat
        for (let i = 0; i < refsToDelete.length; i += 400) {
          const batch = writeBatch(db);
          for (const r of refsToDelete.slice(i, i + 400)) {
            batch.delete(r);
          }
          await batch.commit();
        }
        refsToDelete.length = 0;
        hasMore = snap.size === 400;
      }
    }

    // 2. Best-effort cleanup of secondary userInvites inbox pointers.
    // Note: Owner cannot `get` a recipient's userInvites doc, so each delete runs
    // outside the atomic batch so an already-accepted/deleted inbox doc never aborts trip deletion.
    for (const emailLower of inviteEmails) {
      try {
        await deleteDoc(doc(db, 'userInvites', emailLower, 'trips', tripId));
      } catch {
        // Recipient already accepted/declined or doc was removed
      }
    }

    // 3. Best-effort cleanup of lobby lookup doc (kept separate so a rotated/missing
    // lobby doc can never cause resource.data.ownerId to abort deleting /trips/{tripId}).
    if (resolvedLobbyCode && isValidLobbyCodeFormat(resolvedLobbyCode)) {
      try {
        await deleteDoc(doc(db, 'lobbies', resolvedLobbyCode));
      } catch {
        // Lobby doc already rotated or removed
      }
    }

    // 4. Finally delete parent /trips/{tripId}
    await deleteDoc(tripRef);
  } catch (err) {
    throw handleFirestoreError(err, OperationType.DELETE, `trips/${tripId}`);
  }
}
