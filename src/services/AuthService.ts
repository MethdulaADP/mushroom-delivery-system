import { 
  signInWithEmailAndPassword, 
  signOut as firebaseSignOut,
  onAuthStateChanged,
  User as FirebaseUser
} from 'firebase/auth';
import { doc, getDoc, setDoc, Timestamp } from 'firebase/firestore';
import { auth, db } from '../config/firebase';
import { User } from '../types';

export class AuthService {
  static parseUserDoc(userId: string, data: any): User {
    const fallbackNow = new Date();

    const subscriptionExpiry = data?.subscriptionExpiry?.toDate
      ? data.subscriptionExpiry.toDate()
      : null;

    const createdAt = data?.createdAt?.toDate ? data.createdAt.toDate() : fallbackNow;

    return {
      id: userId,
      email: data?.email,
      name: data?.name,
      phone: data?.phone,
      businessName: data?.businessName,
      subscriptionExpiry,
      deviceId: data?.deviceId,
      role: data?.role || 'user',
      createdAt,
    } as User;
  }

  /**
   * Sign in with email and password
   */
  static async signIn(email: string, password: string): Promise<FirebaseUser> {
    try {
      const userCredential = await signInWithEmailAndPassword(auth, email, password);
      return userCredential.user;
    } catch (error: any) {
      throw new Error(error.message || 'Login failed');
    }
  }

  /**
   * Sign out the current user
   */
  static async signOut(): Promise<void> {
    try {
      await firebaseSignOut(auth);
    } catch (error: any) {
      throw new Error(error.message || 'Logout failed');
    }
  }

  /**
   * Get current user data from Firestore
   */
  static async getUserData(userId: string): Promise<User | null> {
    try {
      console.log('Fetching user data for UID:', userId);
      const userDoc = await getDoc(doc(db, 'users', userId));
      console.log('Document exists:', userDoc.exists());
      
      if (userDoc.exists()) {
        const data = userDoc.data();
        console.log('User data:', data);
        return AuthService.parseUserDoc(userDoc.id, data);
      }
      console.log('No document found for user');
      return null;
    } catch (error: any) {
      console.error('Error fetching user data:', error);
      throw new Error(error.message || 'Failed to get user data');
    }
  }

  /**
   * Ensure a Firestore user profile exists for the signed-in Firebase user.
   * This prevents "User data not found" for fresh test accounts.
   */
  static async ensureUserData(firebaseUser: FirebaseUser): Promise<User> {
    const existing = await AuthService.getUserData(firebaseUser.uid);
    if (existing) return existing;

    const email = firebaseUser.email || '';
    const name = firebaseUser.displayName || (email ? email.split('@')[0] : 'User');

    // Create a basic profile for brand-new accounts.
    // Some Firestore rules block setting privileged fields (like role),
    // so we try a safe write first and fall back to minimal fields.
    try {
      await setDoc(
        doc(db, 'users', firebaseUser.uid),
        {
          email,
          name,
          phone: '',
          businessName: '',
          role: 'user',
          // New users start LOCKED until admin sets subscriptionExpiry.
          subscriptionExpiry: null,
          createdAt: Timestamp.now(),
        },
        { merge: true }
      );
    } catch (error) {
      console.warn('Failed to create full user profile, retrying minimal profile:', error);
      await setDoc(
        doc(db, 'users', firebaseUser.uid),
        {
          email,
          name,
          createdAt: Timestamp.now(),
          subscriptionExpiry: null,
        },
        { merge: true }
      );
    }

    const created = await AuthService.getUserData(firebaseUser.uid);
    if (!created) {
      throw new Error('Failed to create user data');
    }
    return created;
  }

  /**
   * Check if subscription is active
   */
  static isSubscriptionActive(user: User): boolean {
    const now = new Date();
    if (!user.subscriptionExpiry) return false;
    return user.subscriptionExpiry > now;
  }

  /**
   * Listen to auth state changes
   */
  static onAuthStateChange(callback: (user: FirebaseUser | null) => void) {
    return onAuthStateChanged(auth, callback);
  }
}
