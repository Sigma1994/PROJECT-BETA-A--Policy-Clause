import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Database,
  FileText,
  FileUp,
  Loader2,
  LogIn,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UploadCloud,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  deleteDocumentFromFirestore,
  listSharedDocumentsFromFirestore,
  listUserDocumentsFromFirestore,
  saveDocumentRecordToFirestore,
} from '../lib/firestoreDocuments';
import type {
  ClauseCategory,
  DocTypeFilter,
  DocumentDetailResponse,
  DocumentRecord,
  DocumentsListResponse,
  QdrantStatusResponse,
} from '../types/rag';
import { readJsonSafe } from '../utils/http';

interface DocumentsQdrantWorkspaceProps {
  qdrantStatus: QdrantStatusResponse | null;
  probingQdrant: boolean;
  onProbeQdrant: () => void;
  onCorpusChanged: () => void;
  onSearchUploadedDoc: (docTitle: string) => void;
}

type InputMode = 'FILE' | 'PASTE';

const ACCEPTED_EXTENSIONS = ['.pdf', '.txt', '.md', '.csv', '.json'];

function inferFileType(fileName: string): DocumentRecord['fileType'] {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf')) return 'PDF';
  if (lower.endsWith('.md')) return 'MD';
  if (lower.endsWith('.csv')) return 'CSV';
  if (lower.endsWith('.json')) return 'JSON';
  return 'TXT';
}

export const DocumentsQdrantWorkspace: React.FC<DocumentsQdrantWorkspaceProps> = ({
  qdrantStatus,
  probingQdrant,
  onProbeQdrant,
  onCorpusChanged,
  onSearchUploadedDoc,
}) => {
  const { user, signingIn, signInWithGoogle, getAuthHeaders, getOptionalAuthHeaders } =
    useAuth();
  const syncedStateRef = useRef<Map<string, string>>(new Map());
  const [docsData, setDocsData] = useState<DocumentsListResponse | null>(null);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<DocumentDetailResponse | null>(
    null
  );
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [inputMode, setInputMode] = useState<InputMode>('FILE');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [docTitle, setDocTitle] = useState('');
  const [docType, setDocType] = useState<Exclude<DocTypeFilter, 'ALL'>>('HEALTH_POLICY');
  const [defaultCategory, setDefaultCategory] = useState<Exclude<ClauseCategory, 'ALL'>>(
    'Outpatient/Inpatient Limits'
  );
  const [planTier, setPlanTier] = useState('ALL TIERS (Executive / Gold / Silver)');
  const [rawText, setRawText] = useState('');

  const [uploading, setUploading] = useState(false);
  const [syncingQdrant, setSyncingQdrant] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<{
    type: 'ok' | 'warn';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const syncDocsToFirestoreIfChanged = useCallback(
    async (docs: DocumentRecord[]) => {
      if (!user) return;
      for (const d of docs) {
        if (d.isBuiltIn || d.ownerId !== user.uid) continue;
        const fingerprint = `${d.status}|${d.qdrantSync}|${d.chunkCount}|${d.stagesCompleted.length}`;
        if (syncedStateRef.current.get(d.docId) === fingerprint) continue;
        syncedStateRef.current.set(d.docId, fingerprint);
        void saveDocumentRecordToFirestore(d, user.uid).catch((err) => {
          console.warn('Firestore document sync warning:', err);
        });
      }
    },
    [user]
  );

  const fetchDocuments = useCallback(async () => {
    try {
      const headers = await getOptionalAuthHeaders();
      const [apiRes, sharedFsDocs, userFsDocs] = await Promise.all([
        fetch('/api/documents', { headers }),
        listSharedDocumentsFromFirestore().catch(() => [] as DocumentRecord[]),
        user
          ? listUserDocumentsFromFirestore(user.uid).catch(() => [] as DocumentRecord[])
          : Promise.resolve([] as DocumentRecord[]),
      ]);

      if (apiRes.ok) {
        const data = (await apiRes.json()) as DocumentsListResponse;
        const fsById = new Map<string, DocumentRecord>();
        for (const fd of [...sharedFsDocs, ...userFsDocs]) {
          fsById.set(fd.docId, fd);
          const fp = `${fd.status}|${fd.qdrantSync}|${fd.chunkCount}|${fd.stagesCompleted.length}`;
          if (!syncedStateRef.current.has(fd.docId)) {
            syncedStateRef.current.set(fd.docId, fp);
          }
        }
        const apiIds = new Set(data.documents.map((d) => d.docId));
        const mergedDocs = [
          ...data.documents,
          ...Array.from(fsById.values()).filter((fd) => !apiIds.has(fd.docId)),
        ];
        setDocsData({ ...data, documents: mergedDocs });
        setSelectedDocId((curr) =>
          curr && mergedDocs.some((m) => m.docId === curr)
            ? curr
            : mergedDocs[0]?.docId ?? null
        );
        if (user) {
          void syncDocsToFirestoreIfChanged(data.documents);
        }
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setLoadingDocs(false);
    }
  }, [user, getOptionalAuthHeaders, syncDocsToFirestoreIfChanged]);

  const fetchDocumentDetail = useCallback(
    async (docId: string) => {
      setLoadingDetail(true);
      try {
        const headers = await getOptionalAuthHeaders();
        const res = await fetch(`/api/documents/${encodeURIComponent(docId)}`, {
          headers,
        });
        if (res.ok) {
          const detail = (await res.json()) as DocumentDetailResponse;
          setSelectedDetail(detail);
        } else {
          setSelectedDetail(null);
        }
      } catch {
        setSelectedDetail(null);
      } finally {
        setLoadingDetail(false);
      }
    },
    [getOptionalAuthHeaders]
  );

  useEffect(() => {
    syncedStateRef.current.clear();
    void fetchDocuments();
  }, [fetchDocuments]);

  useEffect(() => {
    if (selectedDocId) {
      fetchDocumentDetail(selectedDocId);
    } else {
      setSelectedDetail(null);
    }
  }, [selectedDocId, fetchDocumentDetail]);

  // Poll automatically while any document is actively processing
  const hasActiveProcessing = Boolean(
    docsData?.documents.some(
      (d) =>
        d.status === 'QUEUED' ||
        d.status === 'EXTRACTING' ||
        d.status === 'CHUNKING' ||
        d.status === 'VECTORIZING' ||
        d.status === 'INDEXING_QDRANT'
    )
  );

  useEffect(() => {
    if (!hasActiveProcessing) return;
    const timer = setInterval(async () => {
      await fetchDocuments();
      if (selectedDocId) {
        await fetchDocumentDetail(selectedDocId);
      }
      onCorpusChanged();
    }, 500);
    return () => clearInterval(timer);
  }, [
    hasActiveProcessing,
    selectedDocId,
    fetchDocuments,
    fetchDocumentDetail,
    onCorpusChanged,
  ]);

  const handleFilePicked = (file: File | null) => {
    if (!file) return;
    const extOk = ACCEPTED_EXTENSIONS.some((ext) =>
      file.name.toLowerCase().endsWith(ext)
    );
    if (!extOk) {
      setActionMessage({
        type: 'warn',
        text: 'Supported formats: .pdf, .txt, .md, .csv, or .json.',
      });
      return;
    }
    if (file.size > 24 * 1024 * 1024) {
      setActionMessage({
        type: 'warn',
        text: 'File exceeds the 24 MB upload limit. Split large PDFs or paste extracted text.',
      });
      return;
    }
    setSelectedFile(file);
    if (!docTitle.trim()) {
      setDocTitle(file.name.replace(/\.[^.]+$/, ''));
    }
    setActionMessage(null);
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionMessage(null);

    if (inputMode === 'FILE' && !selectedFile) {
      setActionMessage({
        type: 'warn',
        text: 'Select a policy file (.pdf, .txt, .md, .csv, .json) or switch to Paste Text.',
      });
      return;
    }
    if (inputMode === 'PASTE' && !rawText.trim()) {
      setActionMessage({
        type: 'warn',
        text: 'Paste policy clause text before uploading.',
      });
      return;
    }

    setUploading(true);
    try {
      const authHeaders = await getAuthHeaders();
      let res: Response;

      if (inputMode === 'FILE' && selectedFile) {
        const fileType = inferFileType(selectedFile.name);
        const formData = new FormData();
        formData.append('file', selectedFile);
        formData.append('fileType', fileType);
        formData.append('docTitle', docTitle.trim() || selectedFile.name);
        formData.append('docType', docType);
        formData.append('defaultCategory', defaultCategory);
        formData.append('planTier', planTier);

        res = await fetch('/api/documents/upload', {
          method: 'POST',
          headers: authHeaders,
          body: formData,
        });
      } else {
        const title = docTitle.trim() || 'Pasted Policy Wording';
        res = await fetch('/api/documents/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({
            fileName: `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.txt`,
            fileType: 'PASTE',
            docTitle: title,
            docType,
            defaultCategory,
            planTier,
            rawText: rawText.trim(),
          }),
        });
      }

      const parsed = await readJsonSafe<{
        document?: DocumentRecord;
        queueMode?: string;
        error?: string;
      }>(res);
      if (!parsed.ok || !parsed.data?.document) {
        setActionMessage({
          type: 'warn',
          text: parsed.errorText || 'Upload failed.',
        });
      } else {
        const createdDoc = parsed.data.document;
        if (user) {
          void saveDocumentRecordToFirestore(createdDoc, user.uid).catch((err) => {
            console.warn('Firestore initial save warning:', err);
          });
        }
        setSelectedDocId(createdDoc.docId);
        setSelectedFile(null);
        setRawText('');
        setDocTitle('');
        if (fileInputRef.current) fileInputRef.current.value = '';
        setActionMessage({
          type: 'ok',
          text: `Queued "${createdDoc.docTitle}" (${parsed.data.queueMode === 'BULLMQ_REDIS' ? 'BullMQ + Redis' : 'Async Worker'}) for extraction, chunking, and vector indexing.`,
        });
        await fetchDocuments();
        await fetchDocumentDetail(createdDoc.docId);
        setTimeout(() => {
          void fetchDocuments();
          void fetchDocumentDetail(createdDoc.docId);
          onCorpusChanged();
        }, 700);
      }
    } catch (err) {
      setActionMessage({
        type: 'warn',
        text: err instanceof Error ? err.message : 'Failed to upload document.',
      });
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteDocument = async (doc: DocumentRecord) => {
    setDeletingId(doc.docId);
    setActionMessage(null);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch(`/api/documents/${encodeURIComponent(doc.docId)}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      const parsed = await readJsonSafe<{
        removedChunks?: number;
        qdrantMessage?: string;
        error?: string;
      }>(res);
      if (!parsed.ok || !parsed.data) {
        if (res.status === 404 && !doc.isBuiltIn) {
          await deleteDocumentFromFirestore(doc.docId).catch(() => {});
          syncedStateRef.current.delete(doc.docId);
          setActionMessage({
            type: 'ok',
            text: `Removed historical record "${doc.docTitle}" from Firestore.`,
          });
          if (selectedDocId === doc.docId) {
            setSelectedDocId(null);
            setSelectedDetail(null);
          }
          await fetchDocuments();
          onCorpusChanged();
        } else {
          setActionMessage({
            type: 'warn',
            text: parsed.errorText || 'Failed to delete document.',
          });
        }
      } else {
        if (!doc.isBuiltIn) {
          void deleteDocumentFromFirestore(doc.docId).catch(() => {});
          syncedStateRef.current.delete(doc.docId);
        }
        setActionMessage({
          type: 'ok',
          text: `Deleted "${doc.docTitle}" (${parsed.data.removedChunks ?? 0} chunks removed). ${parsed.data.qdrantMessage ?? ''}`,
        });
        if (selectedDocId === doc.docId) {
          setSelectedDocId(null);
          setSelectedDetail(null);
        }
        await fetchDocuments();
        onCorpusChanged();
      }
    } catch (err) {
      setActionMessage({
        type: 'warn',
        text: err instanceof Error ? err.message : 'Delete request failed.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  const handleSyncQdrant = async () => {
    if (!user) {
      setActionMessage({
        type: 'warn',
        text: 'Sign in with Google to sync corpus vectors to Qdrant Cloud. Existing public and shared corpus clauses remain searchable automatically.',
      });
      return;
    }
    setSyncingQdrant(true);
    setActionMessage(null);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/qdrant/sync', {
        method: 'POST',
        headers: authHeaders,
      });
      const parsed = await readJsonSafe<{ message?: string; error?: string }>(res);
      if (!parsed.ok || !parsed.data) {
        setActionMessage({
          type: 'warn',
          text: parsed.errorText || 'Qdrant sync failed.',
        });
      } else {
        setActionMessage({
          type: 'ok',
          text: parsed.data.message || 'Synced corpus to Qdrant.',
        });
        await fetchDocuments();
        onProbeQdrant();
      }
    } catch (err) {
      setActionMessage({
        type: 'warn',
        text: err instanceof Error ? err.message : 'Failed to reach Qdrant sync endpoint.',
      });
    } finally {
      setSyncingQdrant(false);
    }
  };

  const renderStatusBadge = (status: DocumentRecord['status']) => {
    if (status === 'INDEXED') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-[#059669] whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>Indexed</span>
        </span>
      );
    }
    if (status === 'FAILED') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-[#DC2626] whitespace-nowrap">
          <XCircle className="w-3.5 h-3.5" />
          <span>Failed</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#4F46E5] whitespace-nowrap">
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
        <span>{status.replace('_', ' ')}</span>
      </span>
    );
  };

  const docs = docsData?.documents ?? [];
  const selectedSummaryDoc =
    docs.find((d) => d.docId === selectedDocId) ?? null;
  const activeDetailDoc = selectedDetail?.document ?? selectedSummaryDoc;
  const activeDetailChunks = selectedDetail?.chunks ?? [];

  return (
    <div className="flex-1 grid grid-cols-1 xl:grid-cols-12 min-h-0">
      {/* Center Pane: Qdrant Status + Upload + Document Processing Table */}
      <div className="xl:col-span-7 min-w-0 p-5 sm:p-6 space-y-5">
        {/* Qdrant Vector DB Status & Collection Controls */}
        <section className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Database className="w-4 h-4 text-[#4F46E5]" />
                <span className="font-semibold text-[#0F172A]">
                  Qdrant Vector DB &amp; Hybrid Index
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {docsData?.totalChunks ?? 50} total chunks indexed
                </span>
              </div>
              <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                {qdrantStatus?.statusMessage ??
                  'Checking Qdrant cluster connection...'}
              </p>
              {qdrantStatus?.mode === 'QDRANT_CLOUD_REST' && qdrantStatus.reachable && (
                <div className="mt-1.5 text-[11px] font-mono text-slate-500 tabular-nums">
                  Collection: {qdrantStatus.collectionName} · Points:{' '}
                  {qdrantStatus.pointsCount ?? 0} · Status:{' '}
                  {qdrantStatus.collectionStatus ?? 'ok'}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onProbeQdrant}
                disabled={probingQdrant}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${probingQdrant ? 'animate-spin' : ''}`}
                />
                <span>{probingQdrant ? 'Checking...' : 'Check Qdrant DB'}</span>
              </button>

              <button
                type="button"
                onClick={handleSyncQdrant}
                disabled={syncingQdrant}
                title="Push all active documents into Qdrant Cloud (requires QDRANT_URL + QDRANT_API_KEY)"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#4F46E5] text-white hover:bg-indigo-700 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <UploadCloud className="w-3.5 h-3.5" />
                <span>{syncingQdrant ? 'Syncing...' : 'Sync Corpus to Qdrant'}</span>
              </button>
            </div>
          </div>

          {actionMessage && (
            <div
              className={`rounded-md border px-3.5 py-2.5 text-xs flex items-start gap-2 ${
                actionMessage.type === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                  : 'border-amber-300 bg-[#FEF3C7] text-amber-950'
              }`}
            >
              {actionMessage.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
              )}
              <span>{actionMessage.text}</span>
            </div>
          )}
        </section>

        {/* Upload Policy Document Card */}
        <section className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A]">
                Upload Policy Document
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Supports PDF, TXT, Markdown, CSV, JSON, or pasted clauses. Automatically
                chunks, builds Dense + BM25 vectors, and syncs to Qdrant when configured.
              </p>
            </div>

            {user && (
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-md">
                <button
                  type="button"
                  onClick={() => setInputMode('FILE')}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                    inputMode === 'FILE'
                      ? 'bg-white text-[#0F172A] shadow-xs'
                      : 'text-slate-600 hover:text-[#0F172A]'
                  }`}
                >
                  Upload File
                </button>
                <button
                  type="button"
                  onClick={() => setInputMode('PASTE')}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                    inputMode === 'PASTE'
                      ? 'bg-white text-[#0F172A] shadow-xs'
                      : 'text-slate-600 hover:text-[#0F172A]'
                  }`}
                >
                  Paste Text
                </button>
              </div>
            )}
          </div>

          {!user ? (
            <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-[#4F46E5] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-[#0F172A]">
                    Sign in with Google to add documents to the shared RAG corpus
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    You can search and inspect all built-in handbooks and shared uploaded
                    documents right now. Sign in with Google to upload PDFs, CSVs, or
                    policy text into the shared RAG pipeline—your account is recorded as
                    the uploader so only you can delete files you add.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                disabled={signingIn}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-[#4F46E5] text-white hover:bg-indigo-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>{signingIn ? 'Signing in...' : 'Sign in with Google'}</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleUploadSubmit} className="space-y-4">
              {inputMode === 'FILE' ? (
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const dropped = e.dataTransfer.files?.[0] ?? null;
                    handleFilePicked(dropped);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className="border border-dashed border-slate-300 hover:border-[#4F46E5] rounded-lg p-5 text-center bg-[#F8FAFC]/60 cursor-pointer transition-colors"
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.txt,.md,.csv,.json"
                    onChange={(e) => handleFilePicked(e.target.files?.[0] ?? null)}
                    className="hidden"
                  />
                  <FileUp className="w-6 h-6 text-[#4F46E5] mx-auto mb-2" />
                  {selectedFile ? (
                    <div className="text-xs">
                      <span className="font-semibold text-[#0F172A]">
                        {selectedFile.name}
                      </span>{' '}
                      <span className="text-slate-500 font-mono tabular-nums">
                        ({Math.max(1, Math.round(selectedFile.size / 1024))} KB)
                      </span>
                    </div>
                  ) : (
                    <div className="text-xs text-slate-600">
                      Drop a policy file here or{' '}
                      <span className="font-semibold text-[#4F46E5]">browse</span> (.pdf,
                      .txt, .md, .csv, .json)
                    </div>
                  )}
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-[#0F172A] mb-1">
                    Policy Clauses or Wording Text
                  </label>
                  <textarea
                    rows={5}
                    value={rawText}
                    onChange={(e) => setRawText(e.target.value)}
                    placeholder="Section 8.1 Emergency Air Evacuation: Covered up to KES 2,500,000 per policy year under Executive and Gold tiers..."
                    className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:border-[#4F46E5] leading-relaxed"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#0F172A] mb-1">
                    Document Title
                  </label>
                  <input
                    type="text"
                    value={docTitle}
                    onChange={(e) => setDocTitle(e.target.value)}
                    placeholder="e.g. Travel Evacuation Addendum 2026"
                    className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:border-[#4F46E5]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#0F172A] mb-1">
                    Applicable Plan Tiers
                  </label>
                  <input
                    type="text"
                    value={planTier}
                    onChange={(e) => setPlanTier(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:border-[#4F46E5]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#0F172A] mb-1">
                    Policy Handbook Category
                  </label>
                  <select
                    value={docType}
                    onChange={(e) =>
                      setDocType(e.target.value as Exclude<DocTypeFilter, 'ALL'>)
                    }
                    className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:border-[#4F46E5]"
                  >
                    <option value="HEALTH_POLICY">Health &amp; Medical Cover</option>
                    <option value="MOTOR_POLICY">Motor &amp; PSV</option>
                    <option value="GROUP_LIFE">Group Life &amp; Credit</option>
                    <option value="CLAIMS_SOP">Claims &amp; Pre-Auth SOP</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#0F172A] mb-1">
                    Default Clause Topic
                  </label>
                  <select
                    value={defaultCategory}
                    onChange={(e) =>
                      setDefaultCategory(
                        e.target.value as Exclude<ClauseCategory, 'ALL'>
                      )
                    }
                    className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:border-[#4F46E5]"
                  >
                    <option value="Outpatient/Inpatient Limits">
                      Outpatient / Inpatient Limits
                    </option>
                    <option value="Waiting Periods">Waiting Periods</option>
                    <option value="Exclusions">Exclusions</option>
                    <option value="Subrogation">Subrogation</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={uploading}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-[#4F46E5] text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                >
                  <FileUp className="w-3.5 h-3.5" />
                  <span>
                    {uploading ? 'Uploading...' : 'Upload & Process Document'}
                  </span>
                </button>
              </div>
            </form>
          )}
        </section>

        {/* Document Processing & Vector Index Table */}
        <section className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A]">
                Indexed Documents &amp; Processing Queue
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {docs.length} documents · {docsData?.totalChunks ?? 0} active clauses
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                void fetchDocuments();
                if (selectedDocId) void fetchDocumentDetail(selectedDocId);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
          </div>

          {loadingDocs ? (
            <div className="p-6 text-center text-xs text-slate-500">
              Loading indexed documents...
            </div>
          ) : docs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              All documents have been deleted. Upload a policy document above to rebuild the
              index.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4">Document</th>
                    <th className="py-2.5 px-3 text-right">Chunks</th>
                    <th className="py-2.5 px-3">Processing</th>
                    <th className="py-2.5 px-3">Qdrant Sync</th>
                    <th className="py-2.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {docs.map((doc) => {
                    const isSelected = selectedDocId === doc.docId;
                    const isOwner = Boolean(user && doc.ownerId === user.uid);
                    const isAdminUser = Boolean(
                      user?.email?.toLowerCase() === 'davey.king254@gmail.com'
                    );
                    const canDelete = Boolean(
                      user &&
                        !doc.isBuiltIn &&
                        doc.ownerId !== 'PUBLIC_CORPUS' &&
                        (isOwner || isAdminUser)
                    );
                    const deleteReason = doc.isBuiltIn
                      ? 'Built-in corpus documents are read-only'
                      : !user
                        ? 'Sign in as the uploader to delete'
                        : !canDelete
                          ? 'Only the original uploader or an admin can delete this shared document'
                          : undefined;

                    return (
                      <tr
                        key={doc.docId}
                        onClick={() => setSelectedDocId(doc.docId)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-indigo-50/50' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-3 px-4 min-w-[200px]">
                          <div className="font-semibold text-[#0F172A]">
                            {doc.docTitle}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                            {doc.fileType} · {doc.pageCount}p ·{' '}
                            {doc.isBuiltIn
                              ? 'Built-in'
                              : isOwner
                                ? 'Your Shared Upload'
                                : 'Shared Corpus'}
                          </div>
                        </td>

                        <td className="py-3 px-3 text-right font-mono tabular-nums text-[#0F172A]">
                          {doc.chunkCount}
                        </td>

                        <td className="py-3 px-3">{renderStatusBadge(doc.status)}</td>

                        <td className="py-3 px-3 text-[11px] whitespace-nowrap">
                          {doc.qdrantSync === 'SYNCED' ? (
                            <span className="text-[#059669] font-medium">
                              Qdrant Synced
                            </span>
                          ) : doc.qdrantSync === 'QDRANT_ERROR' ? (
                            <span className="text-[#D97706] font-medium">
                              Local (Qdrant Err)
                            </span>
                          ) : (
                            <span className="text-slate-500">Local Hybrid Index</span>
                          )}
                        </td>

                        <td
                          className="py-3 px-4 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedDocId(doc.docId)}
                              className="text-xs font-medium text-[#4F46E5] hover:text-indigo-700 cursor-pointer"
                            >
                              Check
                            </button>
                            <button
                              type="button"
                              disabled={deletingId === doc.docId || !canDelete}
                              title={deleteReason}
                              onClick={() => handleDeleteDocument(doc)}
                              aria-label={`Delete ${doc.docTitle}`}
                              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-[#DC2626] disabled:opacity-40 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Right Inspector Pane: Live Processing Stage Check & Extracted Chunks */}
      <aside className="xl:col-span-5 min-w-0 border-t xl:border-t-0 xl:border-l border-[#E2E8F0] bg-white p-5 sm:p-6 space-y-5">
        {!selectedDocId ? (
          <div className="py-12 text-center border border-dashed border-slate-200 rounded-lg px-5">
            <FileText className="w-7 h-7 text-slate-400 mx-auto mb-2.5" />
            <p className="text-xs font-semibold text-[#0F172A]">
              Select a document to check processing
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Click any row in the document table to inspect its ingestion stages, vector
              sync status, and extracted policy clauses.
            </p>
          </div>
        ) : loadingDetail && !activeDetailDoc ? (
          <div className="py-10 text-center text-xs text-slate-500">
            Loading processing trace...
          </div>
        ) : activeDetailDoc ? (
          <>
            {/* Processing Status Timeline */}
            <section className="border border-[#E2E8F0] rounded-lg p-4 space-y-3">
              <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
                <div className="min-w-0">
                  <div className="text-[11px] font-mono text-slate-500">
                    {activeDetailDoc.docId}
                  </div>
                  <h3 className="text-sm font-semibold text-[#0F172A] truncate">
                    {activeDetailDoc.docTitle}
                  </h3>
                  <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                    {activeDetailDoc.pageCount} pages ·{' '}
                    {activeDetailDoc.chunkCount} chunks ·{' '}
                    {activeDetailDoc.charCount.toLocaleString()} chars ·{' '}
                    {activeDetailDoc.processingMs} ms
                  </div>
                </div>

                {renderStatusBadge(activeDetailDoc.status)}
              </div>

              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-[#0F172A]">
                  Document Processing Pipeline Check
                </div>
                <ol className="space-y-2">
                  {activeDetailDoc.stagesCompleted.map((st, idx) => (
                    <li
                      key={`${st.stage}-${idx}`}
                      className="border border-slate-200 rounded-md p-2.5 bg-[#F8FAFC]/60 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#0F172A]">
                          {st.label}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-500 tabular-nums">
                          <Clock className="w-3 h-3" />
                          {new Date(st.completedAt).toLocaleTimeString()}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-600 leading-relaxed">
                        {st.detail}
                      </p>
                    </li>
                  ))}
                </ol>
              </div>

              {activeDetailDoc.status === 'INDEXED' && (
                <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onSearchUploadedDoc(
                        `Summarize key coverage rules and limits in ${activeDetailDoc.docTitle}`
                      )
                    }
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4F46E5] hover:text-indigo-700 cursor-pointer"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>Query This Document in Claims Desk</span>
                  </button>
                </div>
              )}
            </section>

            {/* Extracted Chunks Inspector */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#0F172A]">
                  Extracted Policy Chunks ({activeDetailChunks.length})
                </span>
                <span className="text-[11px] text-slate-500">
                  {activeDetailDoc.docType}
                </span>
              </div>

              {activeDetailChunks.length === 0 ? (
                <div className="border border-dashed border-slate-200 rounded-md p-4 text-xs text-slate-500 leading-relaxed">
                  Metadata restored from Firestore history. Re-upload this file or enable
                  Qdrant Cloud sync if chunks were only held in temporary server memory.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
                  {activeDetailChunks.map((chunk) => (
                    <article
                      key={chunk.chunkId}
                      className="border border-[#E2E8F0] rounded-md p-3.5 text-xs space-y-1.5 bg-white"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span className="font-mono font-semibold text-[#4F46E5] tabular-nums">
                          {chunk.chunkId}
                        </span>
                        <span className="tabular-nums">
                          {chunk.sectionRef} · Page {chunk.page}
                        </span>
                      </div>
                      <p className="text-slate-700 leading-relaxed">{chunk.text}</p>
                      {chunk.keyTerms.length > 0 && (
                        <div className="text-[11px] font-mono text-slate-500 truncate">
                          Terms: {chunk.keyTerms.join(', ')}
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>
          </>
        ) : null}
      </aside>
    </div>
  );
};
