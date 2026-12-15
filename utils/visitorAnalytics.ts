import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';

const BOOTSTRAPPED_ADMIN_EMAILS = ['lashyn.aleksandr@gmail.com'];
const SESSION_LOGGED_UID_KEY = 'agro_visitor_logged_uid_v1';

export interface VisitorRecord {
  uid: string;
  email: string;
  displayName?: string;
  photoURL?: string;
  firstVisitAt: Date | null;
  lastVisitAt: Date | null;
  visitCount: number;
}

export function isBootstrappedAdmin(user: User | null): boolean {
  if (!user || !user.emailVerified || !user.email) return false;
  return BOOTSTRAPPED_ADMIN_EMAILS.includes(user.email.trim().toLowerCase());
}

export async function checkIsAdminUser(user: User | null): Promise<boolean> {
  if (!user || !user.emailVerified) return false;
  if (isBootstrappedAdmin(user)) return true;
  if (!db) return false;
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export function isGoogleAuthenticatedUser(user: User | null): boolean {
  if (!user) return false;
  if (user.isAnonymous) return false;
  if (!user.providerData || user.providerData.length === 0) return false;
  return user.providerData.some((provider) => provider.providerId === 'google.com');
}

export function clearSessionVisitorFlag(): void {
  try {
    sessionStorage.removeItem(SESSION_LOGGED_UID_KEY);
  } catch {
    // ignore storage errors
  }
}

function toSafeDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Timestamp) return value.toDate();
  if (typeof (value as { toDate?: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate();
  }
  return null;
}

export async function recordUniqueUserVisit(user: User): Promise<boolean> {
  if (!db || !user.uid || !user.email || !user.emailVerified) {
    return false;
  }

  try {
    if (sessionStorage.getItem(SESSION_LOGGED_UID_KEY) === user.uid) {
      return false;
    }
  } catch {
    // ignore sessionStorage read errors
  }

  const path = `visitors/${user.uid}`;
  const visitorRef = doc(db, 'visitors', user.uid);
  const cleanDisplayName =
    typeof user.displayName === 'string' && user.displayName.trim().length > 0
      ? user.displayName.trim().slice(0, 120)
      : null;
  const cleanPhotoURL =
    typeof user.photoURL === 'string' && user.photoURL.trim().length > 0
      ? user.photoURL.trim().slice(0, 1024)
      : null;

  let exists = false;
  try {
    const existingSnap = await getDoc(visitorRef);
    exists = existingSnap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!exists) {
    const payload: Record<string, unknown> = {
      uid: user.uid,
      email: user.email.slice(0, 200),
      firstVisitAt: serverTimestamp(),
      lastVisitAt: serverTimestamp(),
      visitCount: 1,
    };
    if (cleanDisplayName) payload.displayName = cleanDisplayName;
    if (cleanPhotoURL) payload.photoURL = cleanPhotoURL;

    try {
      await setDoc(visitorRef, payload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  } else {
    const patch: Record<string, unknown> = {
      email: user.email.slice(0, 200),
      lastVisitAt: serverTimestamp(),
      visitCount: increment(1),
    };
    if (cleanDisplayName) patch.displayName = cleanDisplayName;
    if (cleanPhotoURL) patch.photoURL = cleanPhotoURL;

    try {
      await updateDoc(visitorRef, patch);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  try {
    sessionStorage.setItem(SESSION_LOGGED_UID_KEY, user.uid);
  } catch {
    // ignore sessionStorage write errors
  }

  return true;
}

export async function fetchUniqueVisitorsCount(): Promise<number> {
  if (!db) return 0;
  try {
    const snapshot = await getCountFromServer(collection(db, 'visitors'));
    return snapshot.data().count;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'visitors');
  }
}

export async function fetchRecentVisitors(maxItems = 50): Promise<VisitorRecord[]> {
  if (!db) return [];
  try {
    const q = query(
      collection(db, 'visitors'),
      orderBy('lastVisitAt', 'desc'),
      limit(Math.min(Math.max(1, maxItems), 100))
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const data = docSnap.data();
      return {
        uid: typeof data.uid === 'string' ? data.uid : docSnap.id,
        email: typeof data.email === 'string' ? data.email : '',
        displayName: typeof data.displayName === 'string' ? data.displayName : undefined,
        photoURL: typeof data.photoURL === 'string' ? data.photoURL : undefined,
        firstVisitAt: toSafeDate(data.firstVisitAt),
        lastVisitAt: toSafeDate(data.lastVisitAt),
        visitCount: typeof data.visitCount === 'number' ? data.visitCount : 1,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'visitors');
  }
}
