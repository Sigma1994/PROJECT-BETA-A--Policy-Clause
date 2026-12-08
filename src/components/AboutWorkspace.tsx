import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Cpu,
  Database,
  Edit3,
  FileCheck2,
  GitBranch,
  Layers,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Server,
  ShieldAlert,
  Table2,
} from 'lucide-react';
import type {
  EvalRunResponse,
  QdrantStatusResponse,
  RetrievalMode,
} from '../types/rag';

export interface AboutCustomContent {
  headline: string;
  overviewParagraph: string;
  corpusScopeNote: string;
  pipelineSummaryNote: string;
  updatedAt: string;
}

export const DEFAULT_ABOUT_CONTENT: AboutCustomContent = {
  headline: 'PolicyClause Hybrid RAG — How the System Works',
  overviewParagraph:
    'PolicyClause is a citation-grounded Retrieval-Augmented Generation (RAG) workbench built for insurance claims adjudication and policy review. Instead of relying on an AI model’s general memory, every answer is retrieved directly from indexed policy clauses, verified for gaps or exclusions, and anchored with clickable [1], [2] section citations.',
  corpusScopeNote:
    'Includes a 50-clause synthetic/public policy corpus spanning Health & Medical Cover, Motor & PSV, Group Life & Credit Shield, and Claims Pre-Authorization SOPs, paired with a 30-question ground-truth Recall@K evaluation suite.',
  pipelineSummaryNote:
    'Combines Dense semantic matching with Sparse BM25 IDF keyword scoring using Reciprocal Rank Fusion (RRF) and exact-clause reranking, so both natural-language questions and strict identifiers like Section 4.2(b) or ICD-10 code E11.9 retrieve the right clause on the first pass.',
  updatedAt: new Date().toISOString(),
};

interface AboutWorkspaceProps {
  aboutContent: AboutCustomContent;
  onSaveAbout: (next: AboutCustomContent) => void;
  onResetAbout: () => void;
  mode: RetrievalMode;
  qdrantStatus: QdrantStatusResponse | null;
  probingQdrant: boolean;
  onProbeQdrant: () => void;
  evalData: EvalRunResponse | null;
  totalChunks: number;
  onBackToDesk: () => void;
  onOpenColabSetup: () => void;
}

const PIPELINE_STEPS = [
  {
    step: '01',
    title: 'Question & Policy Scope',
    plain:
      'You enter a plain-English question or exact clause reference and choose optional Handbook or Clause Topic filters in the left rail.',
    technical: 'Applies docTypeFilter + categoryFilter before candidate scoring.',
    icon: Search,
  },
  {
    step: '02',
    title: 'Query Decomposition',
    plain:
      'Multi-part questions (for example, comparing Gold outpatient limits and chronic waiting periods) are automatically split into focused sub-questions.',
    technical: 'Server-side Gemini (gemini-4-hydrogen) decomposes compound prompts.',
    icon: GitBranch,
  },
  {
    step: '03',
    title: 'Dual Hybrid Retrieval',
    plain:
      'Searches the policy handbooks in two complementary ways at once: meaning-based search for everyday phrasing and exact keyword search for codes and currency figures.',
    technical:
      'Runs Dense Semantic + Sparse BM25 IDF (k1=1.5, b=0.75) top-15 passes, or proxies to Qdrant Cloud in LIVE_QDRANT mode.',
    icon: Cpu,
  },
  {
    step: '04',
    title: 'RRF Fusion & Rerank',
    plain:
      'Merges both search lists so clauses appearing near the top in meaning or exact wording rise to the top 5 supporting passages.',
    technical:
      'Computes 1 / (60 + rank) Reciprocal Rank Fusion plus exact section/ICD-10 rerank boost.',
    icon: Layers,
  },
  {
    step: '05',
    title: 'Grounded Ruling & Gap Check',
    plain:
      'Synthesizes a clear ruling strictly from the top 5 clauses and displays a warning banner whenever coverage is partial, excluded, or missing.',
    technical:
      'Gemini structured JSON (responseSchema) enforces [1]..[N] citations and coverageSufficiency.',
    icon: ShieldAlert,
  },
  {
    step: '06',
    title: 'Document Viewer & Comparison Matrix',
    plain:
      'Opens the highlighted official policy excerpt on the right and lets you pin multiple clauses into a structured side-by-side comparison matrix.',
    technical:
      'Links inline citations to PolicyDocumentViewer and ComparisonMatrix.',
    icon: Table2,
  },
];

export const AboutWorkspace: React.FC<AboutWorkspaceProps> = ({
  aboutContent,
  onSaveAbout,
  onResetAbout,
  mode,
  qdrantStatus,
  probingQdrant,
  onProbeQdrant,
  evalData,
  totalChunks,
  onBackToDesk,
  onOpenColabSetup,
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<AboutCustomContent>(aboutContent);

  const handleStartEdit = () => {
    setDraft(aboutContent);
    setEditing(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveAbout({
      ...draft,
      headline: draft.headline.trim() || DEFAULT_ABOUT_CONTENT.headline,
      overviewParagraph:
        draft.overviewParagraph.trim() || DEFAULT_ABOUT_CONTENT.overviewParagraph,
      corpusScopeNote:
        draft.corpusScopeNote.trim() || DEFAULT_ABOUT_CONTENT.corpusScopeNote,
      pipelineSummaryNote:
        draft.pipelineSummaryNote.trim() || DEFAULT_ABOUT_CONTENT.pipelineSummaryNote,
      updatedAt: new Date().toISOString(),
    });
    setEditing(false);
  };

  const indexedCount = evalData?.totalIndexedChunks ?? totalChunks ?? 50;
  const formattedUpdated = new Date(aboutContent.updatedAt).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div className="flex-1 grid grid-cols-1 xl:grid-cols-12 min-h-0">
      {/* Center Editorial Overview & Visual Pipeline Flow */}
      <div className="xl:col-span-7 min-w-0 p-5 sm:p-6 space-y-5">
        {/* About Overview Card (Updateable) */}
        <section className="bg-white border border-[#E2E8F0] rounded-lg p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <FileCheck2 className="w-4 h-4 text-[#4F46E5]" />
              <span className="font-semibold text-[#0F172A]">System Overview</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">Updated {formattedUpdated}</span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onBackToDesk}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Claims Desk</span>
              </button>

              {!editing && (
                <button
                  type="button"
                  onClick={handleStartEdit}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#4F46E5] text-white hover:bg-indigo-700 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Edit About</span>
                </button>
              )}
            </div>
          </div>

          {editing ? (
            <form onSubmit={handleSave} className="mt-5 space-y-4 max-w-[72ch]">
              <div>
                <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                  Title
                </label>
                <input
                  type="text"
                  value={draft.headline}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, headline: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-md focus:bg-white focus:outline-none focus:border-[#4F46E5]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                  What This Application Does
                </label>
                <textarea
                  rows={3}
                  value={draft.overviewParagraph}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, overviewParagraph: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-md focus:bg-white focus:outline-none focus:border-[#4F46E5] leading-relaxed"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                  Policy Corpus &amp; Evaluation Scope
                </label>
                <textarea
                  rows={2}
                  value={draft.corpusScopeNote}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, corpusScopeNote: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-md focus:bg-white focus:outline-none focus:border-[#4F46E5] leading-relaxed"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                  Why Hybrid Retrieval Is Used
                </label>
                <textarea
                  rows={2}
                  value={draft.pipelineSummaryNote}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, pipelineSummaryNote: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-md focus:bg-white focus:outline-none focus:border-[#4F46E5] leading-relaxed"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    onResetAbout();
                    setDraft(DEFAULT_ABOUT_CONTENT);
                    setEditing(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Default</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-[#4F46E5] text-white hover:bg-indigo-700 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Changes</span>
                  </button>
                </div>
              </div>
            </form>
          ) : (
            <div className="mt-5 space-y-4 max-w-[72ch]">
              <h2 className="text-xl font-semibold text-[#0F172A] tracking-tight">
                {aboutContent.headline}
              </h2>

              <p className="text-[15px] leading-[1.68] text-slate-800">
                {aboutContent.overviewParagraph}
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                <div className="border border-slate-200 rounded-lg p-4 bg-[#F8FAFC]/60">
                  <h3 className="text-xs font-semibold text-[#0F172A]">
                    What Is Indexed
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                    {aboutContent.corpusScopeNote}
                  </p>
                </div>

                <div className="border border-slate-200 rounded-lg p-4 bg-[#F8FAFC]/60">
                  <h3 className="text-xs font-semibold text-[#0F172A]">
                    Why Hybrid Retrieval Works Better
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                    {aboutContent.pipelineSummaryNote}
                  </p>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Visualized End-to-End Pipeline Flow */}
        <section className="bg-white border border-[#E2E8F0] rounded-lg p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-semibold text-[#0F172A]">
                End-to-End RAG Pipeline Flow
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                How every query moves from plain-English input to a citation-verified policy
                ruling.
              </p>
            </div>
            <span className="text-[11px] font-mono text-slate-500 tabular-nums">
              6 stages · Active mode: {mode}
            </span>
          </div>

          <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {PIPELINE_STEPS.map((st, idx) => {
              const Icon = st.icon;
              return (
                <div
                  key={st.step}
                  className="border border-[#E2E8F0] rounded-lg p-4 bg-white flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-[#4F46E5] tabular-nums">
                        Stage {st.step}
                      </span>
                      <div className="flex items-center gap-1.5 text-slate-400">
                        <Icon className="w-4 h-4 text-[#4F46E5]" />
                        {idx < PIPELINE_STEPS.length - 1 && (
                          <ArrowRight className="w-3.5 h-3.5" />
                        )}
                      </div>
                    </div>

                    <h4 className="mt-2 text-sm font-semibold text-[#0F172A]">
                      {st.title}
                    </h4>

                    <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                      {st.plain}
                    </p>
                  </div>

                  <div className="mt-3 pt-2.5 border-t border-slate-100 text-[11px] font-mono text-slate-500 leading-relaxed">
                    {st.technical}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Right Pane: Live Qdrant DB Status & 60/40 Architecture Clarifier */}
      <aside className="xl:col-span-5 min-w-0 border-t xl:border-t-0 xl:border-l border-[#E2E8F0] bg-white p-5 sm:p-6 space-y-5">
        {/* Direct Answer on Qdrant Vector Database */}
        <section className="border border-[#E2E8F0] rounded-lg p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-[#4F46E5] shrink-0" />
              <h3 className="text-sm font-semibold text-[#0F172A]">
                Does This App Use Qdrant Vector DB?
              </h3>
            </div>

            <button
              type="button"
              onClick={onProbeQdrant}
              disabled={probingQdrant}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw
                className={`w-3 h-3 ${probingQdrant ? 'animate-spin' : ''}`}
              />
              <span>{probingQdrant ? 'Checking...' : 'Refresh Status'}</span>
            </button>
          </div>

          <p className="text-xs leading-relaxed text-slate-700">
            Yes, by architecture — with two clear execution paths so the workbench runs
            immediately out of the box and also connects to a live Qdrant Cloud cluster:
          </p>

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
            <div className="p-3.5 space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#0F172A]">
                <span>1. Built-In In-App Hybrid Engine (Default)</span>
                <span className="inline-flex items-center gap-1 text-[#059669]">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Active</span>
                </span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Runs directly inside the Node.js server using BM25 IDF scoring, semantic
                dense matching, Reciprocal Rank Fusion, and exact-clause reranking across
                the built-in 50-clause corpus—no external database setup required.
              </p>
            </div>

            <div className="p-3.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#0F172A]">
                <span>2. External Qdrant Cloud Bridge (Live Mode)</span>
                <span
                  className={`text-xs font-medium ${
                    qdrantStatus?.reachable
                      ? 'text-[#059669]'
                      : 'text-[#B45309]'
                  }`}
                >
                  {qdrantStatus?.configured
                    ? qdrantStatus.reachable
                      ? 'Connected'
                      : 'Configured / Unreachable'
                    : 'Not Connected Yet'}
                </span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Supports direct Qdrant Cloud REST (<span className="font-mono">QDRANT_URL</span>{' '}
                + <span className="font-mono">QDRANT_API_KEY</span>) or an external FastAPI
                bridge (<span className="font-mono">QDRANT_BACKEND_URL</span>). Uploaded PDFs
                and policy documents automatically sync into Qdrant when configured.
              </p>
              <div className="pt-1">
                <button
                  type="button"
                  onClick={onOpenColabSetup}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4F46E5] hover:text-indigo-700 cursor-pointer"
                >
                  <Server className="w-3.5 h-3.5" />
                  <span>Open Colab + Qdrant Cloud Setup Guide</span>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Live System Telemetry Summary */}
        <section className="border border-[#E2E8F0] rounded-lg p-5 space-y-3">
          <h3 className="text-sm font-semibold text-[#0F172A]">
            Live System Configuration
          </h3>
          <dl className="divide-y divide-slate-100 text-xs">
            <div className="py-2 flex items-center justify-between gap-4">
              <dt className="text-slate-500">System Type</dt>
              <dd className="font-medium text-[#0F172A] text-right">
                Citation-Grounded Hybrid RAG
              </dd>
            </div>
            <div className="py-2 flex items-center justify-between gap-4">
              <dt className="text-slate-500">Active Retrieval Mode</dt>
              <dd className="font-mono text-[#4F46E5] font-medium tabular-nums text-right">
                {mode}
              </dd>
            </div>
            <div className="py-2 flex items-center justify-between gap-4">
              <dt className="text-slate-500">Indexed Policy Clauses</dt>
              <dd className="font-mono text-[#0F172A] tabular-nums text-right">
                {indexedCount.toLocaleString()} clauses · 4 handbooks
              </dd>
            </div>
            <div className="py-2 flex items-center justify-between gap-4">
              <dt className="text-slate-500">Benchmark Suite</dt>
              <dd className="font-mono text-[#0F172A] tabular-nums text-right">
                30 ground-truth pairs
              </dd>
            </div>
            <div className="py-2 flex items-center justify-between gap-4">
              <dt className="text-slate-500">LLM Grounding Engine</dt>
              <dd className="font-mono text-[#0F172A] text-right">
                @google/genai (server-side)
              </dd>
            </div>
            <div className="py-2 flex items-center justify-between gap-4">
              <dt className="text-slate-500">Qdrant Bridge Status</dt>
              <dd className="font-medium text-[#0F172A] text-right">
                {qdrantStatus?.configured
                  ? qdrantStatus.reachable
                    ? 'Online'
                    : 'Unreachable'
                  : 'Standby (In-App RRF Active)'}
              </dd>
            </div>
          </dl>
        </section>
      </aside>
    </div>
  );
};
