import { extractText } from 'unpdf';
import type {
  ClauseCategory,
  DocTypeFilter,
  DocumentDetailResponse,
  DocumentRecord,
  PolicyChunk,
  ProcessingStage,
} from '../types/rag.js';
import {
  addChunksToIndex,
  formatReadableDocTitle,
  getAllIndexedChunks,
  getChunksForDocument,
  getCorpusCounts,
  isLowValueBoilerplateChunk,
  PUBLIC_CORPUS_ORG,
  removeDocumentChunksFromIndex,
} from './hybridEngine.js';
import {
  checkQdrantStatus,
  deleteDocumentFromQdrant,
  getQdrantConfig,
  scrollQdrantChunks,
  upsertChunksToQdrant,
} from './qdrantClient.js';
import { bumpCorpusVersion } from './cacheStore.js';
import {
  enqueuePdfIngestionJob,
  initPdfWorkerQueue,
  type PdfIngestionJobPayload,
} from './pdfQueue.js';

const DOCUMENTS_MAP = new Map<string, DocumentRecord>();

// Pre-seed the 4 built-in handbooks
function seedBuiltInDocuments() {
  const all = getAllIndexedChunks();
  const groups = new Map<string, PolicyChunk[]>();
  for (const chunk of all) {
    const id = chunk.docId ?? `BUILTIN-${chunk.docType}`;
    chunk.docId = id;
    const list = groups.get(id) ?? [];
    list.push(chunk);
    groups.set(id, list);
  }

  const now = new Date().toISOString();
  for (const [docId, chunks] of groups.entries()) {
    const first = chunks[0];
    const maxPage = Math.max(...chunks.map((c) => c.page), 1);
    const totalChars = chunks.reduce((sum, c) => sum + c.text.length, 0);

    DOCUMENTS_MAP.set(docId, {
      docId,
      ownerId: PUBLIC_CORPUS_ORG,
      orgId: PUBLIC_CORPUS_ORG,
      docTitle: first.docTitle,
      fileName: `${docId.toLowerCase()}.json`,
      fileType: 'BUILT_IN',
      docType: first.docType,
      defaultCategory: first.clauseCategory,
      planTier: first.planTier,
      chunkCount: chunks.length,
      pageCount: maxPage,
      charCount: totalChars,
      status: 'INDEXED',
      qdrantSync: 'LOCAL_ONLY',
      qdrantMessage: 'Indexed in built-in hybrid vector store.',
      isBuiltIn: true,
      uploadedAt: now,
      processingMs: 4,
      stagesCompleted: [
        {
          stage: 'INDEXED',
          label: 'Pre-indexed built-in corpus',
          completedAt: now,
          detail: `${chunks.length} policy clauses loaded into BM25 + Dense index.`,
        },
      ],
    });
  }
}

seedBuiltInDocuments();

function extractKeyTermsFromText(text: string, sectionRef: string): string[] {
  const terms = new Set<string>();
  if (sectionRef && !sectionRef.startsWith('Paragraph')) {
    terms.add(sectionRef);
  }

  const icdMatches = text.match(/\b[A-Z]\d{2}(?:\.\d+)?\b/g) ?? [];
  icdMatches.slice(0, 4).forEach((m) => terms.add(m));

  const kesMatches = text.match(/(?:KES|USD|\$)\s?[\d,]+(?:\.\d+)?/gi) ?? [];
  kesMatches.slice(0, 4).forEach((m) => terms.add(m.trim()));

  const durationMatches =
    text.match(/\b\d+[\s-]*(?:day|days|month|months|year|years|hour|hours)\b/gi) ?? [];
  durationMatches.slice(0, 4).forEach((m) => terms.add(m.trim()));

  return Array.from(terms).slice(0, 10);
}

async function extractPagesFromInput(params: {
  fileName: string;
  fileType: DocumentRecord['fileType'];
  contentBase64?: string;
  rawText?: string;
}): Promise<string[]> {
  const { fileType, contentBase64, rawText } = params;

  if (fileType === 'PDF') {
    if (!contentBase64) {
      throw new Error('PDF upload missing base64 file content.');
    }
    const buf = Buffer.from(contentBase64, 'base64');
    if (buf.byteLength === 0) {
      throw new Error('Uploaded PDF file is empty.');
    }
    const uint8 = new Uint8Array(buf);
    const extracted = await extractText(uint8, { mergePages: false });
    const pages = Array.isArray(extracted.text)
      ? extracted.text.map((p) => p.trim()).filter(Boolean)
      : [String(extracted.text ?? '').trim()].filter(Boolean);

    if (pages.length === 0) {
      throw new Error(
        'No extractable text found in PDF. If this is a scanned image PDF, run OCR or paste extracted text.'
      );
    }
    return pages;
  }

  let decoded = rawText?.trim() ?? '';
  if (!decoded && contentBase64) {
    decoded = Buffer.from(contentBase64, 'base64').toString('utf8').trim();
  }

  if (!decoded) {
    throw new Error('Document contains no readable text.');
  }

  if (fileType === 'JSON') {
    try {
      const parsed = JSON.parse(decoded);
      if (Array.isArray(parsed)) {
        return parsed.map((item, idx) =>
          typeof item === 'string'
            ? item
            : `Record ${idx + 1}: ${Object.entries(item as Record<string, unknown>)
                .map(([k, v]) => `${k}: ${String(v)}`)
                .join(' | ')}`
        );
      }
      if (typeof parsed === 'object' && parsed !== null) {
        return [
          Object.entries(parsed as Record<string, unknown>)
            .map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`)
            .join('\n\n'),
        ];
      }
    } catch {
      // Fall back to raw text splitting
    }
  }

  if (fileType === 'CSV') {
    const parseCsvLine = (line: string): string[] => {
      const cells: string[] = [];
      let current = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') {
            current += '"';
            i++;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (ch === ',' && !inQuotes) {
          cells.push(current.trim());
          current = '';
        } else {
          current += ch;
        }
      }
      cells.push(current.trim());
      return cells;
    };

    const lines = decoded
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length >= 2) {
      const headers = parseCsvLine(lines[0]);
      const blocks: string[] = [];
      for (let i = 1; i < lines.length; i += 4) {
        const group = lines.slice(i, i + 4).map((row) => {
          const cols = parseCsvLine(row);
          return cols
            .map((val, idx) => `${headers[idx] || `Col ${idx + 1}`}: ${val}`)
            .join(' | ');
        });
        blocks.push(group.join('\n'));
      }
      return blocks;
    }
  }

  // Split TXT / MD / PASTE on explicit page breaks if present
  return decoded
    .split(/\f+/)
    .map((p) => p.trim())
    .filter(Boolean);
}

function chunkPagesIntoClauses(params: {
  docId: string;
  ownerId: string;
  orgId: string;
  docTitle: string;
  docType: Exclude<DocTypeFilter, 'ALL'>;
  defaultCategory: Exclude<ClauseCategory, 'ALL'>;
  planTier: string;
  pages: string[];
}): PolicyChunk[] {
  const {
    docId,
    ownerId,
    orgId,
    docTitle,
    docType,
    defaultCategory,
    planTier,
    pages,
  } = params;
  const chunks: PolicyChunk[] = [];
  let seq = 1;

  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const pageNum = pIdx + 1;
    const pageText = pages[pIdx].replace(/\r\n/g, '\n').trim();
    if (!pageText) continue;

    // Split by Section / Clause / Article / Markdown headings first
    const headingRegex =
      /(?=^(?:Section|Clause|Article|Part)\s+\d+(?:\.\d+)*(?:\([a-z0-9]+\))?|^#{1,3}\s+)/gim;
    let rawBlocks = pageText
      .split(headingRegex)
      .map((b) => b.trim())
      .filter((b) => b.length >= 25);

    if (rawBlocks.length === 0) {
      rawBlocks = [pageText];
    }

    // Sub-chunk long blocks into ~750 char windows with sentence awareness
    const refinedBlocks: string[] = [];
    for (const block of rawBlocks) {
      if (block.length <= 850) {
        refinedBlocks.push(block);
      } else {
        const paragraphs = block
          .split(/\n{2,}/)
          .map((p) => p.trim())
          .filter(Boolean);
        let buffer = '';
        for (const para of paragraphs) {
          if ((buffer + '\n\n' + para).length > 800 && buffer.length >= 120) {
            refinedBlocks.push(buffer.trim());
            buffer = para;
          } else {
            buffer = buffer ? `${buffer}\n\n${para}` : para;
          }
        }
        if (buffer.trim()) refinedBlocks.push(buffer.trim());
      }
    }

    for (const textBlock of refinedBlocks) {
      const secMatch = textBlock.match(
        /^(?:Section|Clause|Article)\s+\d+(?:\.\d+)*(?:\([a-z0-9]+\))?/i
      );
      const mdMatch = textBlock.match(/^#{1,3}\s+([^\n]{3,50})/);
      const sectionRef = secMatch
        ? secMatch[0].trim()
        : mdMatch
          ? mdMatch[1].trim()
          : `Section ${pageNum}.${seq}`;

      const cleanText = textBlock.replace(/^#{1,3}\s+/, '').trim();
      if (isLowValueBoilerplateChunk(cleanText)) {
        continue;
      }
      const shortPrefix = docId.replace(/[^A-Z0-9]/gi, '').slice(0, 8).toUpperCase();

      chunks.push({
        chunkId: `${shortPrefix}-C${String(seq).padStart(3, '0')}`,
        docId,
        ownerId,
        orgId,
        docTitle,
        docType,
        clauseCategory: defaultCategory,
        sectionRef,
        page: pageNum,
        planTier,
        text: cleanText,
        keyTerms: extractKeyTermsFromText(cleanText, sectionRef),
      });
      seq++;
    }
  }

  return chunks;
}

function appendStage(
  docId: string,
  stage: ProcessingStage,
  label: string,
  detail: string
) {
  const existing = DOCUMENTS_MAP.get(docId);
  if (!existing) return;
  existing.status = stage;
  existing.stagesCompleted = [
    ...existing.stagesCompleted,
    {
      stage,
      label,
      completedAt: new Date().toISOString(),
      detail,
    },
  ];
}

async function processQueuedDocumentJob(input: PdfIngestionJobPayload): Promise<void> {
  const { docId, orgId, ownerId } = input;
  const t0 = performance.now();
  try {
    await new Promise((r) => setTimeout(r, 60));
    appendStage(
      docId,
      'EXTRACTING',
      'Extracting document text',
      `Reading ${input.fileType} content from ${input.fileName}...`
    );
    const pages = await extractPagesFromInput({
      fileName: input.fileName,
      fileType: input.fileType,
      contentBase64: input.fileBufferBase64,
      rawText: input.rawText,
    });
    const charCount = pages.reduce((s, p) => s + p.length, 0);

    const recAfterExtract = DOCUMENTS_MAP.get(docId);
    if (recAfterExtract) {
      recAfterExtract.pageCount = pages.length;
      recAfterExtract.charCount = charCount;
    }

    await new Promise((r) => setTimeout(r, 80));
    appendStage(
      docId,
      'CHUNKING',
      'Clause-aware chunking',
      `Extracted ${pages.length} page(s) (${charCount.toLocaleString()} chars). Splitting by policy section headers...`
    );

    const chunks = chunkPagesIntoClauses({
      docId,
      ownerId,
      orgId,
      docTitle: input.docTitle,
      docType: input.docType,
      defaultCategory: input.defaultCategory,
      planTier: input.planTier,
      pages,
    });

    if (chunks.length === 0) {
      throw new Error('Document produced 0 readable policy clauses.');
    }

    await new Promise((r) => setTimeout(r, 80));
    appendStage(
      docId,
      'VECTORIZING',
      'Building Neural Dense + BM25 vectors',
      `Tokenized ${chunks.length} clause chunks and queued vectorization (org: ${orgId}).`
    );
    addChunksToIndex(docId, chunks, orgId, ownerId);

    const recAfterVec = DOCUMENTS_MAP.get(docId);
    if (recAfterVec) {
      recAfterVec.chunkCount = chunks.length;
    }

    await new Promise((r) => setTimeout(r, 60));
    appendStage(
      docId,
      'INDEXING_QDRANT',
      'Syncing to Qdrant Vector DB',
      'Embedding with Gemini Embedding-2 and upserting org-scoped vectors...'
    );

    let qSync: DocumentRecord['qdrantSync'] = 'LOCAL_ONLY';
    let qMsg = 'Indexed in local hybrid vector store (QDRANT_URL not configured).';

    try {
      const upRes = await upsertChunksToQdrant(docId, chunks);
      qSync = upRes.synced ? 'SYNCED' : 'LOCAL_ONLY';
      qMsg = upRes.message;
    } catch (qErr) {
      qSync = 'QDRANT_ERROR';
      qMsg =
        qErr instanceof Error
          ? `Qdrant sync failed (kept in local store): ${qErr.message}`
          : 'Qdrant sync failed.';
    }

    const finalRec = DOCUMENTS_MAP.get(docId);
    if (finalRec) {
      finalRec.qdrantSync = qSync;
      finalRec.qdrantMessage = qMsg;
      finalRec.processingMs = Math.max(1, Math.round(performance.now() - t0));
    }
    appendStage(docId, 'INDEXED', 'Processing complete', qMsg);
    await bumpCorpusVersion(PUBLIC_CORPUS_ORG);
    if (orgId !== PUBLIC_CORPUS_ORG) await bumpCorpusVersion(orgId);
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Document processing failed unexpectedly.';
    const failRec = DOCUMENTS_MAP.get(docId);
    if (failRec) {
      failRec.errorMessage = msg;
      failRec.processingMs = Math.max(1, Math.round(performance.now() - t0));
    }
    appendStage(docId, 'FAILED', 'Processing failed', msg);
    await bumpCorpusVersion(PUBLIC_CORPUS_ORG);
    if (orgId !== PUBLIC_CORPUS_ORG) await bumpCorpusVersion(orgId);
  }
}

initPdfWorkerQueue(processQueuedDocumentJob);

export async function startDocumentUploadJob(input: {
  ownerId: string;
  orgId: string;
  fileName: string;
  fileType: DocumentRecord['fileType'];
  docTitle: string;
  docType: Exclude<DocTypeFilter, 'ALL'>;
  defaultCategory: Exclude<ClauseCategory, 'ALL'>;
  planTier: string;
  fileBufferBase64?: string;
  rawText?: string;
}): Promise<{ document: DocumentRecord; queueMode: 'BULLMQ_REDIS' | 'LOCAL_ASYNC_WORKER' }> {
  const docId = `DOC-${Date.now().toString(36).toUpperCase()}-${Math.random()
    .toString(36)
    .slice(2, 5)
    .toUpperCase()}`;

  const now = new Date().toISOString();
  const docTitle = formatReadableDocTitle(input.docTitle.trim() || input.fileName);
  const planTier = input.planTier.trim() || 'ALL TIERS';

  const initialRecord: DocumentRecord = {
    docId,
    ownerId: input.ownerId,
    orgId: input.orgId,
    docTitle,
    fileName: input.fileName,
    fileType: input.fileType,
    docType: input.docType,
    defaultCategory: input.defaultCategory,
    planTier,
    chunkCount: 0,
    pageCount: 0,
    charCount: 0,
    status: 'QUEUED',
    qdrantSync: 'LOCAL_ONLY',
    isBuiltIn: false,
    uploadedAt: now,
    processingMs: 0,
    stagesCompleted: [
      {
        stage: 'QUEUED',
        label: 'Upload received & queued',
        completedAt: now,
        detail: `Queued ${input.fileName} (${input.fileType}) for async worker processing.`,
      },
    ],
  };

  DOCUMENTS_MAP.set(docId, initialRecord);

  const queueMode = await enqueuePdfIngestionJob({
    docId,
    ownerId: input.ownerId,
    orgId: input.orgId,
    fileName: input.fileName,
    fileType: input.fileType,
    docTitle,
    docType: input.docType,
    defaultCategory: input.defaultCategory,
    planTier,
    fileBufferBase64: input.fileBufferBase64,
    rawText: input.rawText,
  });

  return { document: initialRecord, queueMode };
}

const hydratedTenants = new Set<string>();

async function hydrateDocumentsFromQdrantForTenant(orgId: string) {
  if (hydratedTenants.has(orgId)) return;
  hydratedTenants.add(orgId);

  const cfg = getQdrantConfig();
  if (cfg.mode !== 'QDRANT_CLOUD_REST') return;

  try {
    const remoteChunks = await scrollQdrantChunks(2000);
    if (remoteChunks.length === 0) return;

    const grouped = new Map<string, PolicyChunk[]>();
    for (const c of remoteChunks) {
      const cOrg = c.orgId ?? PUBLIC_CORPUS_ORG;
      if (cOrg !== PUBLIC_CORPUS_ORG && cOrg !== orgId) {
        continue;
      }
      const id = c.docId ?? `QDRANT-${c.docType}`;
      const arr = grouped.get(id) ?? [];
      arr.push(c);
      grouped.set(id, arr);
    }

    const now = new Date().toISOString();
    for (const [docId, chunks] of grouped.entries()) {
      const existing = DOCUMENTS_MAP.get(docId);
      if (existing) {
        existing.qdrantSync = 'SYNCED';
        existing.qdrantMessage = `Verified ${chunks.length} vectors stored in Qdrant Cloud.`;
        continue;
      }

      const first = chunks[0];
      const maxPage = Math.max(...chunks.map((c) => c.page), 1);
      const charCount = chunks.reduce((s, c) => s + c.text.length, 0);
      const chunkOrg = first.orgId ?? PUBLIC_CORPUS_ORG;
      const chunkOwner = first.ownerId ?? chunkOrg;

      addChunksToIndex(docId, chunks, chunkOrg, chunkOwner);
      DOCUMENTS_MAP.set(docId, {
        docId,
        ownerId: chunkOwner,
        orgId: chunkOrg,
        docTitle: first.docTitle,
        fileName: `${docId.toLowerCase()}.qdrant`,
        fileType: 'TXT',
        docType: first.docType,
        defaultCategory: first.clauseCategory,
        planTier: first.planTier,
        chunkCount: chunks.length,
        pageCount: maxPage,
        charCount,
        status: 'INDEXED',
        qdrantSync: 'SYNCED',
        qdrantMessage: `Restored ${chunks.length} vectors from Qdrant Cloud (${cfg.collectionName}).`,
        isBuiltIn: chunkOrg === PUBLIC_CORPUS_ORG && docId.startsWith('BUILTIN-'),
        uploadedAt: now,
        processingMs: 1,
        stagesCompleted: [
          {
            stage: 'INDEXED',
            label: 'Restored from Qdrant Cloud',
            completedAt: now,
            detail: `Hydrated ${chunks.length} persisted vectors from collection "${cfg.collectionName}".`,
          },
        ],
      });
    }
  } catch {
    hydratedTenants.delete(orgId);
  }
}

function isDocVisibleToOrg(doc: DocumentRecord, orgId: string): boolean {
  const docOrg = doc.orgId ?? PUBLIC_CORPUS_ORG;
  return docOrg === PUBLIC_CORPUS_ORG || docOrg === orgId;
}

export async function listDocumentsWithCounts(orgId: string) {
  await hydrateDocumentsFromQdrantForTenant(orgId);
  const counts = getCorpusCounts(orgId);
  const qdrantStatus = await checkQdrantStatus(false);
  const docs = Array.from(DOCUMENTS_MAP.values())
    .filter((doc) => isDocVisibleToOrg(doc, orgId))
    .sort((a, b) => {
      if (a.isBuiltIn !== b.isBuiltIn) return a.isBuiltIn ? 1 : -1;
      return b.uploadedAt.localeCompare(a.uploadedAt);
    });

  return {
    documents: docs,
    totalChunks: counts.totalChunks,
    countsByDocType: counts.countsByDocType,
    qdrantStatus,
  };
}

export async function getDocumentDetail(
  docId: string,
  orgId: string
): Promise<DocumentDetailResponse | null> {
  if (!DOCUMENTS_MAP.has(docId)) {
    await hydrateDocumentsFromQdrantForTenant(orgId);
  }
  const doc = DOCUMENTS_MAP.get(docId);
  if (!doc || !isDocVisibleToOrg(doc, orgId)) return null;
  const chunks = getChunksForDocument(docId, orgId);
  return { document: doc, chunks };
}

export async function deleteDocumentById(
  docId: string,
  actorUid: string,
  isAdmin = false
): Promise<{
  deleted: boolean;
  forbidden?: boolean;
  removedChunks: number;
  qdrantMessage: string;
}> {
  if (!DOCUMENTS_MAP.has(docId)) {
    await hydrateDocumentsFromQdrantForTenant(actorUid);
  }
  const doc = DOCUMENTS_MAP.get(docId);
  if (!doc) {
    return { deleted: false, removedChunks: 0, qdrantMessage: 'Document not found.' };
  }
  const docOrg = doc.orgId ?? PUBLIC_CORPUS_ORG;
  const docOwner = doc.ownerId ?? PUBLIC_CORPUS_ORG;
  if (doc.isBuiltIn) {
    return {
      deleted: false,
      forbidden: true,
      removedChunks: 0,
      qdrantMessage: 'Built-in policy handbooks cannot be deleted.',
    };
  }
  if (!isAdmin && (docOwner === PUBLIC_CORPUS_ORG || docOwner !== actorUid)) {
    return {
      deleted: false,
      forbidden: true,
      removedChunks: 0,
      qdrantMessage:
        docOwner === PUBLIC_CORPUS_ORG
          ? 'Pre-seeded shared corpus documents cannot be deleted.'
          : 'Only the user who uploaded this shared document (or an admin) can delete it.',
    };
  }

  const removedChunks = removeDocumentChunksFromIndex(docId, docOrg);
  DOCUMENTS_MAP.delete(docId);
  await bumpCorpusVersion(PUBLIC_CORPUS_ORG);
  if (docOrg !== PUBLIC_CORPUS_ORG) {
    await bumpCorpusVersion(docOrg);
  }

  let qdrantMessage = 'Removed from local hybrid vector store.';
  try {
    const qRes = await deleteDocumentFromQdrant(docId, docOrg);
    qdrantMessage = qRes.message;
  } catch (err) {
    qdrantMessage =
      err instanceof Error
        ? `Removed locally; Qdrant delete warning: ${err.message}`
        : 'Removed locally; Qdrant delete skipped.';
  }

  return { deleted: true, removedChunks, qdrantMessage };
}

export async function syncAllIndexedChunksToQdrant(orgId: string): Promise<{
  syncedCount: number;
  message: string;
}> {
  const visibleChunks = getAllIndexedChunks(orgId);
  const res = await upsertChunksToQdrant('CORPUS_SYNC', visibleChunks);
  if (!res.synced) {
    throw new Error(res.message);
  }

  for (const doc of DOCUMENTS_MAP.values()) {
    if (doc.status === 'INDEXED' && isDocVisibleToOrg(doc, orgId)) {
      doc.qdrantSync = 'SYNCED';
      doc.qdrantMessage = `Synced (${doc.chunkCount} vectors) in Qdrant Cloud.`;
    }
  }
  await bumpCorpusVersion(orgId);

  return {
    syncedCount: res.count,
    message: res.message,
  };
}
