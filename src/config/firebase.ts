import { initializeApp } from 'firebase/app';
import {
  getAuth,
  initializeAuth,
  type Auth,
  getReactNativePersistence,
} from 'firebase/auth';
import { getFirestore, initializeFirestore } from 'firebase/firestore';
import { Platform } from 'react-native';
import ReactNativeAsyncStorage from '@react-native-async-storage/async-storage';

// Firebase project configuration
const firebaseConfig = {
  apiKey: "AIzaSyBNHyFKr089R-AvPBSiCrT5Lzr98nPHtnE",
  authDomain: "mushroom-delivery-app.firebaseapp.com",
  projectId: "mushroom-delivery-app",
  storageBucket: "mushroom-delivery-app.firebasestorage.app",
  messagingSenderId: "189343727928",
  appId: "1:189343727928:web:80ea6cbca149c725bb01cd"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Initialize Firebase services
let auth: Auth;

if (Platform.OS === 'web') {
  auth = getAuth(app);
} else {
  try {
    auth = initializeAuth(app, {
      persistence: getReactNativePersistence(ReactNativeAsyncStorage),
    });
  } catch (_error) {
    // Hot reload / duplicate init can throw; fall back to the already-created auth instance.
    auth = getAuth(app);
  }
}

export { auth };
// Firestore Web SDK needs long-polling in React Native / Expo Go environments.
// Without this, Firestore often fails to connect and acts like the client is offline.
export const db =
  Platform.OS === 'web'
    ? getFirestore(app)
    : initializeFirestore(app, {
        experimentalForceLongPolling: true,
        // Silently ignores undefined field values instead of throwing.
        // Prevents crashes when new app fields don't exist in older documents.
        ignoreUndefinedProperties: true,
        // ── Offline persistence note ─────────────────────────────────────────
        // The Firebase JS SDK (not react-native-firebase) does not support
        // IndexedDB-based persistence out of the box in React Native / Expo.
        // Cross-session caching for the dashboard is handled by
        // DashboardCacheService (AsyncStorage) which is more efficient because
        // it stores computed aggregates instead of raw Firestore documents.
      });

export default app;
