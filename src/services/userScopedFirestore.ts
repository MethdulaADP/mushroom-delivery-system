import { collection, doc, CollectionReference, DocumentReference } from 'firebase/firestore';
import { db } from '../config/firebase';

export function requireUserId(userId: string): string {
  if (!userId || !userId.trim()) {
    throw new Error('Missing userId. Please sign in again.');
  }
  return userId;
}

export function userCollection<T = unknown>(userId: string, subcollection: string): CollectionReference<T> {
  const uid = requireUserId(userId);
  return collection(db, 'users', uid, subcollection) as CollectionReference<T>;
}

export function userDoc<T = unknown>(
  userId: string,
  subcollection: string,
  docId: string
): DocumentReference<T> {
  const uid = requireUserId(userId);
  return doc(db, 'users', uid, subcollection, docId) as DocumentReference<T>;
}
