export type ClauseCategory =
  | 'ALL'
  | 'Waiting Periods'
  | 'Exclusions'
  | 'Outpatient/Inpatient Limits'
  | 'Subrogation';

export type DocTypeFilter =
  | 'ALL'
  | 'HEALTH_POLICY'
  | 'MOTOR_POLICY'
  | 'GROUP_LIFE'
  | 'CLAIMS_SOP';

export type RetrievalMode = 'HYBRID' | 'DENSE' | 'SPARSE' | 'LIVE_QDRANT';

export interface PolicyChunk {
  chunkId: string;
  docId?: string;
  ownerId?: string;
  orgId?: string;
  docTitle: string;
  docType: Exclude<DocTypeFilter, 'ALL'>;
  clauseCategory: Exclude<ClauseCategory, 'ALL'>;
  sectionRef: string;
  page: number;
  planTier: string;
  text: string;
  keyTerms: string[];
}

export interface RetrievedChunk {
  chunk: PolicyChunk;
  rank: number;
  denseScore: number;
  sparseScore: number;
  rrfScore: number;
  rerankScore: number;
  matchedKeywords: string[];
}

export interface GroundedAnswerSegment {
  text: string;
  citationNumbers: number[];
}

export interface PipelineTrace {
  retrievalMs: number;
  synthesisMs: number;
  corpusSearched: number;
  topDenseChunkId: string | null;
  topSparseChunkId: string | null;
  matchedTermCount: number;
  subQueryCount: number;
}

export interface SearchResponse {
  query: string;
  decomposedQueries?: string[];
  docTypeFilter?: DocTypeFilter;
  mode: RetrievalMode;
  engineSource: 'IN_APP_HYBRID_ENGINE' | 'LIVE_QDRANT_BACKEND';
  embeddingSource?: 'GEMINI_EMBEDDING_2' | 'DETERMINISTIC_HYBRID';
  cacheHit?: boolean;
  coverageSufficiency: 'FULL' | 'PARTIAL' | 'INSUFFICIENT';
  unsupportedWarning: string | null;
  summaryText: string;
  segments: GroundedAnswerSegment[];
  retrievedChunks: RetrievedChunk[];
  latencyMs: number;
  pipelineTrace?: PipelineTrace;
}

export interface EvalQueryPair {
  id: string;
  query: string;
  category: Exclude<ClauseCategory, 'ALL'>;
  expectedChunkIds: string[];
  difficulty: 'EXACT_CLAUSE' | 'SEMANTIC_PARAPHRASE' | 'TABULAR_LIMIT';
}

export interface ModeBenchmarkMetrics {
  mode:
    | 'Dense Semantic Only'
    | 'Sparse Lexical Only'
    | 'Hybrid Dense + Sparse + Rerank';
  recallAt3: number;
  recallAt5: number;
  mrr: number;
  avgLatencyMs: number;
  totalQueries: number;
  faithfulnessScore?: number | null;
}

export interface EvalQueryResult {
  id: string;
  query: string;
  category: Exclude<ClauseCategory, 'ALL'>;
  difficulty: EvalQueryPair['difficulty'];
  expectedChunkIds: string[];
  denseHitAt3: boolean;
  denseHitAt5: boolean;
  denseTopIds: string[];
  sparseHitAt3: boolean;
  sparseHitAt5: boolean;
  sparseTopIds: string[];
  hybridHitAt3: boolean;
  hybridHitAt5: boolean;
  hybridTopIds: string[];
}

export interface FaithfulnessAuditResult {
  auditedQueries: number;
  avgCitationCoverage: number;
  avgFaithfulness: number;
  unsupportedClaimRate: number;
  notes: string;
}

export interface EvalRunResponse {
  metrics: ModeBenchmarkMetrics[];
  perQuery: EvalQueryResult[];
  difficultyBreakdown: {
    difficulty: EvalQueryPair['difficulty'];
    count: number;
    denseRecallAt5: number;
    sparseRecallAt5: number;
    hybridRecallAt5: number;
  }[];
  diagnosticsSummary: string | null;
  faithfulnessAudit?: FaithfulnessAuditResult | null;
  totalIndexedChunks?: number;
  datasetSource: 'BUILT_IN_30' | 'CUSTOM_UPLOAD' | 'COLAB_QDRANT_EXPORT';
}

export interface QdrantStatusResponse {
  configured: boolean;
  reachable: boolean;
  mode?: 'QDRANT_CLOUD_REST' | 'FASTAPI_BRIDGE' | 'UNCONFIGURED';
  collectionName?: string;
  pointsCount?: number;
  indexedVectorsCount?: number;
  collectionStatus?: string;
  statusMessage: string;
  checkedAt: string;
}

export type ProcessingStage =
  | 'QUEUED'
  | 'EXTRACTING'
  | 'CHUNKING'
  | 'VECTORIZING'
  | 'INDEXING_QDRANT'
  | 'INDEXED'
  | 'FAILED';

export type QdrantSyncState = 'SYNCED' | 'LOCAL_ONLY' | 'QDRANT_ERROR';

export interface ProcessingStageLog {
  stage: ProcessingStage;
  label: string;
  completedAt: string;
  detail: string;
}

export interface DocumentRecord {
  docId: string;
  ownerId?: string;
  orgId?: string;
  docTitle: string;
  fileName: string;
  fileType: 'BUILT_IN' | 'PDF' | 'TXT' | 'MD' | 'CSV' | 'JSON' | 'PASTE';
  docType: Exclude<DocTypeFilter, 'ALL'>;
  defaultCategory: Exclude<ClauseCategory, 'ALL'>;
  planTier: string;
  chunkCount: number;
  pageCount: number;
  charCount: number;
  status: ProcessingStage;
  qdrantSync: QdrantSyncState;
  qdrantMessage?: string;
  errorMessage?: string;
  isBuiltIn: boolean;
  uploadedAt: string;
  processingMs: number;
  stagesCompleted: ProcessingStageLog[];
}

export interface DocumentsListResponse {
  documents: DocumentRecord[];
  totalChunks: number;
  countsByDocType: Record<Exclude<DocTypeFilter, 'ALL'>, number>;
  qdrantStatus: QdrantStatusResponse;
}

export interface DocumentDetailResponse {
  document: DocumentRecord;
  chunks: PolicyChunk[];
}
