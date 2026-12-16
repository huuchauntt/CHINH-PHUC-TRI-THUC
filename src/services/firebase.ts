import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, signInAnonymously } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';

// Use import.meta.glob to optionally load the config file without breaking the build if it's missing

// This is useful for Vercel/Production where we use environment variables instead
const configs = import.meta.glob('/firebase-applet-config.json', { eager: true });
const firebaseConfig: any = (configs['/firebase-applet-config.json'] as any)?.default || {};

const apiKey = import.meta.env.VITE_FIREBASE_API_KEY || firebaseConfig.apiKey;
const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID || firebaseConfig.projectId;

const finalConfig = {
  apiKey: apiKey || 'AIzaSyDummyKeyForVercelDemoModeOnly',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || firebaseConfig.authDomain || 'demo-app.firebaseapp.com',
  projectId: projectId || 'demo-app',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || firebaseConfig.storageBucket || 'demo-app.appspot.com',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || firebaseConfig.messagingSenderId || '123456789012',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || firebaseConfig.appId || '1:123456789012:web:1234567890abcdef',
  firestoreDatabaseId: import.meta.env.VITE_FIRESTORE_DATABASE_ID || firebaseConfig.firestoreDatabaseId || '(default)'
};

let app: any;
try {
  app = initializeApp(finalConfig);
} catch (error) {
  console.warn("Firebase initializeApp warning, falling back to safe init:", error);
  app = initializeApp({
    apiKey: 'AIzaSyDummyKeyForVercelDemoModeOnly',
    projectId: 'demo-app'
  }, 'fallback-app');
}

export const db = getFirestore(app, finalConfig.firestoreDatabaseId || '(default)');
export const auth = getAuth(app);
export const storage = getStorage(app);

export const signInWithGoogle = async () => {
  const provider = new GoogleAuthProvider();
  try {
    const result = await signInWithPopup(auth, provider);
    return result.user;
  } catch (error) {
    console.error("Error signing in with Google", error);
    throw error;
  }
};

export const logOut = async () => {
  try {
    await signOut(auth);
  } catch (error) {
    console.error("Error signing out", error);
    throw error;
  }
};

export const ensureAnonymousAuth = async () => {
  if (!auth.currentUser) {
    try {
      const userCred = await signInAnonymously(auth);
      return userCred.user;
    } catch (error) {
      console.warn("Direct unauthenticated mode active:", error);
      return null;
    }
  }
  return auth.currentUser;
};

