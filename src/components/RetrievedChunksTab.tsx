import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Pin } from 'lucide-react';
import type { RetrievedChunk } from '../types/rag';

interface RetrievedChunksTabProps {
  chunks: RetrievedChunk[];
  loading: boolean;
  activeCitation: number | null;
  pinnedChunkIds: string[];
  onTogglePin: (chunk: RetrievedChunk) => void;
}

function highlightKeywords(text: string, keywords: string[]): React.ReactNode {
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
        className="bg-indigo-50 text-indigo-900 font-medium px-0.5 rounded"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export const RetrievedChunksTab: React.FC<RetrievedChunksTabProps> = ({
  chunks,
  loading,
  activeCitation,
  pinnedChunkIds,
  onTogglePin,
}) => {
  const cardRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  // Default: expand top 2 ranked chunks, collapse #3-#5
  useEffect(() => {
    const initial: Record<string, boolean> = {};
    chunks.forEach((rc, idx) => {
      initial[rc.chunk.chunkId] = idx < 2;
    });
    setExpandedIds(initial);
  }, [chunks]);

  // Auto-expand and scroll when citation is clicked/highlighted
  useEffect(() => {
    if (activeCitation && chunks[activeCitation - 1]) {
      const targetId = chunks[activeCitation - 1].chunk.chunkId;
      setExpandedIds((prev) => ({ ...prev, [targetId]: true }));
      if (cardRefs.current[activeCitation]) {
        cardRefs.current[activeCitation]?.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
        });
      }
    }
  }, [activeCitation, chunks]);

  const toggleExpand = (chunkId: string) => {
    setExpandedIds((prev) => ({ ...prev, [chunkId]: !prev[chunkId] }));
  };

  const allExpanded =
    chunks.length > 0 && chunks.every((rc) => expandedIds[rc.chunk.chunkId]);

  const handleToggleAll = () => {
    const nextVal = !allExpanded;
    const updated: Record<string, boolean> = {};
    chunks.forEach((rc) => {
      updated[rc.chunk.chunkId] = nextVal;
    });
    setExpandedIds(updated);
  };

  if (loading) {
    return (
      <div className="space-y-3 animate-pulse">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5"
          >
            <div className="h-3.5 w-48 bg-slate-200 rounded" />
            <div className="h-3 w-full bg-slate-100 rounded" />
            <div className="h-3 w-5/6 bg-slate-100 rounded" />
            <div className="grid grid-cols-4 gap-2 pt-2">
              <div className="h-2 bg-slate-100 rounded" />
              <div className="h-2 bg-slate-100 rounded" />
              <div className="h-2 bg-slate-100 rounded" />
              <div className="h-2 bg-slate-100 rounded" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (chunks.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 text-center text-xs text-slate-500">
        No retrieved policy chunks for the current query or filter combination.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between px-1 text-xs text-slate-500">
        <span className="tabular-nums">Showing top {chunks.length} ranked passages</span>
        <button
          type="button"
          onClick={handleToggleAll}
          className="font-medium text-[#4F46E5] hover:text-indigo-700 transition-colors cursor-pointer"
        >
          {allExpanded ? 'Collapse all snippets' : 'Expand all snippets'}
        </button>
      </div>

      {chunks.map((rc, idx) => {
        const citeNum = idx + 1;
        const isHighlighted = activeCitation === citeNum;
        const isPinned = pinnedChunkIds.includes(rc.chunk.chunkId);
        const pinSlotIndex = pinnedChunkIds.indexOf(rc.chunk.chunkId);
        const isExpanded = Boolean(expandedIds[rc.chunk.chunkId]);

        const rrfPct = Math.min(100, Math.round((rc.rrfScore / 0.0328) * 100));
        const densePct = Math.min(100, Math.round(rc.denseScore * 100));
        const sparsePct = Math.min(100, Math.round(rc.sparseScore * 100));
        const rerankPct = Math.min(100, Math.round(rc.rerankScore * 100));

        return (
          <article
            key={rc.chunk.chunkId}
            ref={(el: HTMLDivElement | null) => {
              cardRefs.current[citeNum] = el;
            }}
            className={`bg-white rounded-lg p-4 border transition-all duration-150 ${
              isHighlighted
                ? 'border-[#4F46E5] ring-2 ring-indigo-500/20'
                : 'border-[#E2E8F0] hover:border-slate-300'
            }`}
          >
            {/* Header Line */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                  <span className="font-mono font-semibold text-[#4F46E5] tabular-nums">
                    [{citeNum}]
                  </span>
                  <span className="font-mono font-medium text-[#0F172A] tabular-nums">
                    {rc.chunk.chunkId}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-slate-800">{rc.chunk.sectionRef}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">Page {rc.chunk.page}</span>
                </div>
                <h3 className="mt-1 text-xs font-semibold text-[#0F172A] truncate">
                  {rc.chunk.docTitle}
                </h3>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  {rc.chunk.clauseCategory} · Tier: {rc.chunk.planTier}
                </div>
              </div>

              <button
                type="button"
                onClick={() => onTogglePin(rc)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isPinned
                    ? 'bg-indigo-50 border-indigo-200 text-[#4F46E5]'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                {isPinned ? (
                  <>
                    <Check className="w-3 h-3" />
                    <span>Pinned {pinSlotIndex === 0 ? 'A' : 'B'}</span>
                  </>
                ) : (
                  <>
                    <Pin className="w-3 h-3" />
                    <span>Pin to Matrix</span>
                  </>
                )}
              </button>
            </div>

            {/* Collapsible Clause Body */}
            <div className="mt-2.5">
              <p
                className={`text-xs text-slate-700 leading-relaxed ${
                  isExpanded ? '' : 'line-clamp-2'
                }`}
              >
                {highlightKeywords(rc.chunk.text, rc.matchedKeywords)}
              </p>
              <button
                type="button"
                onClick={() => toggleExpand(rc.chunk.chunkId)}
                className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#4F46E5] hover:text-indigo-700 cursor-pointer"
              >
                {isExpanded ? (
                  <>
                    <ChevronUp className="w-3 h-3" />
                    <span>Collapse snippet</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3 h-3" />
                    <span>Show full clause</span>
                  </>
                )}
              </button>
            </div>

            {/* Matched Lexical Keywords */}
            {rc.matchedKeywords.length > 0 && (
              <div className="mt-2 text-[11px] text-slate-500 truncate">
                <span className="font-medium text-slate-600">Matched terms: </span>
                <span className="font-mono text-slate-600">
                  {rc.matchedKeywords.slice(0, 6).join(', ')}
                </span>
              </div>
            )}

            {/* Proportional Retrieval Score Bars */}
            <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-2 gap-x-4 gap-y-2">
              <div>
                <div className="flex justify-between text-[11px] text-slate-600 mb-1">
                  <span>Dense Score</span>
                  <span className="font-mono tabular-nums">{rc.denseScore.toFixed(3)}</span>
                </div>
                <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-sky-500 rounded-full"
                    style={{ width: `${densePct}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex justify-between text-[11px] text-slate-600 mb-1">
                  <span>Sparse BM25</span>
                  <span className="font-mono tabular-nums">{rc.sparseScore.toFixed(3)}</span>
                </div>
                <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-amber-500 rounded-full"
                    style={{ width: `${sparsePct}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex justify-between text-[11px] text-slate-600 mb-1">
                  <span>RRF Fusion</span>
                  <span className="font-mono tabular-nums">{rc.rrfScore.toFixed(4)}</span>
                </div>
                <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-indigo-400 rounded-full"
                    style={{ width: `${rrfPct}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex justify-between text-[11px] text-slate-700 font-medium mb-1">
                  <span>Rerank Score</span>
                  <span className="font-mono tabular-nums text-[#4F46E5]">
                    {rc.rerankScore.toFixed(3)}
                  </span>
                </div>
                <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#4F46E5] rounded-full"
                    style={{ width: `${rerankPct}%` }}
                  />
                </div>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
};
