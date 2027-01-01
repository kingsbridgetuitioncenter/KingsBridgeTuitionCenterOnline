import {getApps, initializeApp} from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  linkWithCredential,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  updateProfile,
} from 'firebase/auth';
import {doc, getDocFromServer, getFirestore, serverTimestamp, setDoc} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({prompt: 'select_account'});
export const ADMIN_EMAIL = 'levaskamwajo@gmail.com';
export const DIRECTOR_EMAIL = 'moonzelovewell65@gmail.com';
export const DIRECTOR_OWNER_EMAILS = [ADMIN_EMAIL, DIRECTOR_EMAIL] as const;

export function isDirectorOwnerEmail(email?: string | null): boolean {
  const clean = (email || '').trim().toLowerCase();
  return Boolean(clean && DIRECTOR_OWNER_EMAILS.some((allowed) => allowed.toLowerCase() === clean));
}

const SECONDARY_APP_NAME = 'learner-provisioning';

function getSecondaryServices() {
  const existing = getApps().find((a) => a.name === SECONDARY_APP_NAME);
  const secondaryApp = existing || initializeApp(firebaseConfig, SECONDARY_APP_NAME);
  const secondaryAuth = getAuth(secondaryApp);
  const secondaryDb = getFirestore(secondaryApp, firebaseConfig.firestoreDatabaseId);
  return {secondaryAuth, secondaryDb};
}

export async function createLearnerAuthAccount(params: {
  email: string;
  password: string;
  displayName: string;
}): Promise<{uid: string; email: string}> {
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanName = params.displayName.trim().slice(0, 100) || cleanEmail.split('@')[0] || 'Learner';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) {
    throw new Error('Please enter a valid learner email address.');
  }
  if (params.password.length < 8) {
    throw new Error('Password must be at least 8 characters long.');
  }

  const {secondaryAuth, secondaryDb} = getSecondaryServices();
  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, params.password);
    await updateProfile(cred.user, {displayName: cleanName});
    await setDoc(doc(secondaryDb, 'users', cred.user.uid), {
      uid: cred.user.uid,
      displayName: cleanName,
      email: cleanEmail,
      role: 'student',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const createdUid = cred.user.uid;
    await signOut(secondaryAuth);
    return {uid: createdUid, email: cleanEmail};
  } catch (err) {
    await signOut(secondaryAuth).catch(() => {});
    const code = (err as {code?: string})?.code || '';
    if (code === 'auth/email-already-in-use') {
      throw new Error('An account with this email already exists. Ask the learner to sign in or reset their password.');
    }
    if (code === 'auth/operation-not-allowed') {
      throw new Error('Enable Email/Password sign-in in Firebase Console → Authentication → Sign-in method first.');
    }
    if (code === 'auth/weak-password') {
      throw new Error('Please choose a stronger password (at least 8 characters).');
    }
    if (code === 'auth/invalid-email') {
      throw new Error('Please enter a valid email address.');
    }
    throw err instanceof Error ? err : new Error('Could not create learner account.');
  }
}

export async function createSchoolAuthAccount(params: {
  email: string;
  password: string;
  schoolName: string;
}): Promise<{uid: string; email: string}> {
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanName = params.schoolName.trim().slice(0, 100) || cleanEmail.split('@')[0] || 'Partner School';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) {
    throw new Error('Please enter a valid school login email address.');
  }
  if (params.password.length < 8) {
    throw new Error('Password must be at least 8 characters long.');
  }

  const {secondaryAuth, secondaryDb} = getSecondaryServices();
  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, params.password);
    await updateProfile(cred.user, {displayName: cleanName});
    await setDoc(doc(secondaryDb, 'users', cred.user.uid), {
      uid: cred.user.uid,
      displayName: cleanName,
      email: cleanEmail,
      role: 'parent',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const createdUid = cred.user.uid;
    await signOut(secondaryAuth);
    return {uid: createdUid, email: cleanEmail};
  } catch (err) {
    await signOut(secondaryAuth).catch(() => {});
    const code = (err as {code?: string})?.code || '';
    if (code === 'auth/email-already-in-use') {
      throw new Error(
        'An account with this email already exists. Leave the password blank so they can sign in with their existing password or Google, or use Send Reset Email after saving.',
      );
    }
    if (code === 'auth/operation-not-allowed') {
      throw new Error('Enable Email/Password sign-in in Firebase Console → Authentication → Sign-in method first.');
    }
    if (code === 'auth/weak-password') {
      throw new Error('Please choose a stronger password (at least 8 characters).');
    }
    if (code === 'auth/invalid-email') {
      throw new Error('Please enter a valid school email address.');
    }
    throw err instanceof Error ? err : new Error('Could not create school login account.');
  }
}

export async function signInWithEmail(email: string, password: string): Promise<void> {
  await signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function sendResetEmail(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export function hasPasswordProvider(): boolean {
  const user = auth.currentUser;
  if (!user) return false;
  return user.providerData.some((p) => p.providerId === 'password');
}

export async function setOrUpdateAccountPassword(newPassword: string): Promise<'linked' | 'updated'> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('Please sign in first to set a password.');
  }
  if (newPassword.length < 8) {
    throw new Error('Password must be at least 8 characters long.');
  }

  const alreadyHasPassword = user.providerData.some((p) => p.providerId === 'password');
  try {
    if (alreadyHasPassword) {
      await updatePassword(user, newPassword);
      return 'updated';
    }
    const credential = EmailAuthProvider.credential(user.email, newPassword);
    await linkWithCredential(user, credential);
    return 'linked';
  } catch (err) {
    const code = (err as {code?: string})?.code || '';
    if (code === 'auth/provider-already-linked') {
      await updatePassword(user, newPassword);
      return 'updated';
    }
    if (code === 'auth/operation-not-allowed') {
      throw new Error('Email/Password sign-in is not turned on yet. Enable it in Firebase Console → Authentication → Sign-in method → Email/Password.');
    }
    if (code === 'auth/requires-recent-login') {
      throw new Error('For security, please sign out, sign back in with Google, and set your password right away.');
    }
    if (code === 'auth/weak-password') {
      throw new Error('Please choose a stronger password (at least 8 characters with letters and numbers).');
    }
    if (code === 'auth/network-request-failed') {
      throw new Error('Network error. Check your internet connection and try again.');
    }
    throw new Error(`Could not save password (${code || 'error'}). Please try again.`);
  }
}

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
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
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

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
