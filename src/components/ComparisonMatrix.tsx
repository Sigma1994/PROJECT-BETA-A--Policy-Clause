import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Table2, X } from 'lucide-react';
import type { RetrievedChunk } from '../types/rag';

interface ComparisonMatrixProps {
  pinnedChunks: RetrievedChunk[];
  audience: 'END_USER' | 'DEVELOPER';
  onRemoveChunk: (chunkId: string) => void;
  onClearAll: () => void;
}

function extractKeyFigures(text: string): string {
  const matches = new Set<string>();

  const kesMatches = text.match(/KES\s?[\d,]+(?:\.\d+)?(?:\s?[kKmM])?/g) ?? [];
  kesMatches.slice(0, 2).forEach((m) => matches.add(m.trim()));

  const durationMatches =
    text.match(/\b\d+[\s-]*(?:day|days|month|months|year|years|hour|hours)\b/gi) ?? [];
  durationMatches.slice(0, 2).forEach((m) => matches.add(m.trim()));

  const pctMatches = text.match(/\b\d+(?:\.\d+)?%/g) ?? [];
  pctMatches.slice(0, 1).forEach((m) => matches.add(m.trim()));

  if (matches.size === 0) {
    return 'Standard clause rule';
  }
  return Array.from(matches).slice(0, 3).join(' · ');
}

export const ComparisonMatrix: React.FC<ComparisonMatrixProps> = ({
  pinnedChunks,
  audience,
  onRemoveChunk,
  onClearAll,
}) => {
  const [open, setOpen] = useState(true);

  return (
    <section className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
      <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F172A] hover:text-[#4F46E5] transition-colors cursor-pointer"
        >
          <Table2 className="w-4 h-4 text-[#4F46E5]" />
          <span>Policy Clause Comparison Matrix</span>
          <span className="font-mono text-[11px] font-normal text-slate-500 tabular-nums">
            ({pinnedChunks.length} pinned)
          </span>
          {open ? (
            <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
          )}
        </button>

        {pinnedChunks.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="text-xs font-medium text-slate-500 hover:text-[#0F172A] transition-colors cursor-pointer"
          >
            Clear Matrix
          </button>
        )}
      </div>

      {open && (
        <div>
          {pinnedChunks.length === 0 ? (
            <div className="px-5 py-4 text-xs text-slate-500 leading-relaxed">
              Use <span className="font-medium text-[#0F172A]">Add to Matrix</span> in the
              policy viewer or <span className="font-medium text-[#0F172A]">Pin to Compare</span>{' '}
              on any retrieved chunk to contrast plan tiers, KES limits, and waiting periods
              in a structured table.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4 whitespace-nowrap">Policy &amp; Section</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Plan Tier</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Extracted Limit / Window</th>
                    <th className="py-2.5 px-3">Clause Excerpt</th>
                    {audience === 'DEVELOPER' && (
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">
                        Rerank / BM25
                      </th>
                    )}
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pinnedChunks.map((rc) => (
                    <tr
                      key={rc.chunk.chunkId}
                      className="align-top hover:bg-slate-50/70 transition-colors"
                    >
                      <td className="py-3 px-4 min-w-[165px]">
                        <div className="font-semibold text-[#0F172A]">
                          {rc.chunk.sectionRef}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                          Page {rc.chunk.page} · {rc.chunk.clauseCategory}
                        </div>
                        {audience === 'DEVELOPER' && (
                          <div className="text-[11px] font-mono text-[#4F46E5] mt-0.5 tabular-nums">
                            {rc.chunk.chunkId}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 text-slate-700 min-w-[115px]">
                        {rc.chunk.planTier}
                      </td>

                      <td className="py-3 px-3 font-mono text-[11px] font-medium text-[#0F172A] tabular-nums min-w-[140px]">
                        {extractKeyFigures(rc.chunk.text)}
                      </td>

                      <td className="py-3 px-3 text-slate-700 leading-relaxed min-w-[230px]">
                        {rc.chunk.text}
                      </td>

                      {audience === 'DEVELOPER' && (
                        <td className="py-3 px-3 text-right font-mono text-[11px] tabular-nums whitespace-nowrap">
                          <div className="font-semibold text-[#4F46E5]">
                            {rc.rerankScore.toFixed(3)}
                          </div>
                          <div className="text-slate-500">
                            BM25 {rc.sparseScore.toFixed(3)}
                          </div>
                        </td>
                      )}

                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onRemoveChunk(rc.chunk.chunkId)}
                          aria-label={`Remove ${rc.chunk.sectionRef} from matrix`}
                          className="p-1 text-slate-400 hover:text-slate-800 rounded cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
