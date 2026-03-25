import React, { createContext, useState, useEffect, useContext, useRef } from 'react';
import { User as FirebaseUser } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { AuthService } from '../services/AuthService';
import { db } from '../config/firebase';
import { User } from '../types';
import { ReturnAllocationMigrationService } from '../services/ReturnAllocationMigrationService';

interface AuthContextType {
  user: FirebaseUser | null;
  userData: User | null;
  subscriptionActive: boolean;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [userData, setUserData] = useState<User | null>(null);
  const [subscriptionActive, setSubscriptionActive] = useState(false);
  const [loading, setLoading] = useState(true);

  const expiryTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearExpiryTimeout = () => {
    if (expiryTimeoutRef.current) {
      clearTimeout(expiryTimeoutRef.current);
      expiryTimeoutRef.current = null;
    }
  };

  const applySubscriptionFromUserData = (data: User | null) => {
    clearExpiryTimeout();

    if (!data) {
      setSubscriptionActive(false);
      return;
    }

    if (data.role === 'admin') {
      setSubscriptionActive(true);
      return;
    }

    const activeNow = AuthService.isSubscriptionActive(data);
    setSubscriptionActive(activeNow);

    // If currently active and an expiry exists, schedule a re-check at expiry.
    // This prevents a bypass where the app stays open past expiry (no Firestore change event).
    if (activeNow && data.subscriptionExpiry) {
      const msUntilExpiry = data.subscriptionExpiry.getTime() - Date.now();
      if (msUntilExpiry > 0) {
        // Add a small buffer to avoid edge millisecond races.
        const delay = msUntilExpiry + 1000;
        expiryTimeoutRef.current = setTimeout(() => {
          setSubscriptionActive(false);
        }, delay);
      }
    }
  };

  useEffect(() => {
    let unsubscribeUserDoc: (() => void) | null = null;

    // Listen to auth state changes
    const unsubscribe = AuthService.onAuthStateChange(async (firebaseUser) => {
      // IMPORTANT: avoid UI flicker during login by holding the app in a loading
      // state until we have evaluated the user's subscription from Firestore.
      setLoading(true);

      if (unsubscribeUserDoc) {
        unsubscribeUserDoc();
        unsubscribeUserDoc = null;
      }

      clearExpiryTimeout();

      setUser(firebaseUser);
      
      if (firebaseUser) {
        try {
          const data = await AuthService.ensureUserData(firebaseUser);

          // One-time migration: attach FIFO batch allocations to historical deliveries
          // and aggregate delivered/returned qty on farmer purchase items.
          try {
            await ReturnAllocationMigrationService.ensureMigrated(firebaseUser.uid);
          } catch (migrationError) {
            console.error('Return allocation migration failed:', migrationError);
          }

          setUserData(data);
          applySubscriptionFromUserData(data);

          // Keep userData/subscriptionActive in sync with Firestore.
          unsubscribeUserDoc = onSnapshot(
            doc(db, 'users', firebaseUser.uid),
            (snap) => {
              if (!snap.exists()) {
                setUserData(null);
                applySubscriptionFromUserData(null);
                return;
              }
              const next = AuthService.parseUserDoc(snap.id, snap.data());
              setUserData(next);
              applySubscriptionFromUserData(next);
            },
            (error) => {
              // Don't crash the app; last known userData remains.
              console.error('Error subscribing to user data:', error);
            }
          );
        } catch (error) {
          console.error('Error loading user data:', error);
        }
      } else {
        setUserData(null);
        applySubscriptionFromUserData(null);
      }

      setLoading(false);
    });

    return () => {
      if (unsubscribeUserDoc) {
        unsubscribeUserDoc();
        unsubscribeUserDoc = null;
      }
      clearExpiryTimeout();
      unsubscribe();
    };
  }, []);

  const signIn = async (email: string, password: string) => {
    setLoading(true);
    try {
      const firebaseUser = await AuthService.signIn(email, password);
      const data = await AuthService.ensureUserData(firebaseUser);

      setUser(firebaseUser);
      setUserData(data);
      applySubscriptionFromUserData(data);
    } finally {
      setLoading(false);
    }
  };

  const signOut = async () => {
    setLoading(true);
    try {
      await AuthService.signOut();
      setUser(null);
      setUserData(null);
      applySubscriptionFromUserData(null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthContext.Provider value={{ user, userData, subscriptionActive, loading, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
