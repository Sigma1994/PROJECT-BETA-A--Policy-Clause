import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { createServer as createViteServer } from 'vite';

dotenv.config({ quiet: true });
if (fs.existsSync(path.resolve(process.cwd(), '.env.local'))) {
  dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), override: false, quiet: true });
}
import { optionalAuth, requireAuth, type AuthRequest } from './src/middleware/auth.js';
import {
  getCachedJson,
  getCorpusVersion,
  setCachedJson,
} from './src/server/cacheStore.js';
import { EVAL_BENCHMARK_DATASET, POLICY_CORPUS } from './src/server/policyCorpus.js';
import {
  getAllIndexedChunks,
  PUBLIC_CORPUS_ORG,
  retrieveChunks,
  retrieveMultiQueryChunks,
  runBenchmarkSuite,
} from './src/server/hybridEngine.js';
import {
  deleteDocumentById,
  getDocumentDetail,
  listDocumentsWithCounts,
  startDocumentUploadJob,
  syncAllIndexedChunksToQdrant,
} from './src/server/documentManager.js';
import {
  checkQdrantStatus,
  getQdrantConfig,
  searchQdrantDirect,
} from './src/server/qdrantClient.js';
import {
  auditEvaluationFaithfulness,
  decomposeQuery,
  summarizeEvalDiagnostics,
  synthesizeGroundedAnswer,
} from './src/server/geminiService.js';
import type {
  ClauseCategory,
  DocTypeFilter,
  DocumentRecord,
  EvalQueryPair,
  PolicyChunk,
  RetrievalMode,
  RetrievedChunk,
  SearchResponse,
} from './src/types/rag.js';

const PORT =
  process.env.NODE_ENV === 'production' && process.env.PORT
    ? Number(process.env.PORT) || 3000
    : 3000;

const VALID_CATEGORIES = new Set<ClauseCategory>([
  'ALL',
  'Waiting Periods',
  'Exclusions',
  'Outpatient/Inpatient Limits',
  'Subrogation',
]);

const VALID_DOC_TYPES = new Set<DocTypeFilter>([
  'ALL',
  'HEALTH_POLICY',
  'MOTOR_POLICY',
  'GROUP_LIFE',
  'CLAIMS_SOP',
]);

const VALID_MODES = new Set<RetrievalMode>([
  'HYBRID',
  'DENSE',
  'SPARSE',
  'LIVE_QDRANT',
]);

function validateQdrantBackendUrl(rawUrl: string | undefined): URL | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function normalizeExternalQdrantChunks(payload: unknown): RetrievedChunk[] {
  const obj = (payload && typeof payload === 'object' ? payload : {}) as Record<
    string,
    unknown
  >;
  const rawResults = Array.isArray(obj.results)
    ? obj.results
    : Array.isArray(obj.chunks)
      ? obj.chunks
      : Array.isArray(payload)
        ? payload
        : [];

  return rawResults.slice(0, 5).map((item, idx) => {
    const rec = (item && typeof item === 'object' ? item : {}) as Record<
      string,
      unknown
    >;
    const chunkObj = (
      rec.chunk && typeof rec.chunk === 'object' ? rec.chunk : rec
    ) as Record<string, unknown>;

    const chunk: PolicyChunk = {
      chunkId: String(chunkObj.chunkId ?? chunkObj.chunk_id ?? `QDRANT-${idx + 1}`),
      docTitle: String(
        chunkObj.docTitle ?? chunkObj.doc_title ?? 'External Qdrant Policy Document'
      ),
      docType: (['HEALTH_POLICY', 'MOTOR_POLICY', 'GROUP_LIFE', 'CLAIMS_SOP'].includes(
        String(chunkObj.docType ?? chunkObj.doc_type)
      )
        ? String(chunkObj.docType ?? chunkObj.doc_type)
        : 'HEALTH_POLICY') as PolicyChunk['docType'],
      clauseCategory: ([
        'Waiting Periods',
        'Exclusions',
        'Outpatient/Inpatient Limits',
        'Subrogation',
      ].includes(String(chunkObj.clauseCategory ?? chunkObj.clause_category))
        ? String(chunkObj.clauseCategory ?? chunkObj.clause_category)
        : 'Outpatient/Inpatient Limits') as PolicyChunk['clauseCategory'],
      sectionRef: String(chunkObj.sectionRef ?? chunkObj.section_ref ?? 'Section N/A'),
      page: Number(chunkObj.page ?? 1),
      planTier: String(chunkObj.planTier ?? chunkObj.plan_tier ?? 'ALL TIERS'),
      text: String(chunkObj.text ?? chunkObj.content ?? ''),
      keyTerms: Array.isArray(chunkObj.keyTerms)
        ? chunkObj.keyTerms.map(String)
        : [],
    };

    const scoreVal = Number(rec.rerankScore ?? rec.score ?? 0.5);
    return {
      chunk,
      rank: idx + 1,
      denseScore: Number(rec.denseScore ?? rec.dense_score ?? scoreVal),
      sparseScore: Number(rec.sparseScore ?? rec.sparse_score ?? scoreVal),
      rrfScore: Number(rec.rrfScore ?? rec.rrf_score ?? scoreVal),
      rerankScore: scoreVal,
      matchedKeywords: Array.isArray(rec.matchedKeywords)
        ? rec.matchedKeywords.map(String)
        : [],
    };
  });
}

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

const searchLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: (req) => ((req as AuthRequest).user ? 60 : 25),
  standardHeaders: true,
  legacyHeaders: false,
  validate: { xForwardedForHeader: false, ip: false },
  keyGenerator: (req) => (req as AuthRequest).user?.uid || `public:${req.ip || 'anon'}`,
  message: { error: 'Search rate limit exceeded. Please retry shortly.' },
});

const uploadLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { xForwardedForHeader: false },
  keyGenerator: (req) => (req as AuthRequest).user?.uid || 'anon',
  message: { error: 'Document upload rate limit exceeded (15/min). Please wait before uploading again.' },
});

async function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));

  // -----------------------------------------------------------------------
  // GET /api/qdrant-status
  // -----------------------------------------------------------------------
  app.get('/api/qdrant-status', optionalAuth, async (req: AuthRequest, res: Response) => {
    const probe = req.query.probe === 'true';
    const payload = await checkQdrantStatus(probe);
    return res.json(payload);
  });

  // -----------------------------------------------------------------------
  // Document Processing & Qdrant Vector Index Management (Org-Isolated)
  // -----------------------------------------------------------------------
  app.get('/api/documents', optionalAuth, async (req: AuthRequest, res: Response) => {
    const orgId = req.user ? req.user.orgId || req.user.uid : PUBLIC_CORPUS_ORG;
    const data = await listDocumentsWithCounts(orgId);
    return res.json(data);
  });

  app.get('/api/documents/:docId', optionalAuth, async (req: AuthRequest, res: Response) => {
    const orgId = req.user ? req.user.orgId || req.user.uid : PUBLIC_CORPUS_ORG;
    const detail = await getDocumentDetail(String(req.params.docId || ''), orgId);
    if (!detail) {
      return res.status(404).json({ error: 'Document not found.' });
    }
    return res.json(detail);
  });

  app.post(
    '/api/documents/upload',
    requireAuth,
    uploadLimiter,
    uploadMiddleware.single('file'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ownerId = req.user!.uid;
        // Uploaded documents are shared across the entire RAG pipeline for all users & reviewers,
        // while ownerId records who uploaded the file for deletion permissions.
        const orgId = PUBLIC_CORPUS_ORG;
        const body = (req.body ?? {}) as Record<string, unknown>;
        const uploadedFile = req.file;

        const fileName = uploadedFile?.originalname
          ? uploadedFile.originalname.trim().slice(0, 180)
          : typeof body.fileName === 'string' && body.fileName.trim()
            ? body.fileName.trim().slice(0, 180)
            : 'uploaded-policy.txt';

        const docTitle =
          typeof body.docTitle === 'string' && body.docTitle.trim()
            ? body.docTitle.trim().slice(0, 180)
            : fileName;

        const inferredExt = uploadedFile?.originalname
          ? path.extname(uploadedFile.originalname).replace('.', '').toUpperCase()
          : '';
        const rawFileType = String(
          body.fileType ?? (inferredExt || (uploadedFile?.mimetype === 'application/pdf' ? 'PDF' : 'TXT'))
        ).toUpperCase();
        const allowedTypes = new Set(['PDF', 'TXT', 'MD', 'CSV', 'JSON', 'PASTE']);
        const fileType = (
          allowedTypes.has(rawFileType) ? rawFileType : 'TXT'
        ) as DocumentRecord['fileType'];

        const rawDocType = String(body.docType ?? 'HEALTH_POLICY');
        const docType = (
          VALID_DOC_TYPES.has(rawDocType as DocTypeFilter) && rawDocType !== 'ALL'
            ? rawDocType
            : 'HEALTH_POLICY'
        ) as Exclude<DocTypeFilter, 'ALL'>;

        const rawCat = String(body.defaultCategory ?? 'Outpatient/Inpatient Limits');
        const defaultCategory = (
          VALID_CATEGORIES.has(rawCat as ClauseCategory) && rawCat !== 'ALL'
            ? rawCat
            : 'Outpatient/Inpatient Limits'
        ) as Exclude<ClauseCategory, 'ALL'>;

        const planTier =
          typeof body.planTier === 'string' && body.planTier.trim()
            ? body.planTier.trim().slice(0, 80)
            : 'ALL TIERS';

        const fileBufferBase64 = uploadedFile
          ? uploadedFile.buffer.toString('base64')
          : typeof body.contentBase64 === 'string'
            ? body.contentBase64
            : undefined;
        const rawText = typeof body.rawText === 'string' ? body.rawText : undefined;

        if (!fileBufferBase64 && (!rawText || !rawText.trim())) {
          return res.status(400).json({
            error: 'Please provide a valid multipart file upload or paste policy wording text.',
          });
        }

        const { document, queueMode } = await startDocumentUploadJob({
          ownerId,
          orgId,
          fileName,
          fileType,
          docTitle,
          docType,
          defaultCategory,
          planTier,
          fileBufferBase64,
          rawText,
        });

        return res.status(202).json({ document, queueMode });
      } catch (err) {
        return res.status(400).json({
          error: err instanceof Error ? err.message : 'Invalid document upload payload.',
        });
      }
    }
  );

  app.delete('/api/documents/:docId', requireAuth, async (req: AuthRequest, res: Response) => {
    const docId = String(req.params.docId || '').trim();
    const actorUid = req.user!.uid;
    const isAdmin =
      req.user?.token?.email_verified === true &&
      req.user?.email?.toLowerCase() === 'davey.king254@gmail.com';
    if (!docId) {
      return res.status(400).json({ error: 'Document ID is required.' });
    }
    const result = await deleteDocumentById(docId, actorUid, isAdmin);
    if (result.forbidden) {
      return res.status(403).json({ error: result.qdrantMessage });
    }
    if (!result.deleted) {
      return res.status(404).json({ error: 'Document not found.' });
    }
    return res.json(result);
  });

  app.post('/api/qdrant/sync', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const cfg = getQdrantConfig();
      if (cfg.mode !== 'QDRANT_CLOUD_REST') {
        return res.status(503).json({
          error:
            'QDRANT_URL and QDRANT_API_KEY must be configured in server secrets to sync vectors directly to Qdrant Cloud.',
        });
      }
      const orgId = req.user?.orgId || req.user!.uid;
      const result = await syncAllIndexedChunksToQdrant(orgId);
      return res.json(result);
    } catch (err) {
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to sync vectors to Qdrant.',
      });
    }
  });

  // -----------------------------------------------------------------------
  // POST /api/search (Org-Isolated + Public Showcase + Redis/Memory Cached)
  // -----------------------------------------------------------------------
  app.post('/api/search', optionalAuth, searchLimiter, async (req: AuthRequest, res: Response) => {
    const startMs = performance.now();
    try {
      const orgId = req.user ? req.user.orgId || req.user.uid : PUBLIC_CORPUS_ORG;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const query = typeof body.query === 'string' ? body.query.trim() : '';
      const rawCategory =
        typeof body.categoryFilter === 'string' ? body.categoryFilter : 'ALL';
      const rawDocType =
        typeof body.docTypeFilter === 'string' ? body.docTypeFilter : 'ALL';
      const rawMode = typeof body.mode === 'string' ? body.mode : 'HYBRID';

      if (!query || query.length > 500) {
        return res.status(400).json({
          error: 'Query must be a non-empty string up to 500 characters.',
        });
      }
      if (!VALID_CATEGORIES.has(rawCategory as ClauseCategory)) {
        return res.status(400).json({ error: 'Invalid categoryFilter value.' });
      }
      if (!VALID_DOC_TYPES.has(rawDocType as DocTypeFilter)) {
        return res.status(400).json({ error: 'Invalid docTypeFilter value.' });
      }
      if (!VALID_MODES.has(rawMode as RetrievalMode)) {
        return res.status(400).json({ error: 'Invalid retrieval mode.' });
      }

      const categoryFilter = rawCategory as ClauseCategory;
      const docTypeFilter = rawDocType as DocTypeFilter;
      const mode = rawMode as RetrievalMode;

      const publicCorpusVersion = await getCorpusVersion(PUBLIC_CORPUS_ORG);
      const tenantCorpusVersion =
        orgId === PUBLIC_CORPUS_ORG ? publicCorpusVersion : await getCorpusVersion(orgId);
      const corpusVersion = `${publicCorpusVersion}:${tenantCorpusVersion}`;
      const queryHash = crypto
        .createHash('sha256')
        .update(`${orgId}:${corpusVersion}:${mode}:${docTypeFilter}:${categoryFilter}:${query}`)
        .digest('hex');
      const cacheKey = `search:v3:${queryHash}`;

      const cached = await getCachedJson<SearchResponse>(cacheKey);
      if (cached) {
        return res.json({
          ...cached,
          cacheHit: true,
          latencyMs: Math.max(1, Math.round(performance.now() - startMs)),
        });
      }

      let retrievedChunks: RetrievedChunk[] = [];
      let decomposedQueries: string[] = [query];
      let engineSource: SearchResponse['engineSource'] = 'IN_APP_HYBRID_ENGINE';
      let embeddingSource: SearchResponse['embeddingSource'] = 'DETERMINISTIC_HYBRID';
      let retrievalMs = 0;

      const qCfg = getQdrantConfig();

      if (mode === 'LIVE_QDRANT') {
        if (qCfg.mode === 'UNCONFIGURED') {
          return res.status(503).json({
            error:
              'Qdrant DB is not configured on the server (set QDRANT_URL + QDRANT_API_KEY or QDRANT_BACKEND_URL). Switch to Hybrid Dense + Sparse + Rerank to use the built-in vector store.',
            code: 'QDRANT_NOT_CONFIGURED',
          });
        }

        const rStart = performance.now();
        if (qCfg.mode === 'QDRANT_CLOUD_REST') {
          try {
            const qdrantOut = await searchQdrantDirect(
              query,
              docTypeFilter,
              categoryFilter,
              5,
              orgId
            );
            retrievedChunks = qdrantOut.chunks;
            embeddingSource = qdrantOut.embeddingSource;
            retrievalMs = Math.max(1, Math.round(performance.now() - rStart));
            engineSource = 'LIVE_QDRANT_BACKEND';
          } catch (err) {
            return res.status(502).json({
              error:
                err instanceof Error
                  ? `Qdrant Cloud query error: ${err.message}`
                  : 'Unable to query Qdrant Cloud collection.',
              code: 'QDRANT_UNREACHABLE',
            });
          }
        } else {
          const backendUrl = validateQdrantBackendUrl(process.env.QDRANT_BACKEND_URL);
          try {
            const searchUrl = new URL('/hybrid-search', backendUrl!).toString();
            const upstream = await fetch(searchUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                query,
                categoryFilter,
                docTypeFilter,
                orgId,
                limit: 5,
              }),
              signal: AbortSignal.timeout(8000),
            });

            if (!upstream.ok) {
              return res.status(502).json({
                error: `Live Qdrant backend returned HTTP ${upstream.status}. Switch to Hybrid Dense + Sparse + Rerank or verify your FastAPI service.`,
                code: 'QDRANT_UPSTREAM_ERROR',
              });
            }

            const upstreamJson = await upstream.json();
            retrievedChunks = normalizeExternalQdrantChunks(upstreamJson);
            retrievalMs = Math.round(performance.now() - rStart);
            engineSource = 'LIVE_QDRANT_BACKEND';
          } catch {
            return res.status(502).json({
              error:
                'Unable to reach the configured QDRANT_BACKEND_URL (/hybrid-search). Verify your FastAPI + Qdrant Cloud bridge is running, or switch to Hybrid Dense + Sparse + Rerank.',
              code: 'QDRANT_UNREACHABLE',
            });
          }
        }
      } else {
        decomposedQueries = await decomposeQuery(query);
        const rStart = performance.now();

        // In production when Qdrant Cloud REST is connected, route HYBRID directly to Qdrant for horizontal scaling
        if (mode === 'HYBRID' && qCfg.mode === 'QDRANT_CLOUD_REST') {
          try {
            const qdrantOut = await searchQdrantDirect(
              decomposedQueries.join(' '),
              docTypeFilter,
              categoryFilter,
              5,
              orgId
            );
            if (qdrantOut.chunks.length > 0) {
              retrievedChunks = qdrantOut.chunks;
              embeddingSource = qdrantOut.embeddingSource;
              engineSource = 'LIVE_QDRANT_BACKEND';
              retrievalMs = Math.max(1, Math.round(performance.now() - rStart));
            }
          } catch {
            // Fall back cleanly to scoped in-memory hybrid index if Qdrant collection isn't populated yet
          }
        }

        if (retrievedChunks.length === 0) {
          retrievedChunks = retrieveMultiQueryChunks(
            decomposedQueries,
            mode,
            categoryFilter,
            5,
            docTypeFilter,
            orgId
          );
          retrievalMs = Math.max(1, Math.round(performance.now() - rStart));
        }
      }

      const synthStart = performance.now();
      const synthesis = await synthesizeGroundedAnswer(query, retrievedChunks);
      const synthesisMs = Math.round(performance.now() - synthStart);
      const latencyMs = Math.round(performance.now() - startMs);

      const topDenseChunk =
        retrievedChunks.length > 0
          ? [...retrievedChunks].sort((a, b) => b.denseScore - a.denseScore)[0]
          : null;
      const topSparseChunk =
        retrievedChunks.length > 0
          ? [...retrievedChunks].sort((a, b) => b.sparseScore - a.sparseScore)[0]
          : null;
      const matchedTermCount = new Set(
        retrievedChunks.flatMap((rc) => rc.matchedKeywords)
      ).size;

      const responsePayload: SearchResponse = {
        query,
        decomposedQueries,
        docTypeFilter,
        mode,
        engineSource,
        embeddingSource,
        cacheHit: false,
        coverageSufficiency: synthesis.coverageSufficiency,
        unsupportedWarning: synthesis.unsupportedWarning,
        summaryText: synthesis.summaryText,
        segments: synthesis.segments,
        retrievedChunks,
        latencyMs,
        pipelineTrace: {
          retrievalMs,
          synthesisMs,
          corpusSearched: getAllIndexedChunks(orgId).length,
          topDenseChunkId: topDenseChunk?.chunk.chunkId ?? null,
          topSparseChunkId: topSparseChunk?.chunk.chunkId ?? null,
          matchedTermCount,
          subQueryCount: decomposedQueries.length,
        },
      };

      void setCachedJson(cacheKey, responsePayload, 300);
      return res.json(responsePayload);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unexpected server search error.';
      return res.status(500).json({ error: message });
    }
  });

  // -----------------------------------------------------------------------
  // POST /api/run-eval
  // -----------------------------------------------------------------------
  app.post('/api/run-eval', optionalAuth, searchLimiter, async (req: AuthRequest, res: Response) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const includeDiagnostics = body.includeDiagnostics !== false;
      const includeFaithfulness = body.includeFaithfulness === true;

      let dataset: EvalQueryPair[] = EVAL_BENCHMARK_DATASET;
      let datasetSource: 'BUILT_IN_30' | 'CUSTOM_UPLOAD' = 'BUILT_IN_30';

      if (Array.isArray(body.customDataset) && body.customDataset.length > 0) {
        if (body.customDataset.length > 200) {
          return res
            .status(400)
            .json({ error: 'Custom evaluation dataset limited to 200 queries.' });
        }
        const validChunkIds = new Set(POLICY_CORPUS.map((c) => c.chunkId));
        const validated: EvalQueryPair[] = [];
        for (let i = 0; i < body.customDataset.length; i++) {
          const item = body.customDataset[i] as Record<string, unknown>;
          const qText = typeof item?.query === 'string' ? item.query.trim() : '';
          const expected = Array.isArray(item?.expectedChunkIds)
            ? item.expectedChunkIds.map(String).filter((id) => validChunkIds.has(id))
            : [];
          if (!qText || expected.length === 0) {
            return res.status(400).json({
              error: `Row ${i + 1} must include a non-empty query and at least one valid policy chunkId (e.g., AFYA-WP-403).`,
            });
          }
          const rawDiff = String(item?.difficulty ?? 'EXACT_CLAUSE');
          const difficulty: EvalQueryPair['difficulty'] =
            rawDiff === 'SEMANTIC_PARAPHRASE' || rawDiff === 'TABULAR_LIMIT'
              ? rawDiff
              : 'EXACT_CLAUSE';
          const rawCat = String(item?.category ?? 'Waiting Periods');
          const category: EvalQueryPair['category'] =
            rawCat === 'Exclusions' ||
            rawCat === 'Outpatient/Inpatient Limits' ||
            rawCat === 'Subrogation'
              ? rawCat
              : 'Waiting Periods';

          validated.push({
            id: typeof item?.id === 'string' && item.id.trim() ? item.id.trim() : `CUST-${i + 1}`,
            query: qText,
            category,
            expectedChunkIds: expected,
            difficulty,
          });
        }
        dataset = validated;
        datasetSource = 'CUSTOM_UPLOAD';
      }

      const evalCore = runBenchmarkSuite(dataset, datasetSource);

      const sampleForAudit = includeFaithfulness
        ? (['EXACT_CLAUSE', 'SEMANTIC_PARAPHRASE', 'TABULAR_LIMIT'] as const)
            .map((diff) => dataset.find((d) => d.difficulty === diff))
            .filter((d): d is EvalQueryPair => Boolean(d))
            .map((pair) => ({
              query: pair.query,
              chunks: retrieveChunks(pair.query, 'HYBRID', 'ALL', 5),
            }))
        : [];

      const [diagnosticsSummary, faithfulnessAudit] = await Promise.all([
        includeDiagnostics ? summarizeEvalDiagnostics(evalCore) : Promise.resolve(null),
        includeFaithfulness
          ? auditEvaluationFaithfulness(sampleForAudit)
          : Promise.resolve(null),
      ]);

      return res.json({
        ...evalCore,
        totalIndexedChunks: getAllIndexedChunks().length,
        diagnosticsSummary,
        faithfulnessAudit,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Benchmark execution failed.';
      return res.status(500).json({ error: message });
    }
  });

  // Ensure unknown /api/* paths and Express payload/parse errors always return JSON, never HTML
  app.use('/api', (_req: Request, res: Response) => {
    return res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use(
    (
      err: unknown,
      req: Request,
      res: Response,
      next: express.NextFunction
    ) => {
      if (!req.path.startsWith('/api')) {
        return next(err);
      }
      const e = err as { name?: string; type?: string; code?: string; status?: number; message?: string };
      if (e?.type === 'entity.too.large' || e?.code === 'LIMIT_FILE_SIZE' || e?.status === 413) {
        return res.status(413).json({
          error:
            'Uploaded file exceeds the 25 MB server limit. Split the PDF or upload text clauses directly.',
        });
      }
      if (e?.name === 'MulterError') {
        return res.status(400).json({ error: e.message || 'Invalid multipart file upload.' });
      }
      if (e instanceof SyntaxError || e?.status === 400) {
        return res.status(400).json({ error: 'Invalid JSON request payload.' });
      }
      return res.status(e?.status && e.status >= 400 ? e.status : 500).json({
        error: e?.message || 'Unexpected API server error.',
      });
    }
  );

  // -----------------------------------------------------------------------
  // Vite Dev Middleware or Production Static Serving
  // -----------------------------------------------------------------------
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PolicyClause Hybrid RAG server listening on http://0.0.0.0:${PORT}`);
  });
}

createApp();
