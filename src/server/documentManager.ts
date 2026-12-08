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
  getAllIndexedChunks,
  getChunksForDocument,
  getCorpusCounts,
  removeDocumentChunksFromIndex,
} from './hybridEngine.js';
import {
  checkQdrantStatus,
  deleteDocumentFromQdrant,
  getQdrantConfig,
  scrollQdrantChunks,
  upsertChunksToQdrant,
} from './qdrantClient.js';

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
    const lines = decoded
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length >= 2) {
      const headers = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
      const blocks: string[] = [];
      for (let i = 1; i < lines.length; i += 4) {
        const group = lines.slice(i, i + 4).map((row) => {
          const cols = row.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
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
  docTitle: string;
  docType: Exclude<DocTypeFilter, 'ALL'>;
  defaultCategory: Exclude<ClauseCategory, 'ALL'>;
  planTier: string;
  pages: string[];
}): PolicyChunk[] {
  const { docId, docTitle, docType, defaultCategory, planTier, pages } = params;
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
      const shortPrefix = docId.replace(/[^A-Z0-9]/gi, '').slice(0, 8).toUpperCase();

      chunks.push({
        chunkId: `${shortPrefix}-C${String(seq).padStart(3, '0')}`,
        docId,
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

export function startDocumentUploadJob(input: {
  fileName: string;
  fileType: DocumentRecord['fileType'];
  docTitle: string;
  docType: Exclude<DocTypeFilter, 'ALL'>;
  defaultCategory: Exclude<ClauseCategory, 'ALL'>;
  planTier: string;
  contentBase64?: string;
  rawText?: string;
}): DocumentRecord {
  const docId = `DOC-${Date.now().toString(36).toUpperCase()}-${Math.random()
    .toString(36)
    .slice(2, 5)
    .toUpperCase()}`;

  const now = new Date().toISOString();
  const initialRecord: DocumentRecord = {
    docId,
    docTitle: input.docTitle.trim() || input.fileName,
    fileName: input.fileName,
    fileType: input.fileType,
    docType: input.docType,
    defaultCategory: input.defaultCategory,
    planTier: input.planTier.trim() || 'ALL TIERS',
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
        detail: `Queued ${input.fileName} (${input.fileType}) for processing.`,
      },
    ],
  };

  DOCUMENTS_MAP.set(docId, initialRecord);

  // Run async staged pipeline so client can observe real processing progression
  void (async () => {
    const t0 = performance.now();
    try {
      await new Promise((r) => setTimeout(r, 80));
      appendStage(
        docId,
        'EXTRACTING',
        'Extracting document text',
        `Reading ${input.fileType} content from ${input.fileName}...`
      );
      const pages = await extractPagesFromInput(input);
      const charCount = pages.reduce((s, p) => s + p.length, 0);

      const recAfterExtract = DOCUMENTS_MAP.get(docId);
      if (recAfterExtract) {
        recAfterExtract.pageCount = pages.length;
        recAfterExtract.charCount = charCount;
      }

      await new Promise((r) => setTimeout(r, 120));
      appendStage(
        docId,
        'CHUNKING',
        'Clause-aware chunking',
        `Extracted ${pages.length} page(s) (${charCount.toLocaleString()} chars). Splitting by policy section headers...`
      );

      const chunks = chunkPagesIntoClauses({
        docId,
        docTitle: initialRecord.docTitle,
        docType: input.docType,
        defaultCategory: input.defaultCategory,
        planTier: initialRecord.planTier,
        pages,
      });

      if (chunks.length === 0) {
        throw new Error('Document produced 0 readable policy clauses.');
      }

      await new Promise((r) => setTimeout(r, 120));
      appendStage(
        docId,
        'VECTORIZING',
        'Building Dense + BM25 IDF vectors',
        `Tokenized ${chunks.length} clause chunks and rebuilt BM25 IDF + Dense concept index.`
      );
      addChunksToIndex(docId, chunks);

      const recAfterVec = DOCUMENTS_MAP.get(docId);
      if (recAfterVec) {
        recAfterVec.chunkCount = chunks.length;
      }

      await new Promise((r) => setTimeout(r, 80));
      appendStage(
        docId,
        'INDEXING_QDRANT',
        'Syncing to Qdrant Vector DB',
        'Checking Qdrant cluster configuration and upserting named vectors...'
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
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Document processing failed unexpectedly.';
      const failRec = DOCUMENTS_MAP.get(docId);
      if (failRec) {
        failRec.errorMessage = msg;
        failRec.processingMs = Math.max(1, Math.round(performance.now() - t0));
      }
      appendStage(docId, 'FAILED', 'Processing failed', msg);
    }
  })();

  return initialRecord;
}

let hydratedFromQdrant = false;

async function hydrateDocumentsFromQdrantOnce() {
  if (hydratedFromQdrant) return;
  hydratedFromQdrant = true;

  const cfg = getQdrantConfig();
  if (cfg.mode !== 'QDRANT_CLOUD_REST') return;

  try {
    const remoteChunks = await scrollQdrantChunks(2000);
    if (remoteChunks.length === 0) return;

    const grouped = new Map<string, PolicyChunk[]>();
    for (const c of remoteChunks) {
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

      addChunksToIndex(docId, chunks);
      DOCUMENTS_MAP.set(docId, {
        docId,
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
        isBuiltIn: false,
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
    // Allow retry on subsequent list if Qdrant was temporarily unavailable
    hydratedFromQdrant = false;
  }
}

export async function listDocumentsWithCounts() {
  await hydrateDocumentsFromQdrantOnce();
  const counts = getCorpusCounts();
  const qdrantStatus = await checkQdrantStatus(false);
  const docs = Array.from(DOCUMENTS_MAP.values()).sort((a, b) => {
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

export function getDocumentDetail(docId: string): DocumentDetailResponse | null {
  const doc = DOCUMENTS_MAP.get(docId);
  if (!doc) return null;
  const chunks = getChunksForDocument(docId);
  return { document: doc, chunks };
}

export async function deleteDocumentById(docId: string): Promise<{
  deleted: boolean;
  removedChunks: number;
  qdrantMessage: string;
}> {
  const doc = DOCUMENTS_MAP.get(docId);
  if (!doc) {
    return { deleted: false, removedChunks: 0, qdrantMessage: 'Document not found.' };
  }

  const removedChunks = removeDocumentChunksFromIndex(docId);
  DOCUMENTS_MAP.delete(docId);

  let qdrantMessage = 'Removed from local hybrid vector store.';
  try {
    const qRes = await deleteDocumentFromQdrant(docId);
    qdrantMessage = qRes.message;
  } catch (err) {
    qdrantMessage =
      err instanceof Error
        ? `Removed locally; Qdrant delete warning: ${err.message}`
        : 'Removed locally; Qdrant delete skipped.';
  }

  return { deleted: true, removedChunks, qdrantMessage };
}

export async function syncAllIndexedChunksToQdrant(): Promise<{
  syncedCount: number;
  message: string;
}> {
  const all = getAllIndexedChunks();
  const res = await upsertChunksToQdrant('CORPUS_SYNC', all);
  if (!res.synced) {
    throw new Error(res.message);
  }

  for (const doc of DOCUMENTS_MAP.values()) {
    if (doc.status === 'INDEXED') {
      doc.qdrantSync = 'SYNCED';
      doc.qdrantMessage = `Synced (${doc.chunkCount} vectors) in Qdrant Cloud.`;
    }
  }

  return {
    syncedCount: res.count,
    message: res.message,
  };
}
