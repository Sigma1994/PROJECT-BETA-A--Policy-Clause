import React from 'react';
import {
  AlertTriangle,
  BookCheck,
  CheckCircle2,
  FileSearch,
  ShieldAlert,
} from 'lucide-react';
import type { RetrievedChunk, SearchResponse } from '../types/rag';
import { CitationBadge } from './CitationBadge';
import { ComparisonMatrix } from './ComparisonMatrix';
import { PolicyDocumentViewer } from './PolicyDocumentViewer';

interface EndUserWorkspaceProps {
  result: SearchResponse | null;
  loading: boolean;
  error: string | null;
  activeCitation: number | null;
  onCitationHover: (citeNum: number | null) => void;
  onCitationClick: (citeNum: number) => void;
  pinnedChunks: RetrievedChunk[];
  onTogglePin: (chunk: RetrievedChunk) => void;
  onClearPinned: () => void;
  onRetrySearch: () => void;
  pipelineSlot?: React.ReactNode;
}

export const EndUserWorkspace: React.FC<EndUserWorkspaceProps> = ({
  result,
  loading,
  error,
  activeCitation,
  onCitationHover,
  onCitationClick,
  pinnedChunks,
  onTogglePin,
  onClearPinned,
  onRetrySearch,
  pipelineSlot,
}) => {
  const renderDecisionStatus = (res: SearchResponse) => {
    if (res.coverageSufficiency === 'FULL') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#059669] whitespace-nowrap shrink-0">
          <CheckCircle2 className="w-4 h-4" />
          <span>Policy Rule Confirmed</span>
        </span>
      );
    }
    if (res.coverageSufficiency === 'PARTIAL') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B45309] whitespace-nowrap shrink-0">
          <AlertTriangle className="w-4 h-4 text-[#D97706]" />
          <span>Excluded or Conditional Coverage</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B45309] whitespace-nowrap shrink-0">
        <ShieldAlert className="w-4 h-4 text-[#D97706]" />
        <span>Not Covered in Policy Wording</span>
      </span>
    );
  };

  const pinnedIds = pinnedChunks.map((p) => p.chunk.chunkId);
  const chunks = result?.retrievedChunks ?? [];

  return (
    <div className="flex-1 grid grid-cols-1 xl:grid-cols-12 min-h-0">
      {/* Center Editorial Canvas */}
      <div className="xl:col-span-7 min-w-0 p-5 sm:p-7 space-y-5">
        <section className="bg-white border border-[#E2E8F0] rounded-lg p-6 sm:p-7">
          {loading && (
            <div className="space-y-4 animate-pulse" aria-busy="true">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div className="h-4 w-48 bg-slate-200 rounded" />
                <div className="h-5 w-36 bg-slate-200 rounded" />
              </div>
              <div className="space-y-2.5 pt-1">
                <div className="h-4 w-full bg-slate-100 rounded" />
                <div className="h-4 w-11/12 bg-slate-100 rounded" />
                <div className="h-4 w-4/5 bg-slate-100 rounded" />
              </div>
            </div>
          )}

          {!loading && error && (
            <div className="rounded-lg border border-amber-300 bg-[#FEF3C7] p-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-[#D97706] shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Unable to Complete Policy Check
                  </h3>
                  <p className="mt-1 text-sm text-slate-800">{error}</p>
                  <button
                    type="button"
                    onClick={onRetrySearch}
                    className="mt-3 px-3 py-1.5 text-xs font-medium rounded-md bg-[#4F46E5] text-white hover:bg-indigo-700 cursor-pointer"
                  >
                    Retry Policy Search
                  </button>
                </div>
              </div>
            </div>
          )}

          {!loading && !error && !result && (
            <div className="py-12 text-center">
              <FileSearch className="w-8 h-8 text-slate-400 mx-auto mb-3" />
              <h2 className="text-base font-semibold text-[#0F172A]">
                Ask a coverage, waiting period, or claims question
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
                Get a plain-English coverage ruling backed by exact policy sections and page numbers.
              </p>
            </div>
          )}

          {!loading && !error && result && (
            <div className="max-w-[70ch]">
              {/* Clean Unboxed Metadata Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <BookCheck className="w-4 h-4 text-[#4F46E5]" />
                  <span className="font-semibold text-[#0F172A]">
                    Coverage Ruling
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {chunks.length} clauses verified
                  </span>
                </div>

                {renderDecisionStatus(result)}
              </div>

              {(result.coverageSufficiency !== 'FULL' || result.unsupportedWarning) && (
                <div className="mt-4 rounded-md border border-amber-200 bg-[#FEF3C7]/70 px-3.5 py-2.5">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
                    <div className="text-xs leading-relaxed text-amber-950">
                      <span className="font-semibold text-amber-900">
                        Adjudication Note:{' '}
                      </span>
                      {result.unsupportedWarning ||
                        'This request involves an exclusion, condition, or gap not fully covered by standard wording. Review the cited policy clause on the right before approving.'}
                    </div>
                  </div>
                </div>
              )}

              <h2 className="mt-5 text-lg font-semibold text-[#0F172A] tracking-tight">
                {result.query}
              </h2>

              <div className="mt-4 space-y-3.5 text-[15px] leading-[1.7] text-slate-700">
                {result.segments.map((seg, idx) => (
                  <p
                    key={idx}
                    className={
                      idx === 0
                        ? 'text-[15.5px] font-medium text-[#0F172A]'
                        : 'text-[14.5px] text-slate-700'
                    }
                  >
                    <span>{seg.text}</span>
                    {seg.citationNumbers.length > 0 && (
                      <span className="inline-flex items-center gap-1 ml-1.5 align-baseline">
                        {seg.citationNumbers.map((citeNum) => (
                          <CitationBadge
                            key={citeNum}
                            citeNum={citeNum}
                            chunkData={chunks[citeNum - 1]}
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
            </div>
          )}
        </section>

        {pipelineSlot}

        {pinnedChunks.length > 0 && (
          <ComparisonMatrix
            pinnedChunks={pinnedChunks}
            audience="END_USER"
            onRemoveChunk={(chunkId) => {
              const match = pinnedChunks.find((p) => p.chunk.chunkId === chunkId);
              if (match) onTogglePin(match);
            }}
            onClearAll={onClearPinned}
          />
        )}
      </div>

      {/* Right Document Pane: Native Policy Document Viewer */}
      <aside className="xl:col-span-5 min-w-0 border-t xl:border-t-0 xl:border-l border-[#E2E8F0] bg-white p-5 sm:p-6">
        <PolicyDocumentViewer
          chunks={chunks}
          loading={loading}
          activeCitation={activeCitation}
          onSelectCitation={onCitationClick}
          pinnedChunkIds={pinnedIds}
          onTogglePin={onTogglePin}
        />
      </aside>
    </div>
  );
};
