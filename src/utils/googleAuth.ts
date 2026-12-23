import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import { getFirebaseAuth, waitForAuthPersistence } from '../lib/firebase';

export interface GoogleSessionSnapshot {
  user: User | null;
  ready: boolean;
  isSignedIn: boolean;
}

let authListenerBound = false;
let authReady = false;
const listeners = new Set<(snapshot: GoogleSessionSnapshot) => void>();

function getSnapshot(): GoogleSessionSnapshot {
  const auth = getFirebaseAuth();
  const user = auth?.currentUser ?? null;
  return {
    user,
    ready: authReady,
    isSignedIn: Boolean(user),
  };
}

function notifyListeners(): void {
  const snapshot = getSnapshot();
  for (const cb of listeners) {
    cb(snapshot);
  }
}

function ensureAuthListener(): void {
  const auth = getFirebaseAuth();
  if (!auth || authListenerBound) return;
  authListenerBound = true;

  onAuthStateChanged(auth, () => {
    authReady = true;
    notifyListeners();
  });
}

export function initGoogleAuth(): void {
  ensureAuthListener();
}

export function subscribeGoogleAuthState(
  listener: (snapshot: GoogleSessionSnapshot) => void,
): () => void {
  ensureAuthListener();
  listeners.add(listener);
  listener(getSnapshot());
  return () => {
    listeners.delete(listener);
  };
}

export function getGoogleSessionSnapshot(): GoogleSessionSnapshot {
  ensureAuthListener();
  return getSnapshot();
}

export function formatGoogleAuthError(err: unknown): string {
  if (!err || typeof err !== 'object') {
    return 'Could not sign in with Google. Please try again.';
  }
  const code = 'code' in err ? String((err as { code?: unknown }).code) : '';
  if (code === 'auth/popup-closed-by-user') {
    return 'Google sign-in popup was closed before finishing.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Sign-in popup was blocked by your browser. Allow popups for this site and try again.';
  }
  if (code === 'auth/cancelled-popup-request') {
    return 'Another sign-in popup is already open.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This domain is not authorized yet in Firebase Authentication -> Settings -> Authorized domains.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while signing in. Check your connection and try again.';
  }
  return err instanceof Error && err.message
    ? err.message
    : 'Google sign-in failed. Please try again.';
}

/**
 * Basic Firebase Google Sign-In with ZERO Google Sheets / Drive scopes.
 * Uses browserLocalPersistence so users remain signed in across refreshes
 * and tabs until they explicitly click Sign Out.
 */
export async function googleSignIn(): Promise<{ user: User }> {
  ensureAuthListener();
  const auth = getFirebaseAuth();
  if (!auth) {
    throw new Error('Google sign-in is only available in a browser.');
  }
  await waitForAuthPersistence();

  if (auth.currentUser) {
    return { user: auth.currentUser };
  }

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(auth, provider);
  authReady = true;
  notifyListeners();
  return { user: result.user };
}

export async function googleSignOut(): Promise<void> {
  const auth = getFirebaseAuth();
  if (auth) {
    await auth.signOut();
  }
  notifyListeners();
}
