import crypto from 'crypto';
import type {
  ClauseCategory,
  DocTypeFilter,
  PolicyChunk,
  QdrantStatusResponse,
  RetrievedChunk,
} from '../types/rag.js';
import {
  computeConceptVector,
  formatReadableDocTitle,
  getIdf,
  isLowValueBoilerplateChunk,
  PUBLIC_CORPUS_ORG,
  tokenizeLexical,
} from './hybridEngine.js';
import { embedTextsNeural, type EmbeddingSource } from './embeddingService.js';

const DEFAULT_DENSE_DIM = 384;
const SPARSE_BUCKET_MOD = 65536;

export interface QdrantResolvedConfig {
  mode: 'QDRANT_CLOUD_REST' | 'FASTAPI_BRIDGE' | 'UNCONFIGURED';
  qdrantUrl?: URL;
  qdrantApiKey?: string;
  collectionName: string;
  bridgeUrl?: URL;
}

export interface QdrantCollectionSchema {
  collectionName: string;
  denseVectorName: string | null; // null = unnamed single vector
  denseSize: number;
  sparseVectorName: string | null; // null = no sparse vector configured
}

let cachedSchema: {
  key: string;
  schema: QdrantCollectionSchema;
  expiresAt: number;
} | null = null;

export function clearQdrantSchemaCache() {
  cachedSchema = null;
}

function parseHttpUrl(raw: string | undefined): URL | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function getQdrantConfig(): QdrantResolvedConfig {
  const collectionName =
    (process.env.QDRANT_COLLECTION || 'policy_clauses').trim() || 'policy_clauses';
  const qdrantUrl = parseHttpUrl(process.env.QDRANT_URL);
  const qdrantApiKey = process.env.QDRANT_API_KEY?.trim() || undefined;
  const bridgeUrl = parseHttpUrl(process.env.QDRANT_BACKEND_URL);

  if (qdrantUrl) {
    return {
      mode: 'QDRANT_CLOUD_REST',
      qdrantUrl,
      qdrantApiKey,
      collectionName,
    };
  }

  if (bridgeUrl) {
    return {
      mode: 'FASTAPI_BRIDGE',
      bridgeUrl,
      collectionName,
    };
  }

  return {
    mode: 'UNCONFIGURED',
    collectionName,
  };
}

function qdrantHeaders(apiKey?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    headers['api-key'] = apiKey;
  }
  return headers;
}

// Deterministic L2-normalized hybrid vector adapting to any Qdrant collection dimension (e.g., 128, 384, 768)
export function buildDenseVector(text: string, dim = DEFAULT_DENSE_DIM): number[] {
  const safeDim = Math.max(16, Math.min(4096, Math.floor(dim)));
  const vec = new Array<number>(safeDim).fill(0);
  const concept = computeConceptVector(text);
  const conceptSlots = Math.min(16, concept.length, safeDim);
  for (let i = 0; i < conceptSlots; i++) {
    vec[i] = concept[i];
  }

  const hashSlots = Math.max(1, safeDim - conceptSlots);
  const tokens = tokenizeLexical(text);
  for (const tok of tokens) {
    const hash = crypto.createHash('md5').update(tok).digest();
    const bucket1 = conceptSlots + (hash.readUInt16BE(0) % hashSlots);
    const sign1 = (hash[2] & 1) === 0 ? 1 : -1;
    const weight = Math.max(0.6, Math.min(3.0, getIdf(tok)));
    vec[bucket1] += sign1 * weight;

    // Secondary orthogonal projection for higher-dimensional spaces (e.g. 384+)
    if (safeDim >= 128) {
      const bucket2 = conceptSlots + (hash.readUInt16BE(4) % hashSlots);
      const sign2 = (hash[6] & 1) === 0 ? 1 : -1;
      vec[bucket2] += sign2 * weight * 0.5;
    }
  }

  let norm = 0;
  for (let i = 0; i < vec.length; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm);
  if (norm > 0) {
    for (let i = 0; i < vec.length; i++) {
      vec[i] = Number((vec[i] / norm).toFixed(6));
    }
  } else {
    vec[0] = 1;
  }
  return vec;
}

export function buildDenseVector128(text: string): number[] {
  return buildDenseVector(text, DEFAULT_DENSE_DIM);
}

// Deterministic sparse vector (bucketed token hashes weighted by IDF)
export function buildSparseVector(text: string): {
  indices: number[];
  values: number[];
} {
  const tokens = tokenizeLexical(text);
  const tfMap = new Map<number, number>();

  for (const tok of tokens) {
    const digest = crypto.createHash('md5').update(tok).digest();
    const idx = digest.readUInt16BE(0) % SPARSE_BUCKET_MOD;
    const weight = Math.max(0.5, getIdf(tok));
    tfMap.set(idx, (tfMap.get(idx) ?? 0) + weight);
  }

  const entries = Array.from(tfMap.entries()).sort((a, b) => a[0] - b[0]);
  return {
    indices: entries.map(([idx]) => idx),
    values: entries.map(([, val]) => Number(val.toFixed(4))),
  };
}

function stablePointUuid(chunkId: string): string {
  const hex = crypto.createHash('md5').update(chunkId).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function extractSchemaFromCollectionJson(
  collectionName: string,
  payload: unknown
): QdrantCollectionSchema {
  const root = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
  const result = (root.result && typeof root.result === 'object' ? root.result : {}) as Record<
    string,
    unknown
  >;
  const config = (result.config && typeof result.config === 'object' ? result.config : {}) as Record<
    string,
    unknown
  >;
  const params = (config.params && typeof config.params === 'object' ? config.params : {}) as Record<
    string,
    unknown
  >;

  let denseVectorName: string | null = 'dense';
  let denseSize = DEFAULT_DENSE_DIM;

  const vectors = params.vectors;
  if (vectors && typeof vectors === 'object') {
    const vObj = vectors as Record<string, unknown>;
    if (typeof vObj.size === 'number') {
      // Single unnamed vector configuration
      denseVectorName = null;
      denseSize = vObj.size;
    } else {
      const keys = Object.keys(vObj);
      if (keys.length > 0) {
        const chosenKey = keys.includes('dense') ? 'dense' : keys[0];
        const chosenCfg = vObj[chosenKey];
        denseVectorName = chosenKey === '' ? null : chosenKey;
        if (
          chosenCfg &&
          typeof chosenCfg === 'object' &&
          typeof (chosenCfg as Record<string, unknown>).size === 'number'
        ) {
          denseSize = Number((chosenCfg as Record<string, unknown>).size);
        }
      }
    }
  }

  let sparseVectorName: string | null = null;
  const sparseVectors = params.sparse_vectors;
  if (sparseVectors && typeof sparseVectors === 'object') {
    const sKeys = Object.keys(sparseVectors as Record<string, unknown>);
    if (sKeys.length > 0) {
      sparseVectorName = sKeys.includes('bm25') ? 'bm25' : sKeys[0];
    }
  }

  return {
    collectionName,
    denseVectorName,
    denseSize,
    sparseVectorName,
  };
}

async function ensurePayloadIndexes(
  baseUrl: URL,
  collectionName: string,
  apiKey: string | undefined,
  existingSchema?: Record<string, unknown>
): Promise<void> {
  const requiredFields = ['doc_id', 'org_id', 'doc_type', 'clause_category'];
  for (const field of requiredFields) {
    if (existingSchema && Object.prototype.hasOwnProperty.call(existingSchema, field)) {
      continue;
    }
    const idxUrl = new URL(
      `/collections/${encodeURIComponent(collectionName)}/index`,
      baseUrl
    ).toString();
    await fetch(idxUrl, {
      method: 'PUT',
      headers: qdrantHeaders(apiKey),
      body: JSON.stringify({
        field_name: field,
        field_schema: 'keyword',
      }),
      signal: AbortSignal.timeout(6000),
    }).catch(() => {});
  }
}

export async function checkQdrantStatus(probe: boolean): Promise<QdrantStatusResponse> {
  const cfg = getQdrantConfig();
  const checkedAt = new Date().toISOString();

  if (cfg.mode === 'UNCONFIGURED') {
    return {
      configured: false,
      reachable: false,
      mode: 'UNCONFIGURED',
      collectionName: cfg.collectionName,
      statusMessage:
        'QDRANT_URL / QDRANT_BACKEND_URL is not set in server environment variables (.env, .env.local, or host secrets). Running on the built-in Hybrid RRF Vector Store.',
      checkedAt,
    };
  }

  if (cfg.mode === 'FASTAPI_BRIDGE' && cfg.bridgeUrl) {
    if (!probe) {
      return {
        configured: true,
        reachable: false,
        mode: 'FASTAPI_BRIDGE',
        collectionName: cfg.collectionName,
        statusMessage:
          'QDRANT_BACKEND_URL is configured. Click Refresh Status to probe the FastAPI bridge.',
        checkedAt,
      };
    }

    try {
      const healthUrl = new URL('/health', cfg.bridgeUrl).toString();
      const res = await fetch(healthUrl, {
        method: 'GET',
        signal: AbortSignal.timeout(4000),
      });
      return {
        configured: true,
        reachable: res.ok,
        mode: 'FASTAPI_BRIDGE',
        collectionName: cfg.collectionName,
        statusMessage: res.ok
          ? 'Live Qdrant FastAPI bridge responded healthy (HTTP 200).'
          : `Qdrant FastAPI bridge returned HTTP ${res.status}.`,
        checkedAt,
      };
    } catch {
      return {
        configured: true,
        reachable: false,
        mode: 'FASTAPI_BRIDGE',
        collectionName: cfg.collectionName,
        statusMessage:
          'QDRANT_BACKEND_URL is configured, but the FastAPI /health endpoint is currently unreachable.',
        checkedAt,
      };
    }
  }

  // QDRANT_CLOUD_REST
  const baseUrl = cfg.qdrantUrl!;
  if (!probe) {
    return {
      configured: true,
      reachable: false,
      mode: 'QDRANT_CLOUD_REST',
      collectionName: cfg.collectionName,
      statusMessage: `QDRANT_URL is configured for collection "${cfg.collectionName}". Click Refresh Status to inspect live vectors.`,
      checkedAt,
    };
  }

  try {
    const colUrl = new URL(
      `/collections/${encodeURIComponent(cfg.collectionName)}`,
      baseUrl
    ).toString();
    const res = await fetch(colUrl, {
      method: 'GET',
      headers: qdrantHeaders(cfg.qdrantApiKey),
      signal: AbortSignal.timeout(5000),
    });

    if (res.status === 404) {
      return {
        configured: true,
        reachable: true,
        mode: 'QDRANT_CLOUD_REST',
        collectionName: cfg.collectionName,
        pointsCount: 0,
        indexedVectorsCount: 0,
        collectionStatus: 'not_created',
        statusMessage: `Qdrant cluster reachable. Collection "${cfg.collectionName}" will be created automatically on first sync or upload.`,
        checkedAt,
      };
    }

    if (!res.ok) {
      return {
        configured: true,
        reachable: false,
        mode: 'QDRANT_CLOUD_REST',
        collectionName: cfg.collectionName,
        statusMessage: `Qdrant Cloud returned HTTP ${res.status}. Check QDRANT_URL and QDRANT_API_KEY.`,
        checkedAt,
      };
    }

    const data = (await res.json()) as {
      result?: {
        status?: string;
        points_count?: number;
        indexed_vectors_count?: number;
        config?: unknown;
      };
    };
    const pointsCount = data.result?.points_count ?? 0;
    const indexedVectorsCount = data.result?.indexed_vectors_count ?? 0;
    const collectionStatus = data.result?.status ?? 'green';
    const schema = extractSchemaFromCollectionJson(cfg.collectionName, data);

    return {
      configured: true,
      reachable: true,
      mode: 'QDRANT_CLOUD_REST',
      collectionName: cfg.collectionName,
      pointsCount,
      indexedVectorsCount,
      collectionStatus,
      statusMessage: `Connected to Qdrant Cloud collection "${cfg.collectionName}" (${pointsCount} points, ${schema.denseSize}d${schema.sparseVectorName ? ` + ${schema.sparseVectorName}` : ''}, status: ${collectionStatus}).`,
      checkedAt,
    };
  } catch {
    return {
      configured: true,
      reachable: false,
      mode: 'QDRANT_CLOUD_REST',
      collectionName: cfg.collectionName,
      statusMessage:
        'QDRANT_URL is configured, but the Qdrant cluster could not be reached within 5 seconds.',
      checkedAt,
    };
  }
}

export async function ensureQdrantCollection(
  forceRefresh = false
): Promise<QdrantCollectionSchema | null> {
  const cfg = getQdrantConfig();
  if (cfg.mode !== 'QDRANT_CLOUD_REST' || !cfg.qdrantUrl) return null;

  const cacheKey = `${cfg.qdrantUrl.origin}/${cfg.collectionName}`;
  if (!forceRefresh && cachedSchema && cachedSchema.key === cacheKey && Date.now() < cachedSchema.expiresAt) {
    return cachedSchema.schema;
  }

  const colUrl = new URL(
    `/collections/${encodeURIComponent(cfg.collectionName)}`,
    cfg.qdrantUrl
  ).toString();

  const check = await fetch(colUrl, {
    method: 'GET',
    headers: qdrantHeaders(cfg.qdrantApiKey),
    signal: AbortSignal.timeout(6000),
  });

  if (check.ok) {
    const existingJson = (await check.json()) as {
      result?: { payload_schema?: Record<string, unknown> };
    };
    const schema = extractSchemaFromCollectionJson(cfg.collectionName, existingJson);
    await ensurePayloadIndexes(
      cfg.qdrantUrl,
      cfg.collectionName,
      cfg.qdrantApiKey,
      existingJson.result?.payload_schema
    );
    cachedSchema = { key: cacheKey, schema, expiresAt: Date.now() + 30_000 };
    return schema;
  }

  if (check.status !== 404) {
    const msg = await check.text().catch(() => '');
    throw new Error(`Qdrant collection inspection failed (${check.status}): ${msg}`);
  }

  const createRes = await fetch(colUrl, {
    method: 'PUT',
    headers: qdrantHeaders(cfg.qdrantApiKey),
    body: JSON.stringify({
      vectors: {
        dense: {
          size: DEFAULT_DENSE_DIM,
          distance: 'Cosine',
        },
      },
      sparse_vectors: {
        bm25: {
          modifier: 'idf',
        },
      },
    }),
    signal: AbortSignal.timeout(8000),
  });

  if (!createRes.ok) {
    const msg = await createRes.text().catch(() => '');
    throw new Error(`Failed to create Qdrant collection (${createRes.status}): ${msg}`);
  }

  await ensurePayloadIndexes(cfg.qdrantUrl, cfg.collectionName, cfg.qdrantApiKey);

  const schema: QdrantCollectionSchema = {
    collectionName: cfg.collectionName,
    denseVectorName: 'dense',
    denseSize: DEFAULT_DENSE_DIM,
    sparseVectorName: 'bm25',
  };
  cachedSchema = { key: cacheKey, schema, expiresAt: Date.now() + 30_000 };
  return schema;
}

export async function upsertChunksToQdrant(
  docId: string,
  chunks: PolicyChunk[]
): Promise<{ synced: boolean; count: number; embeddingSource?: EmbeddingSource; message: string }> {
  const cfg = getQdrantConfig();
  if (cfg.mode !== 'QDRANT_CLOUD_REST' || !cfg.qdrantUrl) {
    return {
      synced: false,
      count: 0,
      message: 'Indexed in local hybrid vector store (QDRANT_URL unset).',
    };
  }

  if (chunks.length === 0) {
    return { synced: true, count: 0, message: 'No chunks to upsert.' };
  }

  const schema = await ensureQdrantCollection(true);
  const denseDim = schema?.denseSize ?? DEFAULT_DENSE_DIM;
  const denseName = schema ? schema.denseVectorName : 'dense';
  const sparseName = schema ? schema.sparseVectorName : 'bm25';

  const composites = chunks.map(
    (chunk) =>
      `${chunk.sectionRef} ${chunk.docTitle} ${chunk.planTier} ${chunk.clauseCategory} ${chunk.text} ${chunk.keyTerms.join(' ')}`
  );
  const { vectors: denseVectors, source: embeddingSource } = await embedTextsNeural(
    composites,
    denseDim
  );

  const points = chunks.map((chunk, idx) => {
    const composite = composites[idx];
    const denseVec = denseVectors[idx];

    let vectorPayload: number[] | Record<string, unknown>;
    if (!denseName) {
      // Single unnamed dense vector collection
      vectorPayload = denseVec;
    } else {
      const named: Record<string, unknown> = {
        [denseName]: denseVec,
      };
      if (sparseName) {
        named[sparseName] = buildSparseVector(composite);
      }
      vectorPayload = named;
    }

    return {
      id: stablePointUuid(chunk.chunkId),
      vector: vectorPayload,
      payload: {
        chunk_id: chunk.chunkId,
        doc_id: chunk.docId ?? docId,
        owner_id: chunk.ownerId ?? PUBLIC_CORPUS_ORG,
        org_id: chunk.orgId ?? PUBLIC_CORPUS_ORG,
        doc_title: chunk.docTitle,
        doc_type: chunk.docType,
        clause_category: chunk.clauseCategory,
        section_ref: chunk.sectionRef,
        page: chunk.page,
        plan_tier: chunk.planTier,
        text: chunk.text,
        key_terms: chunk.keyTerms,
      },
    };
  });

  const BATCH_SIZE = 80;
  const upsertUrl = new URL(
    `/collections/${encodeURIComponent(cfg.collectionName)}/points?wait=true`,
    cfg.qdrantUrl
  ).toString();

  for (let i = 0; i < points.length; i += BATCH_SIZE) {
    const batch = points.slice(i, i + BATCH_SIZE);
    const res = await fetch(upsertUrl, {
      method: 'PUT',
      headers: qdrantHeaders(cfg.qdrantApiKey),
      body: JSON.stringify({ points: batch }),
      signal: AbortSignal.timeout(20000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      clearQdrantSchemaCache();
      throw new Error(`Qdrant upsert failed (${res.status}): ${errText}`);
    }
  }

  return {
    synced: true,
    count: points.length,
    embeddingSource,
    message: `Upserted ${points.length} ${embeddingSource === 'GEMINI_EMBEDDING_2' ? 'Gemini Embedding-2' : 'hybrid'} vectors (${denseDim}d${sparseName ? ` + ${sparseName}` : ''}) to Qdrant Cloud (${cfg.collectionName}).`,
  };
}

export async function scrollQdrantChunks(maxPoints = 2000): Promise<PolicyChunk[]> {
  const cfg = getQdrantConfig();
  if (cfg.mode !== 'QDRANT_CLOUD_REST' || !cfg.qdrantUrl) return [];

  const scrollUrl = new URL(
    `/collections/${encodeURIComponent(cfg.collectionName)}/points/scroll`,
    cfg.qdrantUrl
  ).toString();

  const results: PolicyChunk[] = [];
  let nextOffset: string | number | null | undefined = undefined;

  while (results.length < maxPoints) {
    const pageLimit = Math.min(250, maxPoints - results.length);
    const bodyObj: Record<string, unknown> = {
      limit: pageLimit,
      with_payload: true,
      with_vector: false,
    };
    if (nextOffset !== undefined && nextOffset !== null) {
      bodyObj.offset = nextOffset;
    }

    const res = await fetch(scrollUrl, {
      method: 'POST',
      headers: qdrantHeaders(cfg.qdrantApiKey),
      body: JSON.stringify(bodyObj),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) break;

    const data = (await res.json()) as {
      result?: {
        points?: Array<{ payload?: Record<string, unknown> }>;
        next_page_offset?: string | number | null;
      };
    };

    const points = data.result?.points ?? [];
    for (const pt of points) {
      const p = pt.payload ?? {};
      const text = String(p.text ?? '').trim();
      const chunkId = String(p.chunk_id ?? '');
      if (!text || !chunkId) continue;

      results.push({
        chunkId,
        docId: p.doc_id ? String(p.doc_id) : undefined,
        ownerId: p.owner_id ? String(p.owner_id) : PUBLIC_CORPUS_ORG,
        orgId: p.org_id ? String(p.org_id) : PUBLIC_CORPUS_ORG,
        docTitle: formatReadableDocTitle(String(p.doc_title ?? 'Qdrant Policy Document')),
        docType: String(p.doc_type ?? 'HEALTH_POLICY') as PolicyChunk['docType'],
        clauseCategory: String(
          p.clause_category ?? 'Outpatient/Inpatient Limits'
        ) as PolicyChunk['clauseCategory'],
        sectionRef: String(p.section_ref ?? 'Section N/A'),
        page: Number(p.page ?? 1),
        planTier: String(p.plan_tier ?? 'ALL TIERS'),
        text,
        keyTerms: Array.isArray(p.key_terms) ? p.key_terms.map(String) : [],
      });
    }

    nextOffset = data.result?.next_page_offset;
    if (nextOffset === undefined || nextOffset === null || points.length === 0) {
      break;
    }
  }

  return results;
}

export async function deleteDocumentFromQdrant(
  docId: string,
  orgId = PUBLIC_CORPUS_ORG
): Promise<{ synced: boolean; message: string }> {
  const cfg = getQdrantConfig();
  if (cfg.mode !== 'QDRANT_CLOUD_REST' || !cfg.qdrantUrl) {
    return {
      synced: false,
      message: 'Deleted from local hybrid vector store.',
    };
  }

  await ensureQdrantCollection().catch(() => {});

  const delUrl = new URL(
    `/collections/${encodeURIComponent(cfg.collectionName)}/points/delete?wait=true`,
    cfg.qdrantUrl
  ).toString();

  const mustFilters: Array<Record<string, unknown>> = [
    {
      key: 'doc_id',
      match: { value: docId },
    },
    {
      key: 'org_id',
      match: { value: orgId },
    },
  ];

  const res = await fetch(delUrl, {
    method: 'POST',
    headers: qdrantHeaders(cfg.qdrantApiKey),
    body: JSON.stringify({
      filter: {
        must: mustFilters,
      },
    }),
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Qdrant delete failed (${res.status}): ${errText}`);
  }

  return {
    synced: true,
    message: `Deleted document vectors (${docId}) scoped to org "${orgId}" from Qdrant Cloud.`,
  };
}

export async function searchQdrantDirect(
  query: string,
  docTypeFilter: DocTypeFilter,
  categoryFilter: ClauseCategory,
  limit = 5,
  orgId = PUBLIC_CORPUS_ORG
): Promise<{ chunks: RetrievedChunk[]; embeddingSource: EmbeddingSource }> {
  const cfg = getQdrantConfig();
  if (cfg.mode !== 'QDRANT_CLOUD_REST' || !cfg.qdrantUrl) {
    throw new Error('Direct Qdrant REST is not configured.');
  }

  const schema = await ensureQdrantCollection().catch(() => null);
  const denseDim = schema?.denseSize ?? DEFAULT_DENSE_DIM;
  const denseName = schema ? schema.denseVectorName : 'dense';
  const sparseName = schema ? schema.sparseVectorName : 'bm25';

  // Enforce multi-tenant document isolation: tenant docs + shared public built-in clauses
  const orgValues =
    orgId === PUBLIC_CORPUS_ORG
      ? [PUBLIC_CORPUS_ORG]
      : [orgId, PUBLIC_CORPUS_ORG];

  const must: Record<string, unknown>[] = [
    {
      should: [
        ...orgValues.map((val) => ({
          key: 'org_id',
          match: { value: val },
        })),
        { is_empty: { key: 'org_id' } },
      ],
    },
  ];
  if (docTypeFilter !== 'ALL') {
    must.push({ key: 'doc_type', match: { value: docTypeFilter } });
  }
  if (categoryFilter !== 'ALL') {
    must.push({ key: 'clause_category', match: { value: categoryFilter } });
  }

  const filterObj = { must };
  const { vectors, source: embeddingSource } = await embedTextsNeural([query], denseDim);
  const qDense = vectors[0] ?? buildDenseVector(query, denseDim);
  const qSparse = buildSparseVector(query);

  const queryUrl = new URL(
    `/collections/${encodeURIComponent(cfg.collectionName)}/points/query`,
    cfg.qdrantUrl
  ).toString();

  const candidateLimit = Math.max(limit * 4, 20);
  const requestBody =
    denseName && sparseName
      ? {
          prefetch: [
            {
              query: qDense,
              using: denseName,
              filter: filterObj,
              limit: Math.max(candidateLimit, 20),
            },
            {
              query: qSparse,
              using: sparseName,
              filter: filterObj,
              limit: Math.max(candidateLimit, 20),
            },
          ],
          query: { fusion: 'rrf' },
          limit: candidateLimit,
          with_payload: true,
        }
      : {
          query: qDense,
          ...(denseName ? { using: denseName } : {}),
          filter: filterObj,
          limit: candidateLimit,
          with_payload: true,
        };

  const res = await fetch(queryUrl, {
    method: 'POST',
    headers: qdrantHeaders(cfg.qdrantApiKey),
    body: JSON.stringify(requestBody),
    signal: AbortSignal.timeout(8000),
  });

  if (res.status === 404) {
    clearQdrantSchemaCache();
    throw new Error(
      `Collection "${cfg.collectionName}" has not been initialized in Qdrant yet. Open Documents & Qdrant DB and click "Sync Corpus to Qdrant" or upload a document.`
    );
  }

  if (!res.ok) {
    clearQdrantSchemaCache();
    const txt = await res.text().catch(() => '');
    throw new Error(`Qdrant query failed (${res.status}): ${txt}`);
  }

  const json = (await res.json()) as {
    result?: {
      points?: Array<{
        score?: number;
        payload?: Record<string, unknown>;
      }>;
    };
  };

  const points = json.result?.points ?? [];
  const qLower = query.toLowerCase();
  const qTokens = Array.from(new Set(tokenizeLexical(query)));
  const qTokenSet = new Set(qTokens);
  const secMatches = qLower.match(/\b\d+\.\d+(?:\([a-z]\))?/g) ?? [];
  const icdMatches = qLower.match(/\b[a-z]\d{2}(?:\.\d+)?\b/g) ?? [];

  const mapped = points.map((pt) => {
    const p = pt.payload ?? {};
    const text = String(p.text ?? '');
    const sectionRef = String(p.section_ref ?? 'Section N/A');
    const docTitle = formatReadableDocTitle(String(p.doc_title ?? 'Qdrant Policy Document'));
    const keyTerms = Array.isArray(p.key_terms) ? p.key_terms.map(String) : [];

    const bodyTokens = new Set(
      tokenizeLexical(`${sectionRef} ${text} ${keyTerms.join(' ')}`)
    );
    const matchedKeywords = Array.from(
      new Set(Array.from(bodyTokens).filter((t) => qTokenSet.has(t)))
    );

    const bodyCoverage =
      qTokens.length > 0 ? matchedKeywords.length / qTokens.length : 0;

    let exactBonus = 0;
    for (const sec of secMatches) {
      if (sectionRef.toLowerCase().includes(sec)) exactBonus += 0.35;
    }
    const lowerBody = `${sectionRef} ${text}`.toLowerCase();
    for (const icd of icdMatches) {
      if (lowerBody.includes(icd)) exactBonus += 0.15;
    }
    for (const kt of keyTerms) {
      if (kt.length >= 4 && qLower.includes(kt.toLowerCase())) {
        exactBonus += 0.06;
      }
    }

    const baseScore = Math.max(0, Math.min(1, Number(pt.score ?? 0)));
    const boilerplate = isLowValueBoilerplateChunk(text);
    let rerankScore =
      0.52 * baseScore + 0.42 * bodyCoverage + Math.min(0.4, exactBonus);
    if (boilerplate) rerankScore *= 0.05;
    else if (qTokens.length >= 2 && matchedKeywords.length === 0) rerankScore *= 0.45;

    return {
      boilerplate,
      chunk: {
        chunkId: String(p.chunk_id ?? 'QD-CHUNK'),
        docId: p.doc_id ? String(p.doc_id) : undefined,
        ownerId: p.owner_id ? String(p.owner_id) : PUBLIC_CORPUS_ORG,
        orgId: p.org_id ? String(p.org_id) : PUBLIC_CORPUS_ORG,
        docTitle,
        docType: String(p.doc_type ?? 'HEALTH_POLICY') as PolicyChunk['docType'],
        clauseCategory: String(
          p.clause_category ?? 'Outpatient/Inpatient Limits'
        ) as PolicyChunk['clauseCategory'],
        sectionRef,
        page: Number(p.page ?? 1),
        planTier: String(p.plan_tier ?? 'ALL TIERS'),
        text,
        keyTerms,
      },
      baseScore: Number(baseScore.toFixed(4)),
      rerankScore: Number(Math.min(0.99, rerankScore).toFixed(4)),
      matchedKeywords,
    };
  });

  const nonBoilerplate = mapped.filter((m) => !m.boilerplate);
  const pool = nonBoilerplate.length > 0 ? nonBoilerplate : mapped;
  pool.sort((a, b) => b.rerankScore - a.rerankScore);

  const chunks: RetrievedChunk[] = pool.slice(0, limit).map((item, idx) => ({
    chunk: item.chunk,
    rank: idx + 1,
    denseScore: item.baseScore,
    sparseScore: item.baseScore,
    rrfScore: item.baseScore,
    rerankScore: item.rerankScore,
    matchedKeywords: item.matchedKeywords,
  }));

  return { chunks, embeddingSource };
}
