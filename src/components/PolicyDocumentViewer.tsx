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
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2 min-w-0">
          <BookOpen className="w-4 h-4 text-[#4F46E5] shrink-0" />
          <h3 className="text-xs font-semibold text-[#0F172A] truncate">
            Source Policy Wording
          </h3>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[11px] font-mono text-slate-500 tabular-nums mr-1">
            {currentCiteNum} / {chunks.length}
          </span>
          <button
            type="button"
            onClick={() => handleStep(safeIdx - 1)}
            disabled={safeIdx === 0}
            aria-label="Previous policy clause"
            className="p-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleStep(safeIdx + 1)}
            disabled={safeIdx >= chunks.length - 1}
            aria-label="Next policy clause"
            className="p-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Single Clean Clause Index */}
      {chunks.length > 1 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {chunks.map((rc, idx) => {
            const num = idx + 1;
            const isCurrent = idx === safeIdx;
            return (
              <button
                key={rc.chunk.chunkId}
                type="button"
                onClick={() => handleStep(idx)}
                className={`px-2.5 py-1 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isCurrent
                    ? 'bg-indigo-50 text-[#4F46E5] font-semibold'
                    : 'text-slate-500 hover:bg-slate-100 hover:text-[#0F172A]'
                }`}
              >
                <span className="font-mono tabular-nums mr-1">[{num}]</span>
                <span>{rc.chunk.sectionRef}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Primary Policy Excerpt Sheet */}
      <article className="border border-[#E2E8F0] rounded-lg bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
              <span>{DOC_FRIENDLY_NAME[current.chunk.docType] ?? current.chunk.docType}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">Page {current.chunk.page}</span>
              <span aria-hidden="true">·</span>
              <span>{current.chunk.clauseCategory}</span>
            </div>
            <h4 className="mt-1 text-sm font-semibold text-[#0F172A]">
              {current.chunk.docTitle.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim()}
            </h4>
          </div>

          <button
            type="button"
            onClick={() => onTogglePin(current)}
            title="Compare this clause alongside other pinned clauses"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isPinned
                ? 'bg-indigo-50 border-indigo-200 text-[#4F46E5]'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-[#0F172A]'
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
                <span>Compare</span>
              </>
            )}
          </button>
        </div>

        <div className="p-5 space-y-3.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-mono font-semibold text-[#4F46E5] tabular-nums">
              [{currentCiteNum}] {current.chunk.sectionRef}
            </span>
            <span>Plan Tiers: {current.chunk.planTier}</span>
          </div>

          <p className="text-[14px] leading-[1.75] text-slate-800">
            {highlightPassage(current.chunk.text, current.matchedKeywords)}
          </p>
        </div>
      </article>
    </div>
  );
};
