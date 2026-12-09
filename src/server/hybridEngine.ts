import { POLICY_CORPUS } from './policyCorpus.js';
import type {
  ClauseCategory,
  DocTypeFilter,
  EvalQueryPair,
  EvalQueryResult,
  EvalRunResponse,
  ModeBenchmarkMetrics,
  PolicyChunk,
  RetrievalMode,
  RetrievedChunk,
} from '../types/rag.js';

// =========================================================================
// Tokenization & Normalization Helpers
// =========================================================================
const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'has', 'he',
  'in', 'is', 'it', 'its', 'of', 'on', 'or', 'that', 'the', 'to', 'was', 'were',
  'will', 'with', 'what', 'when', 'where', 'which', 'who', 'how', 'can', 'does',
  'do', 'if', 'under', 'any', 'all', 'per', 'within', 'their', 'they', 'this',
  'these', 'those', 'into', 'than', 'then', 'such', 'must', 'may', 'shall',
]);

export function tokenizeLexical(input: string): string[] {
  const lower = input.toLowerCase();
  // Preserve section codes like 4.2(b), ICD-10 like e11.9, percentages, and hyphenated words
  const rawTokens = lower.match(/[a-z0-9]+(?:[.\-/()][a-z0-9]+)*/g) ?? [];
  const tokens: string[] = [];
  for (const tok of rawTokens) {
    const cleaned = tok.replace(/^[().,]+|[().,]+$/g, '');
    if (!cleaned || STOPWORDS.has(cleaned)) continue;
    tokens.push(cleaned);
    // Also emit comma-stripped numeric tokens for KES amounts (e.g. 5,000,000 -> 5000000)
    if (cleaned.includes(',')) {
      tokens.push(cleaned.replace(/,/g, ''));
    }
    // Also split hyphenated words for partial lexical recall while keeping compound token
    if (cleaned.includes('-')) {
      for (const part of cleaned.split('-')) {
        if (part && !STOPWORDS.has(part)) tokens.push(part);
      }
    }
  }
  return tokens;
}

export function formatReadableDocTitle(title: string): string {
  const cleaned = title.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned || title;
}

export function isLowValueBoilerplateChunk(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;

  // Dot-leader Table of Contents lines (e.g. "CONTENTS FOREWORD........iii")
  if (/\.{4,}|…{2,}/.test(trimmed)) return true;

  const lower = trimmed.toLowerCase();
  const hasTocHeader =
    /\b(table of contents|contents|foreword|acknowledg(?:e)?ments?|list of (?:tables|figures|abbreviations|acronyms))\b/i.test(
      lower
    );

  // Count normal alphabetic words (>= 3 letters) excluding roman numerals
  const words = (trimmed.match(/\b[a-z]{3,}\b/gi) ?? []).filter(
    (w) => !/^(?:iii|iv|vi|vii|viii|ix|xi|xii|xiii|xiv|xv)$/i.test(w)
  );
  const sentenceCount = (trimmed.match(/[.!?](?:\s|$)/g) ?? []).length;

  if (hasTocHeader && (sentenceCount === 0 || words.length < 35)) {
    return true;
  }

  // Mostly uppercase headings/roman numerals or too few real words
  if (words.length < 6) return true;

  return false;
}

// =========================================================================
// Dense Concept Vector Model (Simulates all-MiniLM-L6-v2 Semantic Space)
// =========================================================================
interface ConceptAxis {
  id: string;
  patterns: RegExp[];
}

const CONCEPT_AXES: ConceptAxis[] = [
  { id: 'maternity_birth', patterns: [/maternit|pregnan|deliver|baby|labour|caesarean|c-section|antenatal|month six|birth|newborn/i] },
  { id: 'waiting_timeline', patterns: [/wait|eligib|month|days|delay|inception|joining|elimination|cutoff|period|how soon|how quickly|how fast/i] },
  { id: 'chronic_illness', patterns: [/chronic|pre-existing|hypertension|diabetes|asthma|blood pressure|refill|hba1c|maintenance/i] },
  { id: 'subrogation_legal', patterns: [/subrogat|recover|sue|legal action|at-fault|negligent|careless|third[- ]party|lorry|truck|fleet|privately|settle|motorist|cash from/i] },
  { id: 'cosmetic_beauty', patterns: [/cosmetic|aesthetic|beauty|implant|whitening|veneer|rhinoplasty|liposuction|beautification/i] },
  { id: 'experimental_care', patterns: [/experimental|unproven|clinical stud|clinical trial|stem[- ]cell|unapproved|unregistered|gene treatment|off-label/i] },
  { id: 'dental_vision', patterns: [/dental|tooth|teeth|root canal|filling|optical|spectacle|frame|lens/i] },
  { id: 'hospital_inpatient', patterns: [/inpatient|hospital|ward|icu|hdu|theatre|admission|room|bed|ceiling|bill/i] },
  { id: 'outpatient_care', patterns: [/outpatient|gp|specialist|consultation|clinic|pathology|pharmacy|prescribed/i] },
  { id: 'limits_tiers', patterns: [/limit|ceiling|sub-limit|cap|maximum|compare|tier|executive|gold|silver|kes/i] },
  { id: 'statutory_cob', patterns: [/sha|shif|public statutory|government|primary payer|coordination|co-insurance|dual-insurer|apportionment/i] },
  { id: 'panel_billing', patterns: [/panel|contracted|balance-bill|extra cash|agreed fee|agreed tariff|rack rate|reasonable|clinic bill/i] },
  { id: 'motor_claims', patterns: [/motor|vehicle|lorry|truck|psv|bus|crash|accident|collision|police|law-enforcement|road/i] },
  { id: 'motor_compliance', patterns: [/driver|licen[cs]e|intoxicated|alcohol|bac|overload|tonnage|ntsa|badge|excess|windscreen|radio|pvt|riot/i] },
  { id: 'life_benefits', patterns: [/group life|life policy|death|payout|wired|beneficiary|free cover|fcl|non-medical|working days|suicide|terminal|funeral|credit shield/i] },
  { id: 'claims_docs_sop', patterns: [/reimburse|cash payback|paperwork|attach|discharge|itemized|receipt|etr|checklist|invoice|summary|summaries|icd-10|pre-auth|duplicate|split-bill/i] },
];

function computeCharTrigrams(text: string): Map<string, number> {
  // Strip explicit section tags, ICD-10 codes, and numeric amounts to model semantic dense embedding behavior
  const smoothed = text
    .toLowerCase()
    .replace(/section\s+\d+(?:\.\d+)?(?:\([a-z]\))?/gi, 'clause')
    .replace(/\b[a-z]\d{2}(?:\.\d+)?\b/gi, 'code')
    .replace(/kes\s*[\d,]+/gi, 'amount')
    .replace(/\b\d+\b/g, '')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const grams = new Map<string, number>();
  for (let i = 0; i <= smoothed.length - 3; i++) {
    const g = smoothed.slice(i, i + 3);
    grams.set(g, (grams.get(g) ?? 0) + 1);
  }
  return grams;
}

export function computeConceptVector(text: string): number[] {
  return CONCEPT_AXES.map((axis) => {
    let hits = 0;
    for (const pat of axis.patterns) {
      const globalPat = new RegExp(pat.source, 'gi');
      const matches = text.match(globalPat);
      if (matches) hits += matches.length;
    }
    return hits > 0 ? 1 + Math.log1p(hits) : 0;
  });
}

function cosineDenseVectors(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function cosineSparseMaps(a: Map<string, number>, b: Map<string, number>): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const [, val] of a) normA += val * val;
  for (const [, val] of b) normB += val * val;
  for (const [k, valA] of a) {
    const valB = b.get(k);
    if (valB) dot += valA * valB;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

// =========================================================================
// Dynamic Corpus Index (BM25 IDF + Dense Embeddings)
// =========================================================================
interface IndexedChunk {
  chunk: PolicyChunk;
  tokens: string[];
  bodyTokens: Set<string>;
  termFreq: Map<string, number>;
  docLen: number;
  conceptVec: number[];
  trigrams: Map<string, number>;
  isBoilerplate: boolean;
}

const K1 = 1.5;
const B = 0.75;

const BUILTIN_DOC_ID_MAP: Record<Exclude<DocTypeFilter, 'ALL'>, string> = {
  HEALTH_POLICY: 'BUILTIN-HEALTH',
  CLAIMS_SOP: 'BUILTIN-CLAIMS-SOP',
  MOTOR_POLICY: 'BUILTIN-MOTOR',
  GROUP_LIFE: 'BUILTIN-GROUP-LIFE',
};

export const PUBLIC_CORPUS_ORG = 'PUBLIC_CORPUS';

let ACTIVE_CHUNKS: PolicyChunk[] = POLICY_CORPUS.map((chunk) => ({
  ...chunk,
  docId: chunk.docId ?? BUILTIN_DOC_ID_MAP[chunk.docType],
  ownerId: chunk.ownerId ?? PUBLIC_CORPUS_ORG,
  orgId: chunk.orgId ?? PUBLIC_CORPUS_ORG,
}));

let INDEXED_CHUNKS: IndexedChunk[] = [];
let AVG_DOC_LEN = 1;
const DOC_FREQ = new Map<string, number>();

function buildIndexedEntry(chunk: PolicyChunk): IndexedChunk {
  const bodyComposite = `${chunk.sectionRef} ${chunk.planTier} ${chunk.clauseCategory} ${chunk.text} ${chunk.keyTerms.join(' ')}`;
  const bodyTokenList = tokenizeLexical(bodyComposite);
  const titleTokens = tokenizeLexical(formatReadableDocTitle(chunk.docTitle));
  // Keep body words dominant while allowing light title matching once per token
  const tokens = [...bodyTokenList, ...Array.from(new Set(titleTokens))];
  const bodyTokens = new Set(tokenizeLexical(`${chunk.sectionRef} ${chunk.text} ${chunk.keyTerms.join(' ')}`));
  const termFreq = new Map<string, number>();
  for (const t of bodyTokenList) {
    termFreq.set(t, (termFreq.get(t) ?? 0) + 1);
  }
  for (const t of new Set(titleTokens)) {
    if (!termFreq.has(t)) {
      termFreq.set(t, 0.35);
    }
  }
  const isBoilerplate = isLowValueBoilerplateChunk(chunk.text);
  return {
    chunk,
    tokens,
    bodyTokens,
    termFreq,
    docLen: Math.max(12, tokens.length),
    conceptVec: computeConceptVector(bodyComposite),
    trigrams: computeCharTrigrams(`${chunk.clauseCategory} ${chunk.text}`),
    isBoilerplate,
  };
}

function rebuildCorpusIndex() {
  INDEXED_CHUNKS = ACTIVE_CHUNKS.map(buildIndexedEntry);
  AVG_DOC_LEN =
    INDEXED_CHUNKS.length > 0
      ? INDEXED_CHUNKS.reduce((sum, item) => sum + item.docLen, 0) /
        INDEXED_CHUNKS.length
      : 1;

  DOC_FREQ.clear();
  for (const item of INDEXED_CHUNKS) {
    const unique = new Set(item.tokens);
    for (const t of unique) {
      DOC_FREQ.set(t, (DOC_FREQ.get(t) ?? 0) + 1);
    }
  }
}

rebuildCorpusIndex();

function isChunkVisibleToOrg(chunk: PolicyChunk, orgId?: string): boolean {
  const chunkOrg = chunk.orgId ?? PUBLIC_CORPUS_ORG;
  if (!orgId) return chunkOrg === PUBLIC_CORPUS_ORG;
  return chunkOrg === PUBLIC_CORPUS_ORG || chunkOrg === orgId;
}

export function addChunksToIndex(
  docId: string,
  chunks: PolicyChunk[],
  orgId = PUBLIC_CORPUS_ORG,
  ownerId = PUBLIC_CORPUS_ORG
): void {
  const tagged = chunks.map((c) => ({
    ...c,
    docId,
    orgId: c.orgId ?? orgId,
    ownerId: c.ownerId ?? ownerId,
  }));
  ACTIVE_CHUNKS = ACTIVE_CHUNKS.filter((c) => c.docId !== docId).concat(tagged);
  rebuildCorpusIndex();
}

export function removeDocumentChunksFromIndex(docId: string, orgId?: string): number {
  const before = ACTIVE_CHUNKS.length;
  ACTIVE_CHUNKS = ACTIVE_CHUNKS.filter((c) => {
    if (c.docId !== docId) return true;
    const chunkOrg = c.orgId ?? PUBLIC_CORPUS_ORG;
    if (orgId && chunkOrg !== orgId) {
      return true;
    }
    return false;
  });
  const removed = before - ACTIVE_CHUNKS.length;
  if (removed > 0) rebuildCorpusIndex();
  return removed;
}

export function getAllIndexedChunks(orgId?: string): PolicyChunk[] {
  if (!orgId) return ACTIVE_CHUNKS;
  return ACTIVE_CHUNKS.filter((c) => isChunkVisibleToOrg(c, orgId));
}

export function getChunksForDocument(docId: string, orgId?: string): PolicyChunk[] {
  return ACTIVE_CHUNKS.filter((c) => c.docId === docId && isChunkVisibleToOrg(c, orgId));
}

export function getCorpusCounts(orgId?: string): {
  totalChunks: number;
  countsByDocType: Record<Exclude<DocTypeFilter, 'ALL'>, number>;
} {
  const countsByDocType: Record<Exclude<DocTypeFilter, 'ALL'>, number> = {
    HEALTH_POLICY: 0,
    MOTOR_POLICY: 0,
    GROUP_LIFE: 0,
    CLAIMS_SOP: 0,
  };
  const visible = getAllIndexedChunks(orgId);
  for (const c of visible) {
    countsByDocType[c.docType] = (countsByDocType[c.docType] ?? 0) + 1;
  }
  return { totalChunks: visible.length, countsByDocType };
}

export function getIdf(term: string): number {
  const df = DOC_FREQ.get(term) ?? 0;
  const N = Math.max(1, INDEXED_CHUNKS.length);
  return Math.log((N - df + 0.5) / (df + 0.5) + 1);
}

// =========================================================================
// Core Scoring Functions
// =========================================================================
function scoreDense(queryVec: number[], queryTrigrams: Map<string, number>, item: IndexedChunk): number {
  const conceptSim = cosineDenseVectors(queryVec, item.conceptVec);
  const trigramSim = cosineSparseMaps(queryTrigrams, item.trigrams);
  return 0.78 * conceptSim + 0.22 * trigramSim;
}

function scoreSparseBM25(
  queryTokens: string[],
  rawQueryLower: string,
  item: IndexedChunk
): { score: number; matchedKeywords: string[] } {
  let bm25 = 0;
  const matched = new Set<string>();

  for (const qt of new Set(queryTokens)) {
    const tf = item.termFreq.get(qt) ?? 0;
    if (tf === 0) continue;
    matched.add(qt);
    const idf = getIdf(qt);
    const denom = tf + K1 * (1 - B + B * (item.docLen / AVG_DOC_LEN));
    bm25 += idf * ((tf * (K1 + 1)) / denom);
  }

  // Exact sectionRef or keyTerm match boost for rare policy codes
  const secLower = item.chunk.sectionRef.toLowerCase();
  if (rawQueryLower.includes(secLower)) {
    bm25 += 4.2;
    matched.add(item.chunk.sectionRef);
  }

  for (const kt of item.chunk.keyTerms) {
    const ktLower = kt.toLowerCase();
    if (ktLower.length >= 3 && rawQueryLower.includes(ktLower)) {
      bm25 += 1.4;
      matched.add(kt);
    }
  }

  return { score: bm25, matchedKeywords: Array.from(matched) };
}

function computeRerankScore(
  query: string,
  queryTokens: string[],
  item: IndexedChunk,
  denseScore: number,
  normSparse: number,
  rrfScore: number
): number {
  const qLower = query.toLowerCase();
  const textLower = `${item.chunk.sectionRef} ${item.chunk.text}`.toLowerCase();

  let exactBonus = 0;
  // Exact section number match (e.g. "4.2(b)", "5.4", "7.1")
  const secMatches = qLower.match(/\b\d+\.\d+(?:\([a-z]\))?/g) ?? [];
  for (const sec of secMatches) {
    if (item.chunk.sectionRef.toLowerCase().includes(sec)) {
      exactBonus += 0.35;
    }
  }

  // Exact ICD-10 code match (e.g. "e11.9", "i10")
  const icdMatches = qLower.match(/\b[a-z]\d{2}(?:\.\d+)?\b/g) ?? [];
  for (const icd of icdMatches) {
    if (textLower.includes(icd)) {
      exactBonus += 0.12;
    }
  }

  // Exact keyTerm phrase match in query
  let keyTermHits = 0;
  for (const kt of item.chunk.keyTerms) {
    if (kt.length >= 4 && qLower.includes(kt.toLowerCase())) {
      keyTermHits++;
    }
  }
  exactBonus += Math.min(0.22, keyTermHits * 0.07);

  // Cross-term coverage ratio specifically on substantive clause text (ignoring docTitle-only overlap)
  const uniqueQ = new Set(queryTokens);
  let covered = 0;
  let bodyCovered = 0;
  for (const qt of uniqueQ) {
    if (item.termFreq.has(qt)) covered++;
    if (item.bodyTokens.has(qt)) bodyCovered++;
  }
  const coverageRatio = uniqueQ.size > 0 ? covered / uniqueQ.size : 0;
  const bodyCoverageRatio = uniqueQ.size > 0 ? bodyCovered / uniqueQ.size : 0;

  // Normalize RRF (max ~ 2/61 = 0.03278) into [0, 1]
  const normRrf = Math.min(1, rrfScore / 0.0328);

  let rawScore =
    0.50 * normRrf +
    0.15 * denseScore +
    0.15 * normSparse +
    0.05 * coverageRatio +
    0.15 * bodyCoverageRatio +
    exactBonus;

  if (item.isBoilerplate) {
    rawScore *= 0.05;
  } else if (uniqueQ.size >= 2 && bodyCovered === 0) {
    rawScore *= 0.45;
  }

  return Math.min(0.99, rawScore);
}

// =========================================================================
// Public Retrieval Entry Point
// =========================================================================
export function retrieveChunks(
  query: string,
  mode: Exclude<RetrievalMode, 'LIVE_QDRANT'>,
  categoryFilter: ClauseCategory = 'ALL',
  limit = 5,
  docTypeFilter: DocTypeFilter = 'ALL',
  orgId?: string
): RetrievedChunk[] {
  const scoped = INDEXED_CHUNKS.filter((item) => {
    const catOk =
      categoryFilter === 'ALL' || item.chunk.clauseCategory === categoryFilter;
    const docOk =
      docTypeFilter === 'ALL' || item.chunk.docType === docTypeFilter;
    const orgOk = isChunkVisibleToOrg(item.chunk, orgId);
    return catOk && docOk && orgOk;
  });

  // Prefer substantive policy clauses over front-matter / Table of Contents chunks
  const substantive = scoped.filter((item) => !item.isBoilerplate);
  const candidates = substantive.length > 0 ? substantive : scoped;

  if (candidates.length === 0) return [];

  const qLower = query.toLowerCase();
  const queryTokens = tokenizeLexical(query);
  const queryVec = computeConceptVector(query);
  const queryTrigrams = computeCharTrigrams(query);

  const scored = candidates.map((item) => {
    const denseScore = scoreDense(queryVec, queryTrigrams, item);
    const { score: sparseScore, matchedKeywords } = scoreSparseBM25(
      queryTokens,
      qLower,
      item
    );
    return { item, denseScore, sparseScore, matchedKeywords };
  });

  // Top-15 Dense rankings
  const denseSorted = [...scored]
    .sort((a, b) => b.denseScore - a.denseScore)
    .slice(0, 15);
  const denseRankMap = new Map<string, number>();
  denseSorted.forEach((entry, idx) => {
    denseRankMap.set(entry.item.chunk.chunkId, idx + 1);
  });

  // Top-15 Sparse rankings (only include items with positive lexical match)
  const sparseSorted = [...scored]
    .filter((s) => s.sparseScore > 0)
    .sort((a, b) => b.sparseScore - a.sparseScore)
    .slice(0, 15);
  const sparseRankMap = new Map<string, number>();
  sparseSorted.forEach((entry, idx) => {
    sparseRankMap.set(entry.item.chunk.chunkId, idx + 1);
  });

  const maxSparse = Math.max(1, ...scored.map((s) => s.sparseScore));

  const fused = scored.map((entry) => {
    const id = entry.item.chunk.chunkId;
    const dRank = denseRankMap.get(id);
    const sRank = sparseRankMap.get(id);
    const rrfScore =
      (dRank ? 1 / (60 + dRank) : 0) + (sRank ? 1 / (60 + sRank) : 0);

    const normSparse = entry.sparseScore / maxSparse;
    const rerankScore = computeRerankScore(
      query,
      queryTokens,
      entry.item,
      entry.denseScore,
      normSparse,
      rrfScore
    );

    return {
      chunk: entry.item.chunk,
      denseScore: Number(entry.denseScore.toFixed(4)),
      sparseScore: Number(normSparse.toFixed(4)),
      rawSparseScore: entry.sparseScore,
      rrfScore: Number(rrfScore.toFixed(5)),
      rerankScore: Number(rerankScore.toFixed(4)),
      matchedKeywords: entry.matchedKeywords,
    };
  });

  let ordered: typeof fused;
  if (mode === 'DENSE') {
    ordered = fused.sort((a, b) => b.denseScore - a.denseScore);
  } else if (mode === 'SPARSE') {
    ordered = fused.sort((a, b) => b.rawSparseScore - a.rawSparseScore);
  } else {
    ordered = fused.sort((a, b) => b.rerankScore - a.rerankScore);
  }

  return ordered.slice(0, limit).map((entry, idx) => ({
    chunk: entry.chunk,
    rank: idx + 1,
    denseScore: entry.denseScore,
    sparseScore: entry.sparseScore,
    rrfScore: entry.rrfScore,
    rerankScore: entry.rerankScore,
    matchedKeywords: entry.matchedKeywords,
  }));
}

export function retrieveMultiQueryChunks(
  queries: string[],
  mode: Exclude<RetrievalMode, 'LIVE_QDRANT'>,
  categoryFilter: ClauseCategory = 'ALL',
  limit = 5,
  docTypeFilter: DocTypeFilter = 'ALL',
  orgId?: string
): RetrievedChunk[] {
  const cleanQueries = queries.map((q) => q.trim()).filter(Boolean);
  if (cleanQueries.length <= 1) {
    return retrieveChunks(
      cleanQueries[0] ?? '',
      mode,
      categoryFilter,
      limit,
      docTypeFilter,
      orgId
    );
  }

  // Merge results from each decomposed sub-query via Reciprocal Rank Fusion
  const merged = new Map<
    string,
    {
      best: RetrievedChunk;
      multiRrf: number;
      keywords: Set<string>;
    }
  >();

  for (const subQ of cleanQueries) {
    const subResults = retrieveChunks(subQ, mode, categoryFilter, 8, docTypeFilter, orgId);
    subResults.forEach((rc, idx) => {
      const rrfDelta = 1 / (60 + idx + 1);
      const existing = merged.get(rc.chunk.chunkId);
      if (!existing) {
        merged.set(rc.chunk.chunkId, {
          best: rc,
          multiRrf: rrfDelta,
          keywords: new Set(rc.matchedKeywords),
        });
      } else {
        existing.multiRrf += rrfDelta;
        for (const kw of rc.matchedKeywords) existing.keywords.add(kw);
        if (rc.rerankScore > existing.best.rerankScore) {
          existing.best = rc;
        }
      }
    });
  }

  return Array.from(merged.values())
    .sort((a, b) => b.multiRrf - a.multiRrf || b.best.rerankScore - a.best.rerankScore)
    .slice(0, limit)
    .map((entry, idx) => ({
      ...entry.best,
      rank: idx + 1,
      matchedKeywords: Array.from(entry.keywords),
    }));
}

// =========================================================================
// Benchmark Evaluation Runner (Recall@3, Recall@5, MRR)
// =========================================================================
function evaluateModeOnDataset(
  dataset: EvalQueryPair[],
  mode: Exclude<RetrievalMode, 'LIVE_QDRANT'>,
  label: ModeBenchmarkMetrics['mode']
): {
  metrics: ModeBenchmarkMetrics;
  hits: Map<string, { hitAt3: boolean; hitAt5: boolean; rr: number; topIds: string[] }>;
} {
  let hitsAt3 = 0;
  let hitsAt5 = 0;
  let mrrSum = 0;
  let totalMs = 0;
  const hits = new Map<string, { hitAt3: boolean; hitAt5: boolean; rr: number; topIds: string[] }>();

  for (const pair of dataset) {
    const t0 = performance.now();
    const results = retrieveChunks(pair.query, mode, 'ALL', 5);
    const elapsed = performance.now() - t0;
    totalMs += elapsed;

    const topIds = results.map((r) => r.chunk.chunkId);
    const expectedSet = new Set(pair.expectedChunkIds);

    const firstHitIdx = topIds.findIndex((id) => expectedSet.has(id));
    const hitAt3 = firstHitIdx !== -1 && firstHitIdx < 3;
    const hitAt5 = firstHitIdx !== -1 && firstHitIdx < 5;
    const rr = firstHitIdx !== -1 ? 1 / (firstHitIdx + 1) : 0;

    if (hitAt3) hitsAt3++;
    if (hitAt5) hitsAt5++;
    mrrSum += rr;

    hits.set(pair.id, { hitAt3, hitAt5, rr, topIds });
  }

  const n = Math.max(1, dataset.length);
  return {
    metrics: {
      mode: label,
      recallAt3: Number((hitsAt3 / n).toFixed(4)),
      recallAt5: Number((hitsAt5 / n).toFixed(4)),
      mrr: Number((mrrSum / n).toFixed(4)),
      avgLatencyMs: Number((totalMs / n).toFixed(2)),
      totalQueries: dataset.length,
    },
    hits,
  };
}

export function runBenchmarkSuite(
  dataset: EvalQueryPair[],
  datasetSource: 'BUILT_IN_30' | 'CUSTOM_UPLOAD'
): Omit<EvalRunResponse, 'diagnosticsSummary'> {
  const denseEval = evaluateModeOnDataset(dataset, 'DENSE', 'Dense Semantic Only');
  const sparseEval = evaluateModeOnDataset(dataset, 'SPARSE', 'Sparse Lexical Only');
  const hybridEval = evaluateModeOnDataset(
    dataset,
    'HYBRID',
    'Hybrid Dense + Sparse + Rerank'
  );

  const perQuery: EvalQueryResult[] = dataset.map((pair) => {
    const d = denseEval.hits.get(pair.id)!;
    const s = sparseEval.hits.get(pair.id)!;
    const h = hybridEval.hits.get(pair.id)!;
    return {
      id: pair.id,
      query: pair.query,
      category: pair.category,
      difficulty: pair.difficulty,
      expectedChunkIds: pair.expectedChunkIds,
      denseHitAt3: d.hitAt3,
      denseHitAt5: d.hitAt5,
      denseTopIds: d.topIds,
      sparseHitAt3: s.hitAt3,
      sparseHitAt5: s.hitAt5,
      sparseTopIds: s.topIds,
      hybridHitAt3: h.hitAt3,
      hybridHitAt5: h.hitAt5,
      hybridTopIds: h.topIds,
    };
  });

  const difficulties: EvalQueryPair['difficulty'][] = [
    'EXACT_CLAUSE',
    'SEMANTIC_PARAPHRASE',
    'TABULAR_LIMIT',
  ];

  const difficultyBreakdown = difficulties.map((diff) => {
    const rows = perQuery.filter((r) => r.difficulty === diff);
    const count = rows.length;
    if (count === 0) {
      return {
        difficulty: diff,
        count: 0,
        denseRecallAt5: 0,
        sparseRecallAt5: 0,
        hybridRecallAt5: 0,
      };
    }
    return {
      difficulty: diff,
      count,
      denseRecallAt5: Number((rows.filter((r) => r.denseHitAt5).length / count).toFixed(4)),
      sparseRecallAt5: Number((rows.filter((r) => r.sparseHitAt5).length / count).toFixed(4)),
      hybridRecallAt5: Number((rows.filter((r) => r.hybridHitAt5).length / count).toFixed(4)),
    };
  });

  return {
    metrics: [denseEval.metrics, sparseEval.metrics, hybridEval.metrics],
    perQuery,
    difficultyBreakdown,
    datasetSource,
  };
}
