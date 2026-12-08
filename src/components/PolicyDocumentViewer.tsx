import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  FileText,
  Pin,
} from 'lucide-react';
import type { RetrievedChunk } from '../types/rag';

interface PolicyDocumentViewerProps {
  chunks: RetrievedChunk[];
  loading: boolean;
  activeCitation: number | null;
  onSelectCitation: (citeNum: number) => void;
  pinnedChunkIds: string[];
  onTogglePin: (chunk: RetrievedChunk) => void;
}

const DOC_FRIENDLY_NAME: Record<string, string> = {
  HEALTH_POLICY: 'Health & Medical Cover',
  MOTOR_POLICY: 'Motor Commercial & PSV',
  GROUP_LIFE: 'Group Life & Credit Shield',
  CLAIMS_SOP: 'Claims & Pre-Authorization SOP',
};

function highlightPassage(text: string, keywords: string[]): React.ReactNode {
  if (!keywords || keywords.length === 0) return text;
  const escaped = keywords
    .filter((k) => k.trim().length >= 3)
    .sort((a, b) => b.length - a.length)
    .slice(0, 12)
    .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

  if (escaped.length === 0) return text;
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(regex);

  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark
        key={idx}
        className="bg-[#FEF08A]/75 text-[#0F172A] font-medium px-0.5 rounded-xs"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export const PolicyDocumentViewer: React.FC<PolicyDocumentViewerProps> = ({
  chunks,
  loading,
  activeCitation,
  onSelectCitation,
  pinnedChunkIds,
  onTogglePin,
}) => {
  const [selectedIdx, setSelectedIdx] = useState(0);

  useEffect(() => {
    setSelectedIdx(0);
  }, [chunks]);

  useEffect(() => {
    if (activeCitation && activeCitation >= 1 && activeCitation <= chunks.length) {
      setSelectedIdx(activeCitation - 1);
    }
  }, [activeCitation, chunks.length]);

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse" aria-busy="true">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="h-4 w-44 bg-slate-200 rounded" />
          <div className="h-6 w-24 bg-slate-100 rounded" />
        </div>
        <div className="border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="h-3.5 w-32 bg-slate-200 rounded" />
          <div className="h-4 w-3/4 bg-slate-200 rounded" />
          <div className="space-y-2 pt-2">
            <div className="h-3.5 w-full bg-slate-100 rounded" />
            <div className="h-3.5 w-11/12 bg-slate-100 rounded" />
            <div className="h-3.5 w-4/5 bg-slate-100 rounded" />
          </div>
        </div>
      </div>
    );
  }

  if (chunks.length === 0) {
    return (
      <div className="py-12 text-center border border-dashed border-slate-200 rounded-lg px-5">
        <FileText className="w-7 h-7 text-slate-400 mx-auto mb-2.5" />
        <p className="text-xs font-medium text-[#0F172A]">
          No policy wording excerpts loaded
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Try clearing filters in the left rail or asking another coverage question.
        </p>
      </div>
    );
  }

  const safeIdx = Math.min(selectedIdx, chunks.length - 1);
  const current = chunks[safeIdx];
  const currentCiteNum = safeIdx + 1;
  const isPinned = pinnedChunkIds.includes(current.chunk.chunkId);

  const handleStep = (nextIdx: number) => {
    if (nextIdx < 0 || nextIdx >= chunks.length) return;
    setSelectedIdx(nextIdx);
    onSelectCitation(nextIdx + 1);
  };

  return (
    <div className="space-y-4">
      {/* Document Viewer Header */}
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
        <div className="flex items-center gap-2 min-w-0">
          <BookOpen className="w-4 h-4 text-[#4F46E5] shrink-0" />
          <h3 className="text-xs font-semibold text-[#0F172A] truncate">
            Official Policy Document Viewer
          </h3>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[11px] font-mono text-slate-500 tabular-nums mr-1">
            Clause {currentCiteNum} of {chunks.length}
          </span>
          <button
            type="button"
            onClick={() => handleStep(safeIdx - 1)}
            disabled={safeIdx === 0}
            aria-label="Previous policy clause"
            className="p-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleStep(safeIdx + 1)}
            disabled={safeIdx >= chunks.length - 1}
            aria-label="Next policy clause"
            className="p-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Quick Jump Clause Index */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {chunks.map((rc, idx) => {
          const num = idx + 1;
          const isCurrent = idx === safeIdx;
          return (
            <button
              key={rc.chunk.chunkId}
              type="button"
              onClick={() => handleStep(idx)}
              className={`px-2.5 py-1.5 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isCurrent
                  ? 'border-[#4F46E5] bg-indigo-50 text-[#4F46E5] font-semibold'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <span className="font-mono tabular-nums mr-1">[{num}]</span>
              <span>{rc.chunk.sectionRef}</span>
            </button>
          );
        })}
      </div>

      {/* Primary Styled Policy Page Sheet */}
      <article className="border border-[#E2E8F0] rounded-lg bg-[#F8FAFC]/60 overflow-hidden">
        {/* Document Metadata Sheet Bar */}
        <div className="bg-white px-5 py-3.5 border-b border-[#E2E8F0] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
              <span>{DOC_FRIENDLY_NAME[current.chunk.docType] ?? current.chunk.docType}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">Page {current.chunk.page}</span>
              <span aria-hidden="true">·</span>
              <span>{current.chunk.clauseCategory}</span>
            </div>
            <h4 className="mt-1 text-sm font-semibold text-[#0F172A]">
              {current.chunk.docTitle}
            </h4>
          </div>

          <button
            type="button"
            onClick={() => onTogglePin(current)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isPinned
                ? 'bg-indigo-50 border-indigo-200 text-[#4F46E5]'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {isPinned ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>In Matrix</span>
              </>
            ) : (
              <>
                <Pin className="w-3.5 h-3.5" />
                <span>Add to Matrix</span>
              </>
            )}
          </button>
        </div>

        {/* Formal Policy Wording Excerpt */}
        <div className="p-5 bg-white space-y-4">
          <div className="flex items-center justify-between text-xs">
            <span className="font-mono font-semibold text-[#4F46E5] tabular-nums">
              [{currentCiteNum}] {current.chunk.sectionRef}
            </span>
            <span className="text-slate-500">Plan Tiers: {current.chunk.planTier}</span>
          </div>

          <p className="text-[14px] leading-[1.75] text-slate-800">
            {highlightPassage(current.chunk.text, current.matchedKeywords)}
          </p>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
            <span>Verified handbook excerpt</span>
            <span className="tabular-nums">
              Page {current.chunk.page} · {current.chunk.sectionRef}
            </span>
          </div>
        </div>
      </article>

      {/* Secondary Supporting Clauses Quick List */}
      {chunks.length > 1 && (
        <div className="space-y-1.5 pt-1">
          <div className="text-[11px] font-semibold text-slate-500">
            Other Cited Clauses in This Check
          </div>
          <div className="divide-y divide-slate-100 border border-[#E2E8F0] rounded-lg bg-white">
            {chunks.map((rc, idx) => {
              if (idx === safeIdx) return null;
              const num = idx + 1;
              return (
                <button
                  key={rc.chunk.chunkId}
                  type="button"
                  onClick={() => handleStep(idx)}
                  className="w-full text-left px-3.5 py-2.5 hover:bg-slate-50 transition-colors flex items-start justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[#0F172A] truncate">
                      <span className="font-mono text-[#4F46E5] tabular-nums mr-1.5">
                        [{num}]
                      </span>
                      {rc.chunk.sectionRef} · {rc.chunk.docTitle}
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500 truncate">
                      {rc.chunk.text}
                    </p>
                  </div>
                  <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                    p. {rc.chunk.page}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
