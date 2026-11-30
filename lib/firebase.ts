import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import { getFirestore, Firestore } from 'firebase/firestore';

// Web app's Firebase configuration (ai-trading-128e0)
export const firebaseConfig = {
  apiKey: "AIzaSyAxbj5IaNDxWRu2fiohvvITEfxw2SNSHEA",
  authDomain: "ai-trading-128e0.firebaseapp.com",
  projectId: "ai-trading-128e0",
  storageBucket: "ai-trading-128e0.firebasestorage.app",
  messagingSenderId: "971109122437",
  appId: "1:971109122437:web:1199163b19a9eb0f4304ec"
};

// Initialize Firebase safely for both SSR/Serverless and Client
let app: FirebaseApp | undefined = undefined;
let db: Firestore | undefined = undefined;

try {
  const existing = getApps().find((a) => a.options?.projectId === firebaseConfig.projectId);
  app = existing || (getApps().length > 0 ? getApp() : initializeApp(firebaseConfig));
  db = getFirestore(app);
} catch (error) {
  console.warn('Firebase initialization notice:', error);
}

export { app, db };
