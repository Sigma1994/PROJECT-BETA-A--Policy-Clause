import React, { useRef, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Play,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react';
import type { EvalQueryPair, EvalRunResponse } from '../types/rag';

interface EvalBenchmarkTabProps {
  evalData: EvalRunResponse | null;
  loading: boolean;
  error: string | null;
  onRunBuiltIn: (includeFaithfulness: boolean) => void;
  onRunCustom: (dataset: EvalQueryPair[], includeFaithfulness: boolean) => void;
  onImportColabBenchmark: (imported: EvalRunResponse) => void;
}

type DifficultyFilter =
  | 'ALL'
  | 'EXACT_CLAUSE'
  | 'SEMANTIC_PARAPHRASE'
  | 'TABULAR_LIMIT'
  | 'DISAGREEMENTS';

function parseCsvEval(csvText: string): EvalQueryPair[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const rows: EvalQueryPair[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    if (cols.length < 4) continue;
    const [id, query, category, expectedRaw, difficultyRaw] = cols;
    const expectedChunkIds = expectedRaw
      .split(/[;|]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!query || expectedChunkIds.length === 0) continue;

    rows.push({
      id: id || `CSV-${i}`,
      query,
      category: (category as EvalQueryPair['category']) || 'Waiting Periods',
      expectedChunkIds,
      difficulty: (difficultyRaw as EvalQueryPair['difficulty']) || 'EXACT_CLAUSE',
    });
  }
  return rows;
}

export const EvalBenchmarkTab: React.FC<EvalBenchmarkTabProps> = ({
  evalData,
  loading,
  error,
  onRunBuiltIn,
  onRunCustom,
  onImportColabBenchmark,
}) => {
  const [filter, setFilter] = useState<DifficultyFilter>('ALL');
  const [includeFaithfulness, setIncludeFaithfulness] = useState<boolean>(true);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setUploadError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const content = await file.text();

      if (file.name.toLowerCase().endsWith('.json')) {
        const json = JSON.parse(content);

        // Support importing precomputed Colab/Qdrant eval_benchmarks.json
        if (json && !Array.isArray(json) && Array.isArray(json.metrics)) {
          const imported: EvalRunResponse = {
            metrics: json.metrics,
            perQuery: Array.isArray(json.perQuery) ? json.perQuery : [],
            difficultyBreakdown: Array.isArray(json.difficultyBreakdown)
              ? json.difficultyBreakdown
              : [],
            diagnosticsSummary: json.diagnosticsSummary ?? null,
            faithfulnessAudit: json.faithfulnessAudit ?? null,
            totalIndexedChunks:
              typeof json.totalIndexedChunks === 'number'
                ? json.totalIndexedChunks
                : undefined,
            datasetSource: 'COLAB_QDRANT_EXPORT',
          };
          onImportColabBenchmark(imported);
          return;
        }

        if (!Array.isArray(json)) {
          throw new Error(
            'JSON must be either a query-pair array or a Colab eval_benchmarks.json object containing metrics[].'
          );
        }
        if (json.length === 0) {
          throw new Error('Uploaded JSON array is empty.');
        }
        onRunCustom(json, includeFaithfulness);
      } else if (file.name.toLowerCase().endsWith('.csv')) {
        const parsed = parseCsvEval(content);
        if (parsed.length === 0) {
          throw new Error(
            'No valid CSV rows found. Format: id,query,category,expectedChunkIds,difficulty'
          );
        }
        onRunCustom(parsed, includeFaithfulness);
      } else {
        throw new Error('Upload a .json or .csv benchmark file.');
      }
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Failed to parse benchmark file.'
      );
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const filteredQueries = (evalData?.perQuery ?? []).filter((row) => {
    if (filter === 'ALL') return true;
    if (filter === 'DISAGREEMENTS') {
      return !row.denseHitAt5 || !row.sparseHitAt5 || !row.hybridHitAt5;
    }
    return row.difficulty === filter;
  });

  return (
    <div className="space-y-4">
      {/* Control Card */}
      <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#0F172A]">
              Recall@K, MRR &amp; Faithfulness Benchmark
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Compare Dense, Sparse BM25, and Hybrid RRF across 30 queries or import Colab{' '}
              <span className="font-mono">eval_benchmarks.json</span>.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.csv"
              onChange={handleFileUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload JSON/CSV</span>
            </button>

            <button
              type="button"
              onClick={() => onRunBuiltIn(includeFaithfulness)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[#4F46E5] text-white hover:bg-indigo-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{loading ? 'Running Eval...' : 'Run 30-Query Benchmark'}</span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
          <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeFaithfulness}
              onChange={(e) => setIncludeFaithfulness(e.target.checked)}
              className="rounded border-slate-300 text-[#4F46E5] focus:ring-indigo-500"
            />
            <span>Run Gemini citation faithfulness &amp; grounding audit (stratified sample)</span>
          </label>
        </div>

        {(error || uploadError) && (
          <div className="rounded-lg border border-amber-300 bg-[#FEF3C7] px-3 py-2 text-xs text-amber-950">
            {uploadError || error}
          </div>
        )}
      </div>

      {loading && !evalData && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 text-center text-xs text-slate-500 animate-pulse">
          Executing 30 queries across Dense, Sparse BM25, and Hybrid RRF pipelines...
        </div>
      )}

      {!loading && !evalData && (
        <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 text-center">
          <BarChart3 className="w-7 h-7 text-slate-400 mx-auto mb-2" />
          <p className="text-xs text-slate-600">
            Click <span className="font-semibold text-[#0F172A]">Run 30-Query Benchmark</span> to
            measure Recall@3, Recall@5, MRR, and citation faithfulness, or upload{' '}
            <span className="font-mono">eval_benchmarks.json</span> from Google Colab.
          </p>
        </div>
      )}

      {evalData && (
        <>
          {/* Metrics Comparison Table */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#0F172A] tabular-nums">
                Aggregate Pipeline Metrics ({evalData.metrics[0]?.totalQueries ?? 0} Queries
                {evalData.totalIndexedChunks
                  ? ` · ${evalData.totalIndexedChunks.toLocaleString()} Indexed Chunks`
                  : ''}
                )
              </span>
              <span className="text-[11px] text-slate-500">
                {evalData.datasetSource === 'COLAB_QDRANT_EXPORT'
                  ? 'Colab / Qdrant Cloud Export'
                  : evalData.datasetSource === 'CUSTOM_UPLOAD'
                    ? 'Custom Query Upload'
                    : 'Built-in 30-Query Corpus'}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-100 text-slate-500 bg-slate-50/70">
                    <th className="py-2.5 px-3 font-medium">Pipeline Mode</th>
                    <th className="py-2.5 px-3 font-medium text-right">Recall@3</th>
                    <th className="py-2.5 px-3 font-medium text-right">Recall@5</th>
                    <th className="py-2.5 px-3 font-medium text-right">MRR</th>
                    <th className="py-2.5 px-3 font-medium text-right">Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {evalData.metrics.map((m) => {
                    const isHybrid = m.mode.startsWith('Hybrid');
                    return (
                      <tr
                        key={m.mode}
                        className={isHybrid ? 'bg-indigo-50/40 font-medium' : 'hover:bg-slate-50'}
                      >
                        <td className="py-2.5 px-3 text-[#0F172A]">{m.mode}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {(m.recallAt3 * 100).toFixed(1)}%
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono tabular-nums ${
                            isHybrid ? 'text-[#059669] font-semibold' : ''
                          }`}
                        >
                          {(m.recallAt5 * 100).toFixed(1)}%
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {m.mrr.toFixed(3)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                          {m.avgLatencyMs.toFixed(2)} ms
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Faithfulness & Citation Grounding Audit Card */}
            {evalData.faithfulnessAudit && (
              <div className="p-4 border-t border-slate-100 bg-emerald-50/40">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0F172A] mb-2">
                  <ShieldCheck className="w-4 h-4 text-[#059669]" />
                  <span>
                    Citation Faithfulness Audit ({evalData.faithfulnessAudit.auditedQueries}{' '}
                    stratified queries)
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-3 text-xs">
                  <div>
                    <div className="text-[11px] text-slate-500">Citation Coverage</div>
                    <div className="font-mono font-semibold text-[#0F172A] tabular-nums">
                      {(evalData.faithfulnessAudit.avgCitationCoverage * 100).toFixed(1)}%
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Claim Faithfulness</div>
                    <div className="font-mono font-semibold text-[#059669] tabular-nums">
                      {(evalData.faithfulnessAudit.avgFaithfulness * 100).toFixed(1)}%
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Unsupported Rate</div>
                    <div className="font-mono font-semibold text-slate-700 tabular-nums">
                      {(evalData.faithfulnessAudit.unsupportedClaimRate * 100).toFixed(1)}%
                    </div>
                  </div>
                </div>
                <p className="mt-2 text-[11px] text-slate-600 leading-relaxed">
                  {evalData.faithfulnessAudit.notes}
                </p>
              </div>
            )}

            {/* Visual Bar Chart by Difficulty */}
            {evalData.difficultyBreakdown.length > 0 && (
              <div className="p-4 border-t border-slate-100 space-y-3">
                <div className="text-[11px] font-medium text-slate-500">
                  Recall@5 Comparison by Query Difficulty
                </div>
                {evalData.difficultyBreakdown.map((b) => (
                  <div key={b.difficulty} className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-slate-700">
                        {b.difficulty === 'EXACT_CLAUSE'
                          ? 'Exact Clause & ICD-10'
                          : b.difficulty === 'SEMANTIC_PARAPHRASE'
                            ? 'Semantic Paraphrase'
                            : 'Tabular Tier Limits'}{' '}
                        <span className="text-slate-400 tabular-nums">({b.count})</span>
                      </span>
                      <span className="font-mono tabular-nums text-slate-600">
                        D {(b.denseRecallAt5 * 100).toFixed(0)}% · S{' '}
                        {(b.sparseRecallAt5 * 100).toFixed(0)}% ·{' '}
                        <span className="text-[#4F46E5] font-semibold">
                          H {(b.hybridRecallAt5 * 100).toFixed(0)}%
                        </span>
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-sky-500 rounded-full"
                          style={{ width: `${Math.round(b.denseRecallAt5 * 100)}%` }}
                        />
                      </div>
                      <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-amber-500 rounded-full"
                          style={{ width: `${Math.round(b.sparseRecallAt5 * 100)}%` }}
                        />
                      </div>
                      <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#4F46E5] rounded-full"
                          style={{ width: `${Math.round(b.hybridRecallAt5 * 100)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                ))}
                <div className="flex items-center gap-4 pt-1 text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-1.5 bg-sky-500 rounded-full inline-block" />
                    Dense Only
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-1.5 bg-amber-500 rounded-full inline-block" />
                    Sparse BM25
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-1.5 bg-[#4F46E5] rounded-full inline-block" />
                    Hybrid RRF
                  </span>
                </div>
              </div>
            )}

            {evalData.diagnosticsSummary && (
              <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/70 text-xs text-slate-700 leading-relaxed">
                <span className="font-semibold text-[#0F172A]">Benchmark Diagnostics: </span>
                {evalData.diagnosticsSummary}
              </div>
            )}
          </div>

          {/* Per-Query Failure Inspector */}
          {evalData.perQuery.length > 0 && (
            <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#0F172A]">
                  Per-Query Failure Inspector
                </span>
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      ['ALL', 'All'],
                      ['DISAGREEMENTS', 'Misses'],
                      ['EXACT_CLAUSE', 'Exact'],
                      ['SEMANTIC_PARAPHRASE', 'Paraphrase'],
                      ['TABULAR_LIMIT', 'Tabular'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setFilter(val)}
                      className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                        filter === val
                          ? 'bg-indigo-50 text-[#4F46E5]'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="divide-y divide-slate-100 max-h-[380px] overflow-y-auto">
                {filteredQueries.map((row) => (
                  <div key={row.id} className="p-3 text-xs space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-mono text-[11px] text-slate-500 mr-1.5 tabular-nums">
                          {row.id}
                        </span>
                        <span className="font-medium text-[#0F172A]">{row.query}</span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="font-mono tabular-nums">
                        Expected: {row.expectedChunkIds.join(', ')}
                      </span>
                      <div className="flex items-center gap-3 font-mono tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          D@5:
                          {row.denseHitAt5 ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#059669]" />
                          ) : (
                            <XCircle className="w-3.5 h-3.5 text-[#D97706]" />
                          )}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          S@5:
                          {row.sparseHitAt5 ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#059669]" />
                          ) : (
                            <XCircle className="w-3.5 h-3.5 text-[#D97706]" />
                          )}
                        </span>
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                          H@5:
                          {row.hybridHitAt5 ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#059669]" />
                          ) : (
                            <XCircle className="w-3.5 h-3.5 text-[#D97706]" />
                          )}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
