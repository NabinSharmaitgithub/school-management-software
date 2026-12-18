import { initializeApp, getApps, getApp } from "firebase/app";
import { browserLocalPersistence, getAuth, initializeAuth } from "firebase/auth";
import { getFirestore, initializeFirestore } from "firebase/firestore";

const isBrowser = typeof window !== "undefined";

export const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

const app = isBrowser ? (getApps().length ? getApp() : initializeApp(firebaseConfig)) : null;

export const firebaseApp = app;

// Explicit local persistence: the session survives page reloads and
// browser restarts until the user explicitly signs out. (This is also
// Firebase's browser default; stating it guards against accidental
// in-memory/session-only regressions. The login page's "remember me"
// checkbox can downgrade a single sign-in to session persistence.)
function initAuth() {
  if (!app) return null;
  try {
    return initializeAuth(app, { persistence: browserLocalPersistence });
  } catch {
    // Already initialized (HMR / another module got there first).
    return getAuth(app);
  }
}

export const auth = initAuth();

// ignoreUndefinedProperties: optional fields left undefined (e.g. a mark with
// no practical component) must not make the whole write throw.
function initDb() {
  if (!app) return null;
  try {
    return initializeFirestore(app, { ignoreUndefinedProperties: true });
  } catch {
    // Already initialized (HMR / another module got there first).
    return getFirestore(app);
  }
}

export const db = initDb();
