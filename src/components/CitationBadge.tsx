import React, { useState } from 'react';
import type { RetrievedChunk } from '../types/rag';

interface CitationBadgeProps {
  citeNum: number;
  chunkData?: RetrievedChunk;
  isActive: boolean;
  onHover: (citeNum: number | null) => void;
  onClick: (citeNum: number) => void;
}

export const CitationBadge: React.FC<CitationBadgeProps> = ({
  citeNum,
  chunkData,
  isActive,
  onHover,
  onClick,
}) => {
  const [peekOpen, setPeekOpen] = useState(false);

  const handleEnter = () => {
    setPeekOpen(true);
    onHover(citeNum);
  };

  const handleLeave = () => {
    setPeekOpen(false);
    onHover(null);
  };

  return (
    <span
      className="relative inline-block align-baseline"
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
    >
      <button
        type="button"
        onClick={() => onClick(citeNum)}
        onFocus={() => setPeekOpen(true)}
        onBlur={() => setPeekOpen(false)}
        aria-label={
          chunkData
            ? `Inspect citation ${citeNum}: ${chunkData.chunk.sectionRef}, Page ${chunkData.chunk.page}`
            : `Inspect citation ${citeNum}`
        }
        className={`inline-flex items-center justify-center px-1.5 py-0.5 text-[11px] font-mono font-semibold tabular-nums rounded transition-colors cursor-pointer ${
          isActive
            ? 'bg-[#4F46E5] text-white'
            : 'bg-indigo-50 text-[#4F46E5] hover:bg-indigo-100 border border-indigo-200'
        }`}
      >
        [{citeNum}]
      </button>

      {peekOpen && chunkData && (
        <span
          role="tooltip"
          className="hidden sm:block absolute left-1/2 -translate-x-1/2 bottom-full mb-2 w-80 z-40 rounded-lg border border-[#E2E8F0] bg-white p-3.5 shadow-lg text-left pointer-events-none"
        >
          <span className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
            <span className="font-mono font-semibold text-[#4F46E5] tabular-nums">
              [{citeNum}] {chunkData.chunk.sectionRef}
            </span>
            <span className="tabular-nums">Page {chunkData.chunk.page}</span>
          </span>
          <span className="block mt-1 text-xs font-semibold text-[#0F172A] truncate">
            {chunkData.chunk.docTitle.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim()}
          </span>
          <span className="block mt-1.5 text-[11px] text-slate-700 leading-relaxed line-clamp-4">
            {chunkData.chunk.text}
          </span>
          <span className="block mt-2 pt-1.5 border-t border-slate-100 text-[10px] text-slate-500">
            Click badge to lock in right-hand viewer
          </span>
        </span>
      )}
    </span>
  );
};
