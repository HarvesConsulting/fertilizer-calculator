/// <reference types="vite/client" />
import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
  type Auth,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, type Firestore } from 'firebase/firestore';

interface FirebaseAppletConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  firestoreDatabaseId?: string;
}

// Optional local fallback (present in AI Studio, gitignored on GitHub/Vercel)
const localConfigModules = import.meta.glob('./firebase-applet-config.json', { eager: true });
const localConfig = (
  localConfigModules['./firebase-applet-config.json'] as
    | { default?: Partial<FirebaseAppletConfig> }
    | undefined
)?.default;

const projectId = (
  localConfig?.projectId ||
  import.meta.env.VITE_FIREBASE_PROJECT_ID ||
  ''
).trim();

const envDatabaseId = (
  import.meta.env.VITE_FIREBASE_DATABASE_ID ||
  import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID ||
  ''
).trim();

const resolvedDatabaseId = (
  localConfig?.firestoreDatabaseId ||
  (envDatabaseId && envDatabaseId !== projectId ? envDatabaseId : '') ||
  '(default)'
).trim();

if (!localConfig?.firestoreDatabaseId && envDatabaseId && envDatabaseId === projectId) {
  console.warn(
    'VITE_FIREBASE_DATABASE_ID matches projectId; please set it to your Firestore database ID (firestoreDatabaseId), not projectId.'
  );
}

const firebaseConfig: FirebaseAppletConfig = {
  apiKey: (localConfig?.apiKey || import.meta.env.VITE_FIREBASE_API_KEY || '').trim(),
  authDomain: (localConfig?.authDomain || import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '').trim(),
  projectId,
  storageBucket: (localConfig?.storageBucket || import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '').trim(),
  messagingSenderId: (localConfig?.messagingSenderId || import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim(),
  appId: (localConfig?.appId || import.meta.env.VITE_FIREBASE_APP_ID || '').trim(),
  firestoreDatabaseId: resolvedDatabaseId,
};

export const IS_FIREBASE_CONFIGURED = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);

let appInstance: FirebaseApp | null = null;
let dbInstance: Firestore | null = null;
let authInstance: Auth | null = null;
let initError: string | null = null;

if (IS_FIREBASE_CONFIGURED) {
  try {
    appInstance = initializeApp(firebaseConfig);
    dbInstance =
      firebaseConfig.firestoreDatabaseId && firebaseConfig.firestoreDatabaseId !== '(default)'
        ? getFirestore(appInstance, firebaseConfig.firestoreDatabaseId)
        : getFirestore(appInstance);
    authInstance = getAuth(appInstance);
    void setPersistence(authInstance, browserLocalPersistence).catch(() => {
      // Keep Firebase default persistence if browser storage is restricted
    });
  } catch (err) {
    initError = err instanceof Error ? err.message : String(err);
    console.error('Firebase initialization failed (app will continue in local mode):', initError);
    appInstance = null;
    dbInstance = null;
    authInstance = null;
  }
} else {
  initError = 'missing-firebase-config';
}

export const db: Firestore | null = dbInstance;
export const auth: Auth | null = authInstance;
export const IS_FIREBASE_READY = Boolean(dbInstance && authInstance);
export const FIREBASE_INIT_ERROR: string | null = initError;
export const googleProvider = new GoogleAuthProvider();

export function createGoogleAuthProvider(options?: {
  loginHint?: string;
  selectAccount?: boolean;
}): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  const params: Record<string, string> = {};
  if (options?.selectAccount) {
    params.prompt = 'select_account';
  } else if (options?.loginHint) {
    params.login_hint = options.loginHint;
  }
  if (Object.keys(params).length > 0) {
    provider.setCustomParameters(params);
  }
  return provider;
}

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId || '(default)';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  if (!db) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
