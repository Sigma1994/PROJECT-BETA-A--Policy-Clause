import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  FileCheck2,
  GitBranch,
  Layers,
  Search,
  ShieldAlert,
} from 'lucide-react';
import type { SearchResponse } from '../types/rag';

interface ExplainablePipelineProps {
  audience: 'END_USER' | 'DEVELOPER';
  result: SearchResponse | null;
  loading: boolean;
}

export const ExplainablePipeline: React.FC<ExplainablePipelineProps> = ({
  audience,
  result,
  loading,
}) => {
  const [collapsed, setCollapsed] = useState(audience === 'END_USER');
  const [selectedStage, setSelectedStage] = useState<number | null>(null);

  useEffect(() => {
    setCollapsed(audience === 'END_USER');
    setSelectedStage(null);
  }, [audience]);

  const trace = result?.pipelineTrace;
  const chunks = result?.retrievedChunks ?? [];
  const subQueries = result?.decomposedQueries ?? (result ? [result.query] : []);
  const topChunk = chunks[0];

  const totalCitations =
    result?.segments.reduce((sum, s) => sum + s.citationNumbers.length, 0) ?? 0;

  const endUserStages = [
    {
      num: 1,
      title: 'Question Analysis',
      metric:
        subQueries.length > 1
          ? `${subQueries.length} topics split`
          : 'Single policy check',
      icon: Search,
      status: result ? 'DONE' : 'IDLE',
      detail: result
        ? subQueries.length > 1
          ? `Your question covered multiple topics, so it was split into: ${subQueries.map((q, i) => `(${i + 1}) "${q}"`).join(' ')}`
          : `Analyzed "${result.query}" across ${!result.docTypeFilter || result.docTypeFilter === 'ALL' ? 'all 4 policy handbooks' : result.docTypeFilter.replace('_', ' ')}.`
        : 'Waiting for a policy question.',
    },
    {
      num: 2,
      title: 'Clause Lookup',
      metric: trace ? `${trace.corpusSearched} clauses scanned` : '50 clauses indexed',
      icon: Layers,
      status: result ? 'DONE' : 'IDLE',
      detail: result
        ? `Cross-checked exact clause codes and insurance terminology. Ranked ${chunks.length} sections led by ${topChunk?.chunk.docTitle ?? 'N/A'} (${topChunk?.chunk.sectionRef ?? 'N/A'}).`
        : 'Searches exact section numbers, ICD-10 codes, benefit tables, and plain-English meanings.',
    },
    {
      num: 3,
      title: 'Exclusion Check',
      metric:
        result?.coverageSufficiency === 'FULL'
          ? 'Coverage confirmed'
          : result?.coverageSufficiency === 'PARTIAL'
            ? 'Exclusion / condition'
            : result?.coverageSufficiency === 'INSUFFICIENT'
              ? 'Not in wording'
              : 'Pending',
      icon: result?.coverageSufficiency === 'FULL' ? CheckCircle2 : ShieldAlert,
      status:
        result?.coverageSufficiency === 'FULL' ? 'OK' : result ? 'WARN' : 'IDLE',
      detail: result
        ? result.unsupportedWarning
          ? result.unsupportedWarning
          : 'All statements in the summary match the retrieved policy wording without gaps or hidden exclusions.'
        : 'Verifies whether policy wording directly supports coverage or flags exclusions.',
    },
    {
      num: 4,
      title: 'Cited Ruling',
      metric: result ? `${totalCitations} clause links` : 'Linked to pages',
      icon: FileCheck2,
      status: result ? 'DONE' : 'IDLE',
      detail: result
        ? `Generated a plain-English ruling in ${(result.latencyMs / 1000).toFixed(1)}s with ${totalCitations} clickable citations linked to exact handbook pages.`
        : 'Every factual sentence is anchored to clickable policy section citations.',
    },
  ];

  const devStages = [
    {
      num: 1,
      title: 'Decompose',
      metric: `${subQueries.length} sub-quer${subQueries.length > 1 ? 'ies' : 'y'}`,
      icon: GitBranch,
      status: result ? 'DONE' : 'IDLE',
      detail: result
        ? `Sub-queries: ${subQueries.map((q, i) => `[${i + 1}] ${q}`).join(' | ')}`
        : 'Splits multi-clause queries via gemini-4-hydrogen (ThinkingLevel.LOW).',
    },
    {
      num: 2,
      title: 'Dense Top-15',
      metric:
        result?.mode === 'SPARSE'
          ? 'Bypassed'
          : topChunk
            ? `Top ${trace?.topDenseChunkId ?? topChunk.chunk.chunkId}`
            : 'Semantic',
      icon: Cpu,
      status: result?.mode === 'SPARSE' ? 'MUTED' : result ? 'DONE' : 'IDLE',
      detail:
        chunks.length > 0
          ? `Top Dense candidates: ${[...chunks]
              .sort((a, b) => b.denseScore - a.denseScore)
              .slice(0, 3)
              .map((c) => `${c.chunk.chunkId} (${c.denseScore.toFixed(3)})`)
              .join(', ')}`
          : 'Semantic paraphrase similarity (all-MiniLM-L6-v2 profile).',
    },
    {
      num: 3,
      title: 'BM25 Top-15',
      metric:
        result?.mode === 'DENSE'
          ? 'Bypassed'
          : trace
            ? `${trace.matchedTermCount} terms · ${trace.topSparseChunkId ?? '—'}`
            : 'k1=1.5, b=0.75',
      icon: Search,
      status: result?.mode === 'DENSE' ? 'MUTED' : result ? 'DONE' : 'IDLE',
      detail:
        chunks.length > 0
          ? `Top BM25 candidates: ${[...chunks]
              .sort((a, b) => b.sparseScore - a.sparseScore)
              .slice(0, 3)
              .map((c) => `${c.chunk.chunkId} (${c.sparseScore.toFixed(3)})`)
              .join(', ')}`
          : 'IDF-weighted lexical matching for section codes, ICD-10, and KES amounts.',
    },
    {
      num: 4,
      title: 'RRF & Rerank',
      metric: trace ? `${trace.retrievalMs} ms · Top ${chunks.length}` : '1/(60+rank)',
      icon: Layers,
      status: result ? 'DONE' : 'IDLE',
      detail:
        chunks.length > 0
          ? `Final top-3 after RRF + exact-section rerank: ${chunks
              .slice(0, 3)
              .map(
                (c, i) =>
                  `#${i + 1} ${c.chunk.chunkId} (rrf=${c.rrfScore.toFixed(4)}, rerank=${c.rerankScore.toFixed(3)})`
              )
              .join(' | ')}`
          : 'Reciprocal Rank Fusion over Top-15 Dense + Top-15 Sparse + cross-term reranker.',
    },
    {
      num: 5,
      title: 'Grounded JSON',
      metric: trace
        ? `${trace.synthesisMs} ms · ${result?.coverageSufficiency}`
        : 'responseSchema',
      icon: FileCheck2,
      status:
        result?.coverageSufficiency === 'FULL' ? 'OK' : result ? 'WARN' : 'IDLE',
      detail: result
        ? `Engine: ${result.engineSource} | Model: gemini-4-hydrogen (ThinkingLevel.LOW) | Segments: ${result.segments.length} | Citations attached: ${totalCitations}`
        : 'Structured JSON synthesis enforcing citationNumbers and unsupportedWarning.',
    },
  ];

  const stages = audience === 'END_USER' ? endUserStages : devStages;

  return (
    <section className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
      <div
        className={`px-4 py-2.5 flex items-center justify-between gap-3 ${
          !collapsed ? 'border-b border-slate-100' : ''
        }`}
      >
        <button
          type="button"
          onClick={() => setCollapsed((prev) => !prev)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-[#0F172A] transition-colors cursor-pointer"
        >
          <span className="font-semibold text-[#0F172A]">
            {audience === 'END_USER'
              ? 'How this was checked'
              : 'Explainable Hybrid RAG Trace'}
          </span>
          {audience === 'END_USER' && collapsed && (
            <span className="hidden sm:inline text-slate-400 font-normal">
              · {trace ? `${trace.corpusSearched} clauses scanned` : '4-step verification'}
            </span>
          )}
          {collapsed ? (
            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
          ) : (
            <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
          )}
        </button>

        {result && (
          <span className="text-[11px] font-mono tabular-nums text-slate-500">
            {loading
              ? 'Checking...'
              : audience === 'END_USER'
                ? `${(result.latencyMs / 1000).toFixed(1)}s`
                : `${result.latencyMs} ms total · ${trace?.retrievalMs ?? 0} ms retrieval · ${trace?.synthesisMs ?? 0} ms synthesis${result.cacheHit ? ' · CACHE HIT' : ''}${result.embeddingSource === 'GEMINI_EMBEDDING_2' ? ' · Gemini Embedding-2' : ''}`}
          </span>
        )}
      </div>

      {!collapsed && (
        <div>
          <div
            className={`grid grid-cols-1 divide-y md:divide-y-0 md:divide-x divide-slate-100 ${
              audience === 'END_USER' ? 'md:grid-cols-4' : 'md:grid-cols-5'
            }`}
          >
            {stages.map((st) => {
              const Icon = st.icon;
              const isSelected = selectedStage === st.num;
              const isWarn = st.status === 'WARN';
              const isOk = st.status === 'OK';
              const isMuted = st.status === 'MUTED';

              return (
                <button
                  key={st.num}
                  type="button"
                  onClick={() =>
                    setSelectedStage((prev) => (prev === st.num ? null : st.num))
                  }
                  className={`text-left px-3.5 py-2.5 transition-colors cursor-pointer min-w-0 ${
                    isSelected
                      ? 'bg-indigo-50/70'
                      : isWarn
                        ? 'bg-[#FEF3C7]/40 hover:bg-[#FEF3C7]/60'
                        : isMuted
                          ? 'bg-slate-50/80 opacity-60'
                          : 'bg-white hover:bg-slate-50/80'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono font-semibold text-slate-400 tabular-nums">
                      0{st.num}
                    </span>
                    <Icon
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isWarn
                          ? 'text-[#D97706]'
                          : isOk
                            ? 'text-[#059669]'
                            : 'text-[#4F46E5]'
                      }`}
                    />
                  </div>
                  <div className="mt-1 text-xs font-semibold text-[#0F172A] truncate">
                    {st.title}
                  </div>
                  <div
                    className={`mt-0.5 text-[11px] truncate tabular-nums ${
                      isWarn
                        ? 'text-amber-900 font-medium'
                        : isOk
                          ? 'text-[#059669] font-medium'
                          : 'text-slate-500'
                    }`}
                  >
                    {loading ? 'Running...' : st.metric}
                  </div>
                </button>
              );
            })}
          </div>

          {selectedStage !== null && (
            <div className="border-t border-slate-100 bg-slate-50/80 px-4 py-2.5 text-xs text-slate-700 leading-relaxed">
              <span className="font-semibold text-[#0F172A]">
                0{selectedStage}. {stages.find((s) => s.num === selectedStage)?.title}:{' '}
              </span>
              {stages.find((s) => s.num === selectedStage)?.detail}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
