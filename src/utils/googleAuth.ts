import { FirebaseApp, getApps, initializeApp } from 'firebase/app';
import {
  Auth,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const GOOGLE_WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
] as const;

export interface GoogleSessionSnapshot {
  user: User | null;
  accessToken: string | null;
  hasToken: boolean;
}

let firebaseApp: FirebaseApp | null = null;
let firebaseAuth: Auth | null = null;
let googleProvider: GoogleAuthProvider | null = null;
let isSigningIn = false;
// Strictly in-memory OAuth access token cache (never persisted to localStorage/sessionStorage).
let cachedAccessToken: string | null = null;
let authListenerBound = false;
const listeners = new Set<(snapshot: GoogleSessionSnapshot) => void>();

function isBrowser(): boolean {
  return typeof window !== 'undefined' && typeof document !== 'undefined';
}

function getSnapshot(): GoogleSessionSnapshot {
  const user = firebaseAuth?.currentUser ?? null;
  return {
    user,
    accessToken: cachedAccessToken,
    hasToken: Boolean(cachedAccessToken),
  };
}

function notifyListeners(): void {
  const snapshot = getSnapshot();
  for (const cb of listeners) {
    cb(snapshot);
  }
}

function ensureAuthInitialized(): {
  auth: Auth;
  provider: GoogleAuthProvider;
} | null {
  if (!isBrowser()) return null;

  if (!firebaseApp) {
    const existing = getApps();
    firebaseApp = existing.length > 0 ? existing[0] : initializeApp(firebaseConfig);
  }

  if (!firebaseAuth) {
    firebaseAuth = getAuth(firebaseApp);
  }

  if (!googleProvider) {
    googleProvider = new GoogleAuthProvider();
    for (const scope of GOOGLE_WORKSPACE_SCOPES) {
      googleProvider.addScope(scope);
    }
    googleProvider.setCustomParameters({
      prompt: 'select_account',
      include_granted_scopes: 'true',
    });
  }

  if (!authListenerBound && firebaseAuth) {
    authListenerBound = true;
    onAuthStateChanged(firebaseAuth, (user) => {
      if (!user) {
        cachedAccessToken = null;
      } else if (!cachedAccessToken && !isSigningIn) {
        cachedAccessToken = null;
      }
      notifyListeners();
    });
  }

  return { auth: firebaseAuth, provider: googleProvider };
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
  return cachedAccessToken;
}

export function clearAccessToken(): void {
  cachedAccessToken = null;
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
  const ctx = ensureAuthInitialized();
  if (!ctx) {
    throw new Error('Google sign-in is only available in a browser session.');
  }

  try {
    isSigningIn = true;
    const result = await signInWithPopup(ctx.auth, ctx.provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error(
        'Google sign-in succeeded, but Sheets & Drive permissions were not granted. Please accept the permissions prompt to continue.',
      );
    }
    cachedAccessToken = credential.accessToken;
    notifyListeners();
    return { user: result.user, accessToken: credential.accessToken };
  } finally {
    isSigningIn = false;
  }
}

export async function googleSignOut(): Promise<void> {
  const ctx = ensureAuthInitialized();
  cachedAccessToken = null;
  if (ctx) {
    await ctx.auth.signOut();
  }
  notifyListeners();
}
