import { FirebaseApp, getApps, initializeApp } from 'firebase/app';
import {
  Auth,
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const GOOGLE_WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
] as const;

const TOKEN_STORAGE_KEY = 'tripledger_google_oauth_token_v1';
const DEFAULT_TOKEN_TTL_MS = 55 * 60 * 1000; // 55m conservative buffer for Google's 60m access tokens
const TOKEN_EXPIRY_SAFETY_MS = 60 * 1000;

interface StoredOAuthToken {
  accessToken: string;
  expiresAt: number;
  email?: string;
}

export interface GoogleSessionSnapshot {
  user: User | null;
  accessToken: string | null;
  hasToken: boolean;
}

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GisTokenClient {
  requestAccessToken: (overrideConfig?: {
    prompt?: string;
    login_hint?: string;
  }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (resp: GisTokenResponse) => void;
            error_callback?: (err: { type?: string; message?: string }) => void;
          }) => GisTokenClient;
          revoke?: (token: string, done?: () => void) => void;
        };
      };
    };
  }
}

let firebaseApp: FirebaseApp | null = null;
let firebaseAuth: Auth | null = null;
let persistencePromise: Promise<void> | null = null;
let isSigningIn = false;
let cachedAccessToken: string | null = null;
let cachedExpiresAt = 0;
let cachedTokenEmail: string | undefined;
let authListenerBound = false;
let tokenHydrated = false;
let expiryTimerId: number | null = null;
let gisLoadPromise: Promise<boolean> | null = null;

const listeners = new Set<(snapshot: GoogleSessionSnapshot) => void>();

function isBrowser(): boolean {
  return typeof window !== 'undefined' && typeof document !== 'undefined';
}

function readStoredToken(): StoredOAuthToken | null {
  if (!isBrowser()) return null;
  try {
    const raw = window.localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredOAuthToken>;
    if (
      typeof parsed.accessToken !== 'string' ||
      !parsed.accessToken ||
      typeof parsed.expiresAt !== 'number' ||
      !Number.isFinite(parsed.expiresAt)
    ) {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
      return null;
    }
    if (parsed.expiresAt <= Date.now() + TOKEN_EXPIRY_SAFETY_MS) {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
      return null;
    }
    return {
      accessToken: parsed.accessToken,
      expiresAt: parsed.expiresAt,
      email: typeof parsed.email === 'string' ? parsed.email : undefined,
    };
  } catch {
    return null;
  }
}

function writeStoredToken(token: string, expiresAt: number, email?: string): void {
  if (!isBrowser()) return;
  try {
    const payload: StoredOAuthToken = { accessToken: token, expiresAt, email };
    window.localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota/privacy mode failures; in-memory token still works
  }
}

function removeStoredToken(): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

function scheduleExpiryCheck(): void {
  if (!isBrowser()) return;
  if (expiryTimerId !== null) {
    window.clearTimeout(expiryTimerId);
    expiryTimerId = null;
  }
  if (!cachedAccessToken || !cachedExpiresAt) return;
  const remaining = cachedExpiresAt - Date.now() - TOKEN_EXPIRY_SAFETY_MS;
  if (remaining <= 0) {
    cachedAccessToken = null;
    cachedExpiresAt = 0;
    removeStoredToken();
    return;
  }
  // Cap timeout to 24h to stay within 32-bit timer range
  expiryTimerId = window.setTimeout(
    () => {
      expiryTimerId = null;
      if (cachedExpiresAt <= Date.now() + TOKEN_EXPIRY_SAFETY_MS) {
        cachedAccessToken = null;
        cachedExpiresAt = 0;
        removeStoredToken();
        notifyListeners();
      } else {
        scheduleExpiryCheck();
      }
    },
    Math.min(remaining, 24 * 60 * 60 * 1000),
  );
}

function hydrateTokenFromStorage(): void {
  if (tokenHydrated || !isBrowser()) return;
  tokenHydrated = true;
  const stored = readStoredToken();
  if (stored) {
    cachedAccessToken = stored.accessToken;
    cachedExpiresAt = stored.expiresAt;
    cachedTokenEmail = stored.email;
    scheduleExpiryCheck();
  }
}

function setCachedToken(token: string, ttlMs: number, email?: string): void {
  const expiresAt = Date.now() + Math.max(60 * 1000, ttlMs);
  cachedAccessToken = token;
  cachedExpiresAt = expiresAt;
  cachedTokenEmail = email;
  tokenHydrated = true;
  writeStoredToken(token, expiresAt, email);
  scheduleExpiryCheck();
}

function getValidCachedToken(): string | null {
  hydrateTokenFromStorage();
  if (!cachedAccessToken) return null;
  if (cachedExpiresAt > 0 && cachedExpiresAt <= Date.now() + TOKEN_EXPIRY_SAFETY_MS) {
    cachedAccessToken = null;
    cachedExpiresAt = 0;
    removeStoredToken();
    return null;
  }
  return cachedAccessToken;
}

function getSnapshot(): GoogleSessionSnapshot {
  const token = getValidCachedToken();
  const user = firebaseAuth?.currentUser ?? null;
  return {
    user,
    accessToken: token,
    hasToken: Boolean(token),
  };
}

function notifyListeners(): void {
  const snapshot = getSnapshot();
  for (const cb of listeners) {
    cb(snapshot);
  }
}

function createGoogleProvider(opts?: { loginHint?: string; selectAccount?: boolean }): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of GOOGLE_WORKSPACE_SCOPES) {
    provider.addScope(scope);
  }
  const params: Record<string, string> = {
    include_granted_scopes: 'true',
  };
  if (opts?.loginHint) {
    params.login_hint = opts.loginHint;
  }
  if (opts?.selectAccount) {
    params.prompt = 'select_account';
  }
  provider.setCustomParameters(params);
  return provider;
}

function ensureAuthInitialized(): Auth | null {
  if (!isBrowser()) return null;

  hydrateTokenFromStorage();

  if (!firebaseApp) {
    const existing = getApps();
    firebaseApp = existing.length > 0 ? existing[0] : initializeApp(firebaseConfig);
  }

  if (!firebaseAuth) {
    firebaseAuth = getAuth(firebaseApp);
    // Explicitly persist Firebase Auth across browser restarts until explicit sign-out
    persistencePromise = setPersistence(firebaseAuth, browserLocalPersistence).catch(() => {
      // Non-fatal fallback if browser blocks local persistence
    });
  }

  if (!authListenerBound && firebaseAuth) {
    authListenerBound = true;
    onAuthStateChanged(firebaseAuth, (user) => {
      if (!user) {
        // User explicitly signed out or session was cleared — wipe stored OAuth token
        if (!isSigningIn) {
          cachedAccessToken = null;
          cachedExpiresAt = 0;
          cachedTokenEmail = undefined;
          removeStoredToken();
          if (expiryTimerId !== null) {
            window.clearTimeout(expiryTimerId);
            expiryTimerId = null;
          }
        }
      } else if (cachedTokenEmail && user.email && cachedTokenEmail !== user.email) {
        // Different Google account signed in — never reuse previous account's token
        cachedAccessToken = null;
        cachedExpiresAt = 0;
        cachedTokenEmail = undefined;
        removeStoredToken();
      }
      notifyListeners();
    });
  }

  return firebaseAuth;
}

function loadGisScript(): Promise<boolean> {
  if (!isBrowser()) return Promise.resolve(false);
  if (window.google?.accounts?.oauth2) return Promise.resolve(true);
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]',
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.google?.accounts?.oauth2)), {
        once: true,
      });
      existing.addEventListener('error', () => resolve(false), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(Boolean(window.google?.accounts?.oauth2));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
  return gisLoadPromise;
}

async function requestGisAccessToken(
  loginHint: string,
  timeoutMs = 12000,
): Promise<{ accessToken: string; expiresInMs: number } | null> {
  const clientId = (firebaseConfig as { oAuthClientId?: string }).oAuthClientId;
  if (!clientId) return null;
  const loaded = await loadGisScript();
  if (!loaded || !window.google?.accounts?.oauth2) return null;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: { accessToken: string; expiresInMs: number } | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(val);
    };
    const timer = window.setTimeout(() => finish(null), timeoutMs);

    try {
      const client = window.google!.accounts!.oauth2!.initTokenClient({
        client_id: clientId,
        scope: GOOGLE_WORKSPACE_SCOPES.join(' '),
        callback: (resp) => {
          if (resp.error || !resp.access_token) {
            finish(null);
            return;
          }
          const expiresInSec =
            typeof resp.expires_in === 'number' && Number.isFinite(resp.expires_in)
              ? resp.expires_in
              : 3500;
          finish({
            accessToken: resp.access_token,
            expiresInMs: Math.max(60, expiresInSec - 120) * 1000,
          });
        },
        error_callback: () => finish(null),
      });
      client.requestAccessToken({ prompt: '', login_hint: loginHint });
    } catch {
      finish(null);
    }
  });
}

export function initGoogleAuth(): void {
  ensureAuthInitialized();
}

export function subscribeGoogleAuthState(
  listener: (snapshot: GoogleSessionSnapshot) => void,
): () => void {
  ensureAuthInitialized();
  listeners.add(listener);
  listener(getSnapshot());
  return () => {
    listeners.delete(listener);
  };
}

export function getGoogleSessionSnapshot(): GoogleSessionSnapshot {
  ensureAuthInitialized();
  return getSnapshot();
}

export function getAccessToken(): string | null {
  ensureAuthInitialized();
  return getValidCachedToken();
}

export function clearAccessToken(): void {
  cachedAccessToken = null;
  cachedExpiresAt = 0;
  removeStoredToken();
  if (expiryTimerId !== null && isBrowser()) {
    window.clearTimeout(expiryTimerId);
    expiryTimerId = null;
  }
  notifyListeners();
}

export function formatGoogleAuthError(err: unknown): string {
  if (!err || typeof err !== 'object') {
    return 'Could not connect your Google account. Please try again.';
  }
  const code = 'code' in err ? String((err as { code?: unknown }).code) : '';
  if (code === 'auth/popup-closed-by-user') {
    return 'Google sign-in popup was closed before completing.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Sign-in popup was blocked by the browser. Please allow popups for this site and retry.';
  }
  if (code === 'auth/cancelled-popup-request') {
    return 'Another sign-in popup is already open.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This domain is not yet authorized in Firebase Authentication settings. Add this hostname under Firebase Console -> Authentication -> Settings -> Authorized domains.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while connecting to Google. Check your internet connection and retry.';
  }
  return err instanceof Error && err.message
    ? err.message
    : 'Google sign-in failed. Please try again.';
}

export async function googleSignIn(): Promise<{
  user: User;
  accessToken: string;
}> {
  const auth = ensureAuthInitialized();
  if (!auth) {
    throw new Error('Google sign-in is only available in a browser session.');
  }

  if (persistencePromise) {
    await persistencePromise;
  }

  // If the user is already remembered by Firebase and still has a valid persisted token, reuse it immediately
  const existingUser = auth.currentUser;
  const existingToken = getValidCachedToken();
  if (existingUser && existingToken) {
    return { user: existingUser, accessToken: existingToken };
  }

  // If the user is already signed in to Firebase, try a silent GIS token refresh first (no account picker)
  if (existingUser?.email) {
    const refreshed = await requestGisAccessToken(existingUser.email);
    if (refreshed) {
      setCachedToken(refreshed.accessToken, refreshed.expiresInMs, existingUser.email);
      notifyListeners();
      return { user: existingUser, accessToken: refreshed.accessToken };
    }
  }

  try {
    isSigningIn = true;
    const provider = existingUser?.email
      ? createGoogleProvider({ loginHint: existingUser.email })
      : createGoogleProvider({ selectAccount: true });
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error(
        'Google sign-in succeeded, but Sheets & Drive permissions were not granted. Please accept the permissions prompt to continue.',
      );
    }
    setCachedToken(
      credential.accessToken,
      DEFAULT_TOKEN_TTL_MS,
      result.user.email ?? undefined,
    );
    notifyListeners();
    return { user: result.user, accessToken: credential.accessToken };
  } finally {
    isSigningIn = false;
  }
}

export async function googleSignOut(): Promise<void> {
  const auth = ensureAuthInitialized();
  const tokenToRevoke = cachedAccessToken;
  cachedAccessToken = null;
  cachedExpiresAt = 0;
  cachedTokenEmail = undefined;
  removeStoredToken();
  if (expiryTimerId !== null && isBrowser()) {
    window.clearTimeout(expiryTimerId);
    expiryTimerId = null;
  }
  if (tokenToRevoke && isBrowser()) {
    try {
      window.google?.accounts?.oauth2?.revoke?.(tokenToRevoke, () => {});
    } catch {
      // Non-fatal
    }
  }
  if (auth) {
    await auth.signOut();
  }
  notifyListeners();
}
