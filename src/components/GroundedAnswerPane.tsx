import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSearch,
  GitBranch,
  ShieldAlert,
} from 'lucide-react';
import type { RetrievedChunk, SearchResponse } from '../types/rag';
import { CitationBadge } from './CitationBadge';
import { ComparisonMatrix } from './ComparisonMatrix';

interface GroundedAnswerPaneProps {
  result: SearchResponse | null;
  loading: boolean;
  error: string | null;
  activeCitation: number | null;
  onCitationHover: (citationNum: number | null) => void;
  onCitationClick: (citationNum: number) => void;
  pinnedChunks: RetrievedChunk[];
  onUnpinChunk: (chunkId: string) => void;
  onClearPinned: () => void;
  onSwitchToHybrid: () => void;
}

export const GroundedAnswerPane: React.FC<GroundedAnswerPaneProps> = ({
  result,
  loading,
  error,
  activeCitation,
  onCitationHover,
  onCitationClick,
  pinnedChunks,
  onUnpinChunk,
  onClearPinned,
  onSwitchToHybrid,
}) => {
  const renderSufficiencyIndicator = (res: SearchResponse) => {
    if (res.coverageSufficiency === 'FULL') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#059669] whitespace-nowrap shrink-0">
          <CheckCircle2 className="w-4 h-4" />
          <span>Full Coverage</span>
        </span>
      );
    }
    if (res.coverageSufficiency === 'PARTIAL') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B45309] whitespace-nowrap shrink-0">
          <AlertTriangle className="w-4 h-4 text-[#D97706]" />
          <span>Partial Evidence</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B45309] whitespace-nowrap shrink-0">
        <ShieldAlert className="w-4 h-4 text-[#D97706]" />
        <span>Insufficient Evidence</span>
      </span>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Main Grounded Answer Memo */}
      <section className="bg-white border border-[#E2E8F0] rounded-lg p-6">
        {loading && (
          <div className="space-y-4 animate-pulse" aria-busy="true">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div className="h-4 w-56 bg-slate-200 rounded" />
              <div className="h-5 w-28 bg-slate-200 rounded" />
            </div>
            <div className="space-y-2.5 pt-1">
              <div className="h-4 w-full bg-slate-100 rounded" />
              <div className="h-4 w-11/12 bg-slate-100 rounded" />
              <div className="h-4 w-4/5 bg-slate-100 rounded" />
            </div>
            <div className="space-y-2.5 pt-2">
              <div className="h-4 w-full bg-slate-100 rounded" />
              <div className="h-4 w-5/6 bg-slate-100 rounded" />
            </div>
          </div>
        )}

        {!loading && error && (
          <div className="rounded-lg border border-amber-300 bg-[#FEF3C7] p-4 text-slate-900">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#D97706] shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <h3 className="text-sm font-semibold text-slate-900">
                  Retrieval Pipeline Notice
                </h3>
                <p className="mt-1 text-sm text-slate-800 leading-relaxed">{error}</p>
                <div className="mt-3">
                  <button
                    type="button"
                    onClick={onSwitchToHybrid}
                    className="px-3 py-1.5 text-xs font-medium rounded-md bg-indigo-600 text-white hover:bg-indigo-700 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Switch to Hybrid Dense + Sparse + Rerank
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {!loading && !error && !result && (
          <div className="py-10 text-center">
            <FileSearch className="w-8 h-8 text-slate-400 mx-auto mb-3" />
            <h2 className="text-base font-semibold text-[#0F172A]">
              Enter a policy or claims adjudication query
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
              Test exact clause codes, ICD-10 conditions, tabular tier limits, or natural
              language paraphrases across Hybrid RRF, Dense, Sparse, and Live Qdrant modes.
            </p>
          </div>
        )}

        {!loading && !error && result && (
          <div className="max-w-[72ch]">
            {/* Unboxed Metadata Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <span className="font-semibold text-[#0F172A]">
                  {result.engineSource === 'LIVE_QDRANT_BACKEND'
                    ? 'Live Qdrant Backend'
                    : 'In-App Hybrid Engine'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {result.mode === 'HYBRID'
                    ? 'Hybrid Dense + Sparse + Rerank'
                    : result.mode === 'DENSE'
                      ? 'Dense Semantic Only'
                      : result.mode === 'SPARSE'
                        ? 'Sparse Lexical Only'
                        : 'Live Qdrant RRF'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-slate-700">
                  {result.latencyMs} ms
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums text-slate-700">
                  {result.retrievedChunks.length} sources
                </span>
                {result.embeddingSource === 'GEMINI_EMBEDDING_2' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#4F46E5] font-medium">Gemini Embedding-2</span>
                  </>
                )}
                {result.cacheHit && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#059669] font-medium">Cache Hit</span>
                  </>
                )}
              </div>

              {renderSufficiencyIndicator(result)}
            </div>

            {/* Decomposed Multi-Clause Sub-Queries */}
            {result.decomposedQueries && result.decomposedQueries.length > 1 && (
              <div className="mt-3.5 px-3.5 py-2.5 rounded-md bg-slate-50 border border-slate-200/80 text-xs">
                <div className="flex items-center gap-1.5 font-medium text-slate-700 mb-1">
                  <GitBranch className="w-3.5 h-3.5 text-[#4F46E5]" />
                  <span>
                    Decomposed into {result.decomposedQueries.length} sub-queries (RRF merged):
                  </span>
                </div>
                <ol className="list-decimal list-inside space-y-0.5 text-slate-600">
                  {result.decomposedQueries.map((sq, idx) => (
                    <li key={idx}>{sq}</li>
                  ))}
                </ol>
              </div>
            )}

            {/* Unsupported / Partial Claim Warning Banner */}
            {(result.coverageSufficiency !== 'FULL' || result.unsupportedWarning) && (
              <div className="mt-4 rounded-lg border border-amber-300 bg-[#FEF3C7] px-4 py-3 text-slate-900">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
                  <div className="text-xs leading-relaxed">
                    <span className="font-semibold text-amber-900">
                      Unsupported Claim Warning:{' '}
                    </span>
                    <span className="text-amber-950">
                      {result.unsupportedWarning ||
                        'Retrieved policy chunks only partially support this query.'}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Query Headline */}
            <div className="mt-5">
              <h2 className="text-lg font-semibold text-[#0F172A] tracking-tight">
                {result.query}
              </h2>
            </div>

            {/* Grounded Narrative Segments with Hover-Peek Citation Badges */}
            <div className="mt-4 space-y-3.5 text-[15px] leading-[1.68] text-slate-800">
              {result.segments.map((seg, idx) => (
                <p key={idx}>
                  <span>{seg.text}</span>
                  {seg.citationNumbers.length > 0 && (
                    <span className="inline-flex items-center gap-1 ml-1.5 align-baseline">
                      {seg.citationNumbers.map((citeNum) => (
                        <CitationBadge
                          key={citeNum}
                          citeNum={citeNum}
                          chunkData={result.retrievedChunks[citeNum - 1]}
                          isActive={activeCitation === citeNum}
                          onHover={onCitationHover}
                          onClick={onCitationClick}
                        />
                      ))}
                    </span>
                  )}
                </p>
              ))}
            </div>

            {/* Cited Sources Index Strip */}
            {result.retrievedChunks.length > 0 && (
              <div className="mt-6 pt-4 border-t border-slate-100">
                <div className="text-xs font-medium text-slate-500 mb-2">
                  Cited Clause Index
                </div>
                <div className="flex flex-wrap gap-2">
                  {result.retrievedChunks.map((rc, idx) => {
                    const num = idx + 1;
                    const isActive = activeCitation === num;
                    return (
                      <button
                        key={rc.chunk.chunkId}
                        type="button"
                        onMouseEnter={() => onCitationHover(num)}
                        onMouseLeave={() => onCitationHover(null)}
                        onClick={() => onCitationClick(num)}
                        className={`text-left px-2.5 py-1.5 rounded-md border text-xs transition-colors cursor-pointer ${
                          isActive
                            ? 'border-[#4F46E5] bg-indigo-50/70 text-[#0F172A]'
                            : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:border-indigo-200 hover:bg-indigo-50/30'
                        }`}
                      >
                        <span className="font-mono font-semibold text-[#4F46E5] tabular-nums mr-1.5">
                          [{num}]
                        </span>
                        <span className="font-medium">{rc.chunk.sectionRef}</span>
                        <span className="text-slate-400 mx-1">·</span>
                        <span className="text-slate-600">{rc.chunk.chunkId}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Hebbia-Style Clause Comparison Matrix */}
      <ComparisonMatrix
        pinnedChunks={pinnedChunks}
        audience="DEVELOPER"
        onRemoveChunk={onUnpinChunk}
        onClearAll={onClearPinned}
      />
    </div>
  );
};
