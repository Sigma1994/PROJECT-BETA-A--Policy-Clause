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
  getIdf,
  tokenizeLexical,
} from './hybridEngine.js';

const DENSE_VECTOR_DIM = 128;
const SPARSE_BUCKET_MOD = 65536;

export interface QdrantResolvedConfig {
  mode: 'QDRANT_CLOUD_REST' | 'FASTAPI_BRIDGE' | 'UNCONFIGURED';
  qdrantUrl?: URL;
  qdrantApiKey?: string;
  collectionName: string;
  bridgeUrl?: URL;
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

// Deterministic 128-dim L2-normalized hybrid vector (16 semantic concept axes + 112 hashed token/trigram projections)
export function buildDenseVector128(text: string): number[] {
  const vec = new Array<number>(DENSE_VECTOR_DIM).fill(0);
  const concept = computeConceptVector(text);
  for (let i = 0; i < Math.min(16, concept.length); i++) {
    vec[i] = concept[i];
  }

  const tokens = tokenizeLexical(text);
  for (const tok of tokens) {
    const hash = crypto.createHash('md5').update(tok).digest();
    const bucket = 16 + (hash.readUInt16BE(0) % 112);
    const sign = (hash[2] & 1) === 0 ? 1 : -1;
    vec[bucket] += sign * (1 + Math.log1p(1));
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
        'QDRANT_URL / QDRANT_BACKEND_URL is not configured in server secrets. Running on the built-in Hybrid RRF Vector Store.',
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
      // Cluster reachable, collection not created yet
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
      };
    };
    const pointsCount = data.result?.points_count ?? 0;
    const indexedVectorsCount = data.result?.indexed_vectors_count ?? 0;
    const collectionStatus = data.result?.status ?? 'green';

    return {
      configured: true,
      reachable: true,
      mode: 'QDRANT_CLOUD_REST',
      collectionName: cfg.collectionName,
      pointsCount,
      indexedVectorsCount,
      collectionStatus,
      statusMessage: `Connected to Qdrant Cloud collection "${cfg.collectionName}" (${pointsCount} points, status: ${collectionStatus}).`,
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

export async function ensureQdrantCollection(): Promise<void> {
  const cfg = getQdrantConfig();
  if (cfg.mode !== 'QDRANT_CLOUD_REST' || !cfg.qdrantUrl) return;

  const colUrl = new URL(
    `/collections/${encodeURIComponent(cfg.collectionName)}`,
    cfg.qdrantUrl
  ).toString();

  const check = await fetch(colUrl, {
    method: 'GET',
    headers: qdrantHeaders(cfg.qdrantApiKey),
    signal: AbortSignal.timeout(5000),
  });

  if (check.ok) return;

  const createRes = await fetch(colUrl, {
    method: 'PUT',
    headers: qdrantHeaders(cfg.qdrantApiKey),
    body: JSON.stringify({
      vectors: {
        dense: {
          size: DENSE_VECTOR_DIM,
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

  for (const field of ['doc_id', 'doc_type', 'clause_category']) {
    const idxUrl = new URL(
      `/collections/${encodeURIComponent(cfg.collectionName)}/index`,
      cfg.qdrantUrl
    ).toString();
    await fetch(idxUrl, {
      method: 'PUT',
      headers: qdrantHeaders(cfg.qdrantApiKey),
      body: JSON.stringify({
        field_name: field,
        field_schema: 'keyword',
      }),
      signal: AbortSignal.timeout(5000),
    }).catch(() => {});
  }
}

export async function upsertChunksToQdrant(
  docId: string,
  chunks: PolicyChunk[]
): Promise<{ synced: boolean; count: number; message: string }> {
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

  await ensureQdrantCollection();

  const points = chunks.map((chunk) => {
    const composite = `${chunk.sectionRef} ${chunk.docTitle} ${chunk.planTier} ${chunk.clauseCategory} ${chunk.text} ${chunk.keyTerms.join(' ')}`;
    return {
      id: stablePointUuid(chunk.chunkId),
      vector: {
        dense: buildDenseVector128(composite),
        bm25: buildSparseVector(composite),
      },
      payload: {
        chunk_id: chunk.chunkId,
        doc_id: chunk.docId ?? docId,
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

  const upsertUrl = new URL(
    `/collections/${encodeURIComponent(cfg.collectionName)}/points?wait=true`,
    cfg.qdrantUrl
  ).toString();

  const res = await fetch(upsertUrl, {
    method: 'PUT',
    headers: qdrantHeaders(cfg.qdrantApiKey),
    body: JSON.stringify({ points }),
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Qdrant upsert failed (${res.status}): ${errText}`);
  }

  return {
    synced: true,
    count: points.length,
    message: `Upserted ${points.length} vectors to Qdrant Cloud (${cfg.collectionName}).`,
  };
}

export async function deleteDocumentFromQdrant(
  docId: string
): Promise<{ synced: boolean; message: string }> {
  const cfg = getQdrantConfig();
  if (cfg.mode !== 'QDRANT_CLOUD_REST' || !cfg.qdrantUrl) {
    return {
      synced: false,
      message: 'Deleted from local hybrid vector store.',
    };
  }

  const delUrl = new URL(
    `/collections/${encodeURIComponent(cfg.collectionName)}/points/delete?wait=true`,
    cfg.qdrantUrl
  ).toString();

  const res = await fetch(delUrl, {
    method: 'POST',
    headers: qdrantHeaders(cfg.qdrantApiKey),
    body: JSON.stringify({
      filter: {
        must: [
          {
            key: 'doc_id',
            match: { value: docId },
          },
        ],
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
    message: `Deleted document vectors (${docId}) from Qdrant Cloud.`,
  };
}

export async function searchQdrantDirect(
  query: string,
  docTypeFilter: DocTypeFilter,
  categoryFilter: ClauseCategory,
  limit = 5
): Promise<RetrievedChunk[]> {
  const cfg = getQdrantConfig();
  if (cfg.mode !== 'QDRANT_CLOUD_REST' || !cfg.qdrantUrl) {
    throw new Error('Direct Qdrant REST is not configured.');
  }

  const must: Record<string, unknown>[] = [];
  if (docTypeFilter !== 'ALL') {
    must.push({ key: 'doc_type', match: { value: docTypeFilter } });
  }
  if (categoryFilter !== 'ALL') {
    must.push({ key: 'clause_category', match: { value: categoryFilter } });
  }

  const filterObj = must.length > 0 ? { must } : undefined;
  const qDense = buildDenseVector128(query);
  const qSparse = buildSparseVector(query);

  const queryUrl = new URL(
    `/collections/${encodeURIComponent(cfg.collectionName)}/points/query`,
    cfg.qdrantUrl
  ).toString();

  const res = await fetch(queryUrl, {
    method: 'POST',
    headers: qdrantHeaders(cfg.qdrantApiKey),
    body: JSON.stringify({
      prefetch: [
        {
          query: qDense,
          using: 'dense',
          filter: filterObj,
          limit: 15,
        },
        {
          query: qSparse,
          using: 'bm25',
          filter: filterObj,
          limit: 15,
        },
      ],
      query: { fusion: 'rrf' },
      limit,
      with_payload: true,
    }),
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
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
  const qTokens = new Set(tokenizeLexical(query));

  return points.map((pt, idx) => {
    const p = pt.payload ?? {};
    const text = String(p.text ?? '');
    const chunkTokens = tokenizeLexical(text);
    const matchedKeywords = Array.from(
      new Set(chunkTokens.filter((t) => qTokens.has(t)))
    );
    const score = Number((pt.score ?? 0).toFixed(4));

    return {
      chunk: {
        chunkId: String(p.chunk_id ?? `QD-${idx + 1}`),
        docId: p.doc_id ? String(p.doc_id) : undefined,
        docTitle: String(p.doc_title ?? 'Qdrant Policy Document'),
        docType: (String(p.doc_type ?? 'HEALTH_POLICY') as PolicyChunk['docType']),
        clauseCategory: (String(
          p.clause_category ?? 'Outpatient/Inpatient Limits'
        ) as PolicyChunk['clauseCategory']),
        sectionRef: String(p.section_ref ?? 'Section N/A'),
        page: Number(p.page ?? 1),
        planTier: String(p.plan_tier ?? 'ALL TIERS'),
        text,
        keyTerms: Array.isArray(p.key_terms) ? p.key_terms.map(String) : [],
      },
      rank: idx + 1,
      denseScore: score,
      sparseScore: score,
      rrfScore: score,
      rerankScore: score,
      matchedKeywords,
    };
  });
}
