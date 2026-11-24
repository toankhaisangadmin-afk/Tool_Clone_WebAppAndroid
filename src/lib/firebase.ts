import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { CloneProject } from '../types/clone';

export const SUPERADMIN_EMAIL = 'toankhaisangadmin@gmail.com';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export function encodeEmailDocId(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replace(/@/g, '_at_')
    .replace(/\./g, '_dot_')
    .replace(/[^a-z0-9_-]/g, '_')
    .slice(0, 128);
}

export function isSuperAdminUser(user: User | null): boolean {
  return Boolean(
    user &&
      user.emailVerified &&
      user.email?.trim().toLowerCase() === SUPERADMIN_EMAIL
  );
}

export async function signInWithGmail(): Promise<User> {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    return result.user;
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    const msg = err instanceof Error ? err.message : String(err);
    if (code === 'auth/unauthorized-domain' || msg.includes('auth/unauthorized-domain')) {
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      throw new Error(
        `Tên miền "${host}" chưa được cấp phép đăng nhập Gmail trên Firebase. Vui lòng mở Firebase Console (project ${firebaseConfig.projectId}) → Authentication → Settings → Authorized domains và thêm chính xác: ${host}`
      );
    }
    throw err;
  }
}

export async function signOutGmail(): Promise<void> {
  await signOut(auth);
}

// ---------------------------------------------------------------------------
// Data Types & Firestore Operations
// ---------------------------------------------------------------------------

export interface DownloadGrantRecord {
  id: string;
  email: string;
  active: boolean;
  grantedBy: string;
  note?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface AccessRequestRecord {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface AdminNotificationRecord {
  id: string;
  packageId: string;
  packageTitle: string;
  sourceUrl: string;
  moduleSlug: string;
  createdByUid: string;
  createdByEmail: string;
  recipientEmail: string;
  emailStatus: 'sent' | 'inbox-only' | 'failed';
  emailDetail: string;
  read: boolean;
  createdAt?: Timestamp | null;
}

export interface ClonePackageRecord {
  id: string;
  packageId: string;
  ownerUid: string;
  ownerEmail: string;
  title: string;
  sourceUrl: string;
  detectedKind: 'web' | 'android';
  outputStack: string;
  moduleSlug: string;
  fileCount: number;
  zipBytes: number;
  emailNotified: boolean;
  description?: string;
  developerOrDomain?: string;
  categoryOrType?: string;
  folderOrCategory?: string;
  customNote?: string;
  pinned?: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ClonePackageMetadataUpdate {
  title?: string;
  description?: string;
  folderOrCategory?: string;
  customNote?: string;
  pinned?: boolean;
}

function deriveClearDescription(project: CloneProject): string {
  const candidates = [
    project.sourceMeta.subtitle,
    project.extractedData?.rawDescription,
    project.blueprint?.architectureSummary,
  ];
  for (const c of candidates) {
    const cleaned = (c || '').replace(/\s+/g, ' ').trim();
    if (cleaned.length > 0) {
      return cleaned.slice(0, 600);
    }
  }
  return '';
}

export async function recordClonePackageAndNotify(params: {
  user: User;
  project: CloneProject;
  zipBytes: number;
  emailStatus: 'sent' | 'inbox-only' | 'failed';
  emailDetail: string;
}): Promise<void> {
  const { user, project, zipBytes, emailStatus, emailDetail } = params;
  const email = (user.email || '').trim().toLowerCase();
  if (!email) return;

  const pkgPath = `clone_packages/${project.id}`;
  const description = deriveClearDescription(project);
  const developerOrDomain = (project.sourceMeta.developerOrDomain || '').trim().slice(0, 160);
  const categoryOrType = (project.sourceMeta.categoryOrType || '').trim().slice(0, 100);
  const defaultFolder =
    project.sourceMeta.detectedKind === 'android' ? 'Android CH Play' : 'Web tổng hợp';

  try {
    await setDoc(doc(db, 'clone_packages', project.id), {
      packageId: project.id,
      ownerUid: user.uid,
      ownerEmail: email,
      title: project.sourceMeta.title.trim().slice(0, 180) || project.integrationModuleSlug,
      sourceUrl: project.sourceMeta.sourceUrl.trim().slice(0, 500),
      detectedKind: project.sourceMeta.detectedKind,
      outputStack: project.outputStack,
      moduleSlug: project.integrationModuleSlug.slice(0, 64),
      fileCount: project.files.length,
      zipBytes,
      emailNotified: emailStatus === 'sent',
      description,
      developerOrDomain,
      categoryOrType,
      folderOrCategory: defaultFolder,
      customNote: '',
      pinned: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, pkgPath);
  }

  const notifId = `notif_${project.id}`;
  const notifPath = `admin_notifications/${notifId}`;
  try {
    await setDoc(doc(db, 'admin_notifications', notifId), {
      packageId: project.id,
      packageTitle: project.sourceMeta.title.slice(0, 180),
      sourceUrl: project.sourceMeta.sourceUrl.slice(0, 500),
      moduleSlug: project.integrationModuleSlug.slice(0, 64),
      createdByUid: user.uid,
      createdByEmail: email,
      recipientEmail: SUPERADMIN_EMAIL,
      emailStatus,
      emailDetail: emailDetail.slice(0, 300),
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, notifPath);
  }
}

export async function submitDownloadAccessRequest(
  user: User,
  reason: string
): Promise<void> {
  const email = (user.email || '').trim().toLowerCase();
  const path = `access_requests/${user.uid}`;
  try {
    const existingSnap = await getDoc(doc(db, 'access_requests', user.uid));
    if (existingSnap.exists()) {
      await updateDoc(doc(db, 'access_requests', user.uid), {
        displayName: (user.displayName || email).slice(0, 120),
        reason: reason.trim().slice(0, 400) || 'Xin cấp quyền tải gói cài đặt AI Studio.',
        status: 'pending',
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'access_requests', user.uid), {
        uid: user.uid,
        email,
        displayName: (user.displayName || email).slice(0, 120),
        reason: reason.trim().slice(0, 400) || 'Xin cấp quyền tải gói cài đặt AI Studio.',
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function subscribeMyAccessRequest(
  uid: string,
  callback: (req: AccessRequestRecord | null) => void
): () => void {
  const path = `access_requests/${uid}`;
  return onSnapshot(
    doc(db, 'access_requests', uid),
    (snap) => {
      if (!snap.exists()) {
        callback(null);
      } else {
        callback({ id: snap.id, ...(snap.data() as Omit<AccessRequestRecord, 'id'>) });
      }
    },
    (err) => {
      handleFirestoreError(err, OperationType.GET, path);
    }
  );
}

export function subscribeMyDownloadGrant(
  email: string,
  callback: (grant: DownloadGrantRecord | null) => void
): () => void {
  const docId = encodeEmailDocId(email);
  const path = `download_grants/${docId}`;
  return onSnapshot(
    doc(db, 'download_grants', docId),
    (snap) => {
      if (!snap.exists()) {
        callback(null);
      } else {
        callback({ id: snap.id, ...(snap.data() as Omit<DownloadGrantRecord, 'id'>) });
      }
    },
    (err) => {
      // A non-existent grant doc may reject on get if rule checks resource.data.email; handle cleanly
      const code = (err as { code?: string })?.code;
      if (
        code === 'permission-denied' ||
        (err instanceof Error && err.message.toLowerCase().includes('permission'))
      ) {
        callback(null);
        return;
      }
      handleFirestoreError(err, OperationType.GET, path);
    }
  );
}

// ---------------------------------------------------------------------------
// Superadmin-Only Subscriptions & Mutations
// ---------------------------------------------------------------------------

export function subscribeAllDownloadGrants(
  callback: (grants: DownloadGrantRecord[]) => void
): () => void {
  const path = 'download_grants';
  const q = query(collection(db, path), orderBy('updatedAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      callback(
        snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<DownloadGrantRecord, 'id'>),
        }))
      );
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeAllAccessRequests(
  callback: (requests: AccessRequestRecord[]) => void
): () => void {
  const path = 'access_requests';
  const q = query(collection(db, path), orderBy('updatedAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      callback(
        snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AccessRequestRecord, 'id'>),
        }))
      );
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeAdminNotifications(
  callback: (items: AdminNotificationRecord[]) => void
): () => void {
  const path = 'admin_notifications';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      callback(
        snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AdminNotificationRecord, 'id'>),
        }))
      );
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeBackendPackages(
  user: User,
  callback: (items: ClonePackageRecord[]) => void
): () => void {
  const path = 'clone_packages';
  const isAdmin = isSuperAdminUser(user);
  const q = isAdmin
    ? query(collection(db, path), orderBy('createdAt', 'desc'))
    : query(collection(db, path), where('ownerUid', '==', user.uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<ClonePackageRecord, 'id'>),
      }));
      if (!isAdmin) {
        items.sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? 0;
          const tb = b.createdAt?.toMillis?.() ?? 0;
          return tb - ta;
        });
      }
      callback(items);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export async function grantDownloadPermission(
  emailRaw: string,
  note = ''
): Promise<void> {
  const email = emailRaw.trim().toLowerCase();
  if (!email || !email.includes('@')) {
    throw new Error('Địa chỉ Gmail không hợp lệ.');
  }
  const docId = encodeEmailDocId(email);
  const path = `download_grants/${docId}`;
  try {
    const existingSnap = await getDoc(doc(db, 'download_grants', docId));
    if (existingSnap.exists()) {
      await updateDoc(doc(db, 'download_grants', docId), {
        active: true,
        note: note.trim().slice(0, 300),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'download_grants', docId), {
        email,
        active: true,
        grantedBy: SUPERADMIN_EMAIL,
        note: note.trim().slice(0, 300),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function toggleDownloadGrantActive(
  grantId: string,
  nextActive: boolean
): Promise<void> {
  const path = `download_grants/${grantId}`;
  try {
    await updateDoc(doc(db, 'download_grants', grantId), {
      active: nextActive,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function revokeAndDeleteGrant(grantId: string): Promise<void> {
  const path = `download_grants/${grantId}`;
  try {
    await deleteDoc(doc(db, 'download_grants', grantId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function approveUserAccessRequest(
  req: AccessRequestRecord
): Promise<void> {
  await grantDownloadPermission(req.email, `Duyệt yêu cầu của ${req.displayName}`);
  const path = `access_requests/${req.id}`;
  try {
    await updateDoc(doc(db, 'access_requests', req.id), {
      status: 'approved',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function rejectUserAccessRequest(requestId: string): Promise<void> {
  const path = `access_requests/${requestId}`;
  try {
    await updateDoc(doc(db, 'access_requests', requestId), {
      status: 'rejected',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function markAdminNotificationRead(notifId: string): Promise<void> {
  const path = `admin_notifications/${notifId}`;
  try {
    await updateDoc(doc(db, 'admin_notifications', notifId), {
      read: true,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateClonePackageDetails(
  packageId: string,
  updates: ClonePackageMetadataUpdate
): Promise<void> {
  const path = `clone_packages/${packageId}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (updates.title !== undefined) {
    const trimmedTitle = updates.title.trim().slice(0, 180);
    if (!trimmedTitle) {
      throw new Error('Tên dự án không được để trống.');
    }
    payload.title = trimmedTitle;
  }
  if (updates.description !== undefined) {
    payload.description = updates.description.trim().slice(0, 600);
  }
  if (updates.folderOrCategory !== undefined) {
    payload.folderOrCategory = updates.folderOrCategory.trim().slice(0, 80);
  }
  if (updates.customNote !== undefined) {
    payload.customNote = updates.customNote.trim().slice(0, 500);
  }
  if (updates.pinned !== undefined) {
    payload.pinned = Boolean(updates.pinned);
  }

  try {
    await updateDoc(doc(db, 'clone_packages', packageId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteClonePackageRecord(packageId: string): Promise<void> {
  const path = `clone_packages/${packageId}`;
  try {
    await deleteDoc(doc(db, 'clone_packages', packageId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
