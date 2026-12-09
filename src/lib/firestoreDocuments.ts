import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { DocumentRecord } from '../types/rag';
import { db, handleFirestoreError, OperationType } from './firebase';

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || 'unknown';
}

export function sanitizeRecentQueries(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of input) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().slice(0, 500);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 6) break;
  }
  return out;
}

export async function syncUserProfileToFirestore(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const displayName = (
    user.displayName?.trim() ||
    user.email?.split('@')[0] ||
    'Claims Reviewer'
  ).slice(0, 120);
  const email = (user.email || 'user@example.com').slice(0, 254);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        email,
        displayName,
        orgId: user.uid,
        role: 'member',
        recentQueries: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName,
        email,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function getUserRecentQueriesFromFirestore(
  uid: string
): Promise<string[]> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return [];
    const data = snap.data() as Record<string, unknown>;
    return sanitizeRecentQueries(data.recentQueries);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserRecentQueriesToFirestore(
  user: User,
  queries: string[]
): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const cleaned = sanitizeRecentQueries(queries);
  const displayName = (
    user.displayName?.trim() ||
    user.email?.split('@')[0] ||
    'Claims Reviewer'
  ).slice(0, 120);
  const email = (user.email || 'user@example.com').slice(0, 254);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        email,
        displayName,
        orgId: user.uid,
        role: 'member',
        recentQueries: cleaned,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        recentQueries: cleaned,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function mapFirestoreDocToRecord(
  docKey: string,
  data: Record<string, unknown>,
  fallbackOwner = 'PUBLIC_CORPUS'
): DocumentRecord {
  const createdAtTs = data.createdAt as Timestamp | undefined;
  const uploadedAt =
    createdAtTs && typeof createdAtTs.toDate === 'function'
      ? createdAtTs.toDate().toISOString()
      : new Date().toISOString();

  return {
    docId: String(data.docId || docKey),
    ownerId: String(data.ownerId || fallbackOwner),
    orgId: String(data.orgId || fallbackOwner),
    docTitle: String(data.docTitle || 'Policy Document'),
    fileName: String(data.fileName || 'policy.pdf'),
    fileType: (data.fileType as DocumentRecord['fileType']) || 'PDF',
    docType: (data.docType as DocumentRecord['docType']) || 'HEALTH_POLICY',
    defaultCategory:
      (data.defaultCategory as DocumentRecord['defaultCategory']) ||
      'Outpatient/Inpatient Limits',
    planTier: String(data.planTier || 'ALL TIERS'),
    chunkCount: Number(data.chunkCount ?? 0),
    pageCount: Number(data.pageCount ?? 0),
    charCount: Number(data.charCount ?? 0),
    status: (data.status as DocumentRecord['status']) || 'INDEXED',
    qdrantSync: (data.qdrantSync as DocumentRecord['qdrantSync']) || 'LOCAL_ONLY',
    qdrantMessage:
      typeof data.qdrantMessage === 'string' ? data.qdrantMessage : undefined,
    errorMessage:
      typeof data.errorMessage === 'string' ? data.errorMessage : undefined,
    isBuiltIn: false,
    uploadedAt,
    processingMs: Number(data.processingMs ?? 0),
    stagesCompleted: Array.isArray(data.stagesCompleted)
      ? (data.stagesCompleted as DocumentRecord['stagesCompleted'])
      : [],
  };
}

export async function listSharedDocumentsFromFirestore(): Promise<DocumentRecord[]> {
  const colPath = 'documents';
  try {
    const q = query(
      collection(db, colPath),
      where('orgId', '==', 'PUBLIC_CORPUS'),
      limit(50)
    );
    const snap = await getDocs(q);
    const records: DocumentRecord[] = [];
    snap.forEach((d) => {
      records.push(
        mapFirestoreDocToRecord(d.id, d.data() as Record<string, unknown>, 'PUBLIC_CORPUS')
      );
    });
    return records.sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function listUserDocumentsFromFirestore(
  uid: string
): Promise<DocumentRecord[]> {
  const colPath = 'documents';
  try {
    const q = query(
      collection(db, colPath),
      where('ownerId', '==', uid),
      limit(50)
    );
    const snap = await getDocs(q);
    const records: DocumentRecord[] = [];
    snap.forEach((d) => {
      records.push(mapFirestoreDocToRecord(d.id, d.data() as Record<string, unknown>, uid));
    });

    return records.sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function saveDocumentRecordToFirestore(
  record: DocumentRecord,
  uid: string
): Promise<void> {
  if (record.isBuiltIn) return;
  const docId = sanitizeId(record.docId);
  const path = `documents/${docId}`;
  const ref = doc(db, 'documents', docId);

  const boundedStages = (record.stagesCompleted ?? []).slice(0, 8).map((st) => ({
    stage: String(st.stage),
    label: String(st.label).slice(0, 120),
    completedAt: String(st.completedAt).slice(0, 64),
    detail: String(st.detail).slice(0, 300),
  }));

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      const resolvedOrgId =
        record.orgId === 'PUBLIC_CORPUS' ? 'PUBLIC_CORPUS' : uid;
      const payload: Record<string, unknown> = {
        docId,
        ownerId: uid,
        orgId: resolvedOrgId,
        docTitle: record.docTitle.slice(0, 200) || 'Policy Document',
        fileName: record.fileName.slice(0, 220) || 'policy.txt',
        fileType: record.fileType,
        docType: record.docType,
        defaultCategory: record.defaultCategory,
        planTier: (record.planTier || 'ALL TIERS').slice(0, 100),
        chunkCount: Math.max(0, Math.min(10000, Math.floor(record.chunkCount))),
        pageCount: Math.max(0, Math.min(5000, Math.floor(record.pageCount))),
        charCount: Math.max(0, Math.min(25000000, Math.floor(record.charCount))),
        status: record.status,
        qdrantSync: record.qdrantSync,
        processingMs: Math.max(0, Math.min(600000, Math.floor(record.processingMs))),
        stagesCompleted: boundedStages,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (record.qdrantMessage) {
        payload.qdrantMessage = record.qdrantMessage.slice(0, 500);
      }
      if (record.errorMessage) {
        payload.errorMessage = record.errorMessage.slice(0, 500);
      }
      await setDoc(ref, payload);
    } else {
      const exData = existing.data() as Record<string, unknown>;
      const exStatus = String(exData.status || '');
      if (exStatus === 'INDEXED' && record.status === 'INDEXED') {
        await updateDoc(ref, {
          qdrantSync: record.qdrantSync,
          qdrantMessage: (record.qdrantMessage || '').slice(0, 500),
          updatedAt: serverTimestamp(),
        });
      } else if (exStatus !== 'INDEXED' && exStatus !== 'FAILED') {
        const updatePayload: Record<string, unknown> = {
          chunkCount: Math.max(0, Math.min(10000, Math.floor(record.chunkCount))),
          pageCount: Math.max(0, Math.min(5000, Math.floor(record.pageCount))),
          charCount: Math.max(0, Math.min(25000000, Math.floor(record.charCount))),
          status: record.status,
          qdrantSync: record.qdrantSync,
          processingMs: Math.max(0, Math.min(600000, Math.floor(record.processingMs))),
          stagesCompleted: boundedStages,
          updatedAt: serverTimestamp(),
        };
        if (record.qdrantMessage) {
          updatePayload.qdrantMessage = record.qdrantMessage.slice(0, 500);
        }
        if (record.errorMessage) {
          updatePayload.errorMessage = record.errorMessage.slice(0, 500);
        }
        await updateDoc(ref, updatePayload);
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteDocumentFromFirestore(docId: string): Promise<void> {
  const cleanId = sanitizeId(docId);
  const path = `documents/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'documents', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
