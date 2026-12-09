import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  Cpu,
  Database,
  Download,
  Edit3,
  FileCheck2,
  FileText,
  FileUp,
  GitBranch,
  Globe,
  HardDrive,
  Layers,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Table2,
  Users,
  X,
} from 'lucide-react';
import type {
  EvalRunResponse,
  QdrantStatusResponse,
  RetrievalMode,
} from '../types/rag';
import {
  downloadExecutiveSummaryPdf,
  getExecutiveSummaryWordCount,
  LIVE_RENDER_URL,
  SUMMARY_ACCESS_SETUP,
  SUMMARY_AI_SOLUTIONS,
  SUMMARY_HEADER,
  SUMMARY_OVERVIEW,
  SUMMARY_TECH_STACK,
} from '../utils/generateAboutSummaryPdf';
import {
  downloadTestSheetPdf,
  getTestSheetTotalCount,
  TEST_SHEET_HEADER,
  TEST_SHEET_INTRO,
  TEST_SHEET_SECTIONS,
} from '../utils/generateTestSheetPdf';

export interface AboutCustomContent {
  headline: string;
  overviewParagraph: string;
  corpusScopeNote: string;
  pipelineSummaryNote: string;
  updatedAt: string;
}

export const DEFAULT_ABOUT_CONTENT: AboutCustomContent = {
  headline: 'PolicyClause — Trustworthy AI Search & Claims Verification Workbench',
  overviewParagraph:
    'PolicyClause helps insurance claims officers, underwriters, and reviewers find exact rules inside dense policy handbooks in seconds. Instead of guessing from memory like a typical AI chatbot, the system retrieves the official policy wording first, checks for exclusions or waiting-period gaps, and attaches clickable [1], [2] citations to every sentence so every ruling can be verified immediately.',
  corpusScopeNote:
    'Preloaded with 4 public sample insurance handbooks (Health & Medical, Motor & PSV, Group Life & Credit Shield, and Claims Pre-Authorization SOPs) totaling 50 core clauses, paired with a 30-question accuracy benchmark suite.',
  pipelineSummaryNote:
    'Standard search either catches exact words or general meaning—rarely both. PolicyClause runs both searches side by side and blends the results, so both everyday questions and strict identifiers like Section 4.2(b) or ICD-10 code E11.9 surface the exact clause on the first try.',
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

const INGESTION_STEPS = [
  {
    step: '1',
    title: 'Document Intake (Built-In + Contributor Uploads)',
    plain:
      'All visitors start with the 4 built-in handbooks plus any shared documents uploaded by contributors. Signed-in users can upload new PDF, CSV, TXT, Markdown, or JSON policies (up to 15 MB) or paste raw policy wording.',
    technical: 'Multipart upload validated server-side behind Firebase token auth (15/min rate limit).',
    icon: FileUp,
  },
  {
    step: '2',
    title: 'Text Extraction & Clause Chunking',
    plain:
      'Uploaded PDFs are read page by page and split into individual clause passages. Each passage is automatically tagged with its section number, page, policy type, topic category, currency limits, and medical codes.',
    technical: 'Parsed via unpdf and queued through async ingestion workers with stage tracking.',
    icon: FileCheck2,
  },
  {
    step: '3',
    title: 'Dual Vector Indexing (Meaning + Keywords)',
    plain:
      'Every clause is converted into both a meaning fingerprint (so the app understands synonyms and phrasing) and a keyword weight profile (so exact codes and numbers match), then saved into the shared Qdrant Cloud index.',
    technical: 'Generates Gemini neural embeddings (with deterministic hybrid fallback) + sparse lexical vectors.',
    icon: Cpu,
  },
  {
    step: '4',
    title: 'Shared RAG Publishing & Uploader Protection',
    plain:
      'Uploaded policies join the shared RAG knowledge base (PUBLIC_CORPUS) so every visitor and user can search them right away, while Firebase records the uploader’s account ID so only the uploader (or admin) can delete that file.',
    technical: 'Indexes vectors under PUBLIC_CORPUS with ownerId attribution in Firestore and Qdrant.',
    icon: Lock,
  },
];

const RETRIEVAL_STEPS = [
  {
    step: '5',
    title: 'Question & Filter Scope',
    plain:
      'You type a plain-English claim question or specific clause reference and optionally narrow the search to a single handbook or topic (such as Waiting Periods or Exclusions) in the left sidebar.',
    technical: 'Applies docTypeFilter + categoryFilter before scoring candidate clauses.',
    icon: Search,
  },
  {
    step: '6',
    title: 'Multi-Part Question Splitting',
    plain:
      'If you ask a compound question (such as comparing outpatient limits and chronic waiting periods), the app breaks it into focused sub-questions so no part of the question is overlooked.',
    technical: 'Server-side Gemini query decomposition separates multi-clause inquiries.',
    icon: GitBranch,
  },
  {
    step: '7',
    title: 'Cache Check & Parallel Hybrid Search',
    plain:
      'The server checks the speed cache first. On a fresh query, it searches the full shared corpus (built-in handbooks plus contributor uploads) using both meaning matching and exact keyword matching at the same time.',
    technical: 'Runs Semantic Dense + BM25 Sparse passes (or Qdrant Cloud REST / FastAPI bridge) with Redis/memory caching.',
    icon: Layers,
  },
  {
    step: '8',
    title: 'Result Fusion & Exact-Clause Boost',
    plain:
      'Results from both searches are combined into a single ranked list, giving extra priority to exact section numbers, plan tiers, or medical codes so the top 5 supporting passages rise to the top.',
    technical: 'Reciprocal Rank Fusion (RRF) merges rankings and boosts exact identifier hits.',
    icon: Database,
  },
  {
    step: '9',
    title: 'Cited Ruling & Coverage Gap Alert',
    plain:
      'Gemini AI writes a clear ruling using only those top 5 passages—never outside guesswork—attaches clickable [1], [2] footnotes, and displays a warning banner if coverage is partial, excluded, or missing.',
    technical: 'Structured JSON schema enforces inline [1]..[N] citations and FULL / PARTIAL / INSUFFICIENT flags.',
    icon: ShieldAlert,
  },
  {
    step: '10',
    title: 'Source Verification, Audit & Side-by-Side Comparison',
    plain:
      'Clicking any [1] or [2] footnote opens and highlights the exact policy paragraph on the right. Reviewers can also run a Faithfulness Audit or pin clauses into a table to compare policies side by side.',
    technical: 'Links citations to PolicyDocumentViewer, FaithfulnessAudit, and ComparisonMatrix.',
    icon: Table2,
  },
];

const WORKSPACE_TOUR = [
  {
    name: 'Claims Desk',
    audience: 'Claims Officers & Reviewers',
    description:
      'Everyday search desk to ask plain-English policy questions, read cited answers, check exclusion banners, and click straight to highlighted policy excerpts.',
  },
  {
    name: 'Engineering Lab',
    audience: 'Technical Reviewers & AI Engineers',
    description:
      'Inspects retrieval scores (Dense vs. Sparse vs. RRF), runs the 30-question Recall@K Benchmark across search modes, and provides the Qdrant + Colab notebook setup.',
  },
  {
    name: 'Documents & Qdrant DB',
    audience: 'Policy Contributors & Reviewers',
    description:
      'Browse every indexed handbook and shared upload, verify live Qdrant Cloud health, sync the corpus, and (after signing in with Google) upload new documents to the shared RAG pipeline.',
  },
  {
    name: 'Comparison Matrix',
    audience: 'Policy Analysts',
    description:
      'Pin multiple policy clauses from different tiers or handbooks into a structured table to compare benefit limits, waiting periods, and exclusions side by side.',
  },
];

function formatModeLabel(mode: RetrievalMode): string {
  switch (mode) {
    case 'HYBRID':
      return 'Hybrid (Meaning + Exact Match)';
    case 'DENSE':
      return 'Meaning-Based Search';
    case 'SPARSE':
      return 'Exact Keyword Search';
    case 'LIVE_QDRANT':
      return 'Live Qdrant Cloud Search';
    default:
      return mode;
  }
}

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
  const [summaryModalOpen, setSummaryModalOpen] = useState(false);
  const [downloadNote, setDownloadNote] = useState<string | null>(null);
  const [testSheetModalOpen, setTestSheetModalOpen] = useState(false);
  const [testDownloadNote, setTestDownloadNote] = useState<string | null>(null);

  const summaryWordCount = getExecutiveSummaryWordCount();
  const totalTestSheetCount = getTestSheetTotalCount();

  useEffect(() => {
    if (!summaryModalOpen && !testSheetModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSummaryModalOpen(false);
        setTestSheetModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [summaryModalOpen, testSheetModalOpen]);

  const handleDownloadPdf = () => {
    const { fileName, pageCount, wordCount } = downloadExecutiveSummaryPdf();
    setDownloadNote(
      `Downloaded ${fileName} (${pageCount} page, ${wordCount} words).`
    );
  };

  const handleDownloadTestSheetPdf = () => {
    const { fileName, pageCount, totalTests } = downloadTestSheetPdf();
    setTestDownloadNote(
      `Downloaded ${fileName} (${pageCount} page, ${totalTests} verification checks).`
    );
  };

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
      {/* Left / Main Editorial Column: Full App Guide & 10-Step End-to-End Pipeline */}
      <div className="xl:col-span-7 min-w-0 p-5 sm:p-6 space-y-5">
        {/* Project Overview Card */}
        <section className="bg-white border border-[#E2E8F0] rounded-lg p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <FileCheck2 className="w-4 h-4 text-[#4F46E5]" />
              <span className="font-semibold text-[#0F172A]">Project Overview</span>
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
                  What You Can Test Right Now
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
                  Why Combined Search Works Better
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

              <p className="text-[15px] leading-[1.7] text-slate-700">
                {aboutContent.overviewParagraph}
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                <div className="border border-slate-200 rounded-lg p-4 bg-[#F8FAFC]/70">
                  <h3 className="text-xs font-semibold text-[#0F172A]">
                    What You Can Test Right Now
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                    {aboutContent.corpusScopeNote}
                  </p>
                </div>

                <div className="border border-slate-200 rounded-lg p-4 bg-[#F8FAFC]/70">
                  <h3 className="text-xs font-semibold text-[#0F172A]">
                    Why Combined Search Works Better
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                    {aboutContent.pipelineSummaryNote}
                  </p>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Complete 10-Step End-to-End Pipeline */}
        <section className="bg-white border border-[#E2E8F0] rounded-lg p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-semibold text-[#0F172A]">
                Complete End-to-End Pipeline (From Upload to Verified Answer)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                How documents are prepared and stored (Steps 1–4), and how every
                question produces a citation-checked ruling (Steps 5–10).
              </p>
            </div>
            <span className="text-xs text-slate-600 font-medium">
              {formatModeLabel(mode)}
            </span>
          </div>

          {/* Phase 1: Document Ingestion & Storage */}
          <div>
            <div className="text-xs font-semibold text-[#4F46E5] tracking-wide mb-3">
              Part A · How Policy Documents Are Prepared &amp; Stored
            </div>
            <ol className="space-y-0">
              {INGESTION_STEPS.map((st) => {
                const Icon = st.icon;
                return (
                  <li key={st.step} className="relative flex gap-4">
                    <div className="flex flex-col items-center shrink-0">
                      <div className="w-7 h-7 rounded-full bg-indigo-50 border border-indigo-200 text-[#4F46E5] text-xs font-semibold flex items-center justify-center tabular-nums">
                        {st.step}
                      </div>
                      <div
                        className="w-px flex-1 bg-slate-200 my-1.5"
                        aria-hidden="true"
                      />
                    </div>

                    <div className="min-w-0 flex-1 pb-5">
                      <div className="flex items-center gap-2">
                        <Icon className="w-4 h-4 text-[#4F46E5] shrink-0" />
                        <h4 className="text-sm font-semibold text-[#0F172A]">
                          {st.title}
                        </h4>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-700">
                        {st.plain}
                      </p>
                      <p className="mt-1.5 text-[11px] text-slate-500">
                        <span className="font-medium text-slate-600">
                          Under the hood:
                        </span>{' '}
                        {st.technical}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>

          {/* Phase 2: Search, AI Synthesis & Verification */}
          <div className="pt-2 border-t border-slate-100">
            <div className="text-xs font-semibold text-[#4F46E5] tracking-wide mb-3">
              Part B · How Your Question Produces a Verified Ruling
            </div>
            <ol className="space-y-0">
              {RETRIEVAL_STEPS.map((st, idx) => {
                const Icon = st.icon;
                const isLast = idx === RETRIEVAL_STEPS.length - 1;
                return (
                  <li key={st.step} className="relative flex gap-4">
                    <div className="flex flex-col items-center shrink-0">
                      <div className="w-7 h-7 rounded-full bg-indigo-50 border border-indigo-200 text-[#4F46E5] text-xs font-semibold flex items-center justify-center tabular-nums">
                        {st.step}
                      </div>
                      {!isLast && (
                        <div
                          className="w-px flex-1 bg-slate-200 my-1.5"
                          aria-hidden="true"
                        />
                      )}
                    </div>

                    <div className={`min-w-0 flex-1 ${isLast ? 'pb-1' : 'pb-5'}`}>
                      <div className="flex items-center gap-2">
                        <Icon className="w-4 h-4 text-[#4F46E5] shrink-0" />
                        <h4 className="text-sm font-semibold text-[#0F172A]">
                          {st.title}
                        </h4>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-700">
                        {st.plain}
                      </p>
                      <p className="mt-1.5 text-[11px] text-slate-500">
                        <span className="font-medium text-slate-600">
                          Under the hood:
                        </span>{' '}
                        {st.technical}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        </section>

        {/* Quick Tour of Every App Screen */}
        <section className="bg-white border border-[#E2E8F0] rounded-lg p-6 space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
            <Compass className="w-4 h-4 text-[#4F46E5] shrink-0" />
            <div>
              <h3 className="text-sm font-semibold text-[#0F172A]">
                Quick Tour of Each Workspace in the App
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Switch between views anytime from the left sidebar or top bar.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {WORKSPACE_TOUR.map((item) => (
              <div
                key={item.name}
                className="border border-slate-200 rounded-lg p-4 bg-[#F8FAFC]/60 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold text-[#0F172A]">
                    {item.name}
                  </h4>
                  <span className="text-[11px] text-[#4F46E5] font-medium">
                    {item.audience}
                  </span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Live Access & Setup Instructions (Including Non-Sign-In Reviewers) */}
        <section className="bg-white border border-[#E2E8F0] rounded-lg p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-[#4F46E5] shrink-0" />
              <div>
                <h3 className="text-sm font-semibold text-[#0F172A]">
                  Live Access, Reviewer Guide &amp; Setup Instructions
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Live URL:{' '}
                  <a
                    href={LIVE_RENDER_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-[#4F46E5] hover:underline"
                  >
                    {LIVE_RENDER_URL}
                  </a>
                </p>
              </div>
            </div>
            <span className="text-[11px] font-medium text-[#059669]">
              No Sign-In Needed to Explore
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div className="border border-indigo-200 bg-indigo-50/40 rounded-lg p-4 space-y-2">
              <h4 className="text-xs font-semibold text-[#0F172A]">
                1. Non-Sign-In Access (Interviewers &amp; Reviewers)
              </h4>
              <ul className="space-y-1.5 text-xs text-slate-700 leading-relaxed">
                <li>
                  • Open <span className="font-mono">{LIVE_RENDER_URL}</span> directly—no
                  account or password prompt blocks the workbench.
                </li>
                <li>
                  • Test <strong>Claims Desk</strong> with sample questions, inspect{' '}
                  <span className="font-mono">[1]</span>/<span className="font-mono">[2]</span>{' '}
                  highlighted citations, and see exclusion gap banners.
                </li>
                <li>
                  • Switch to <strong>Engineering Lab</strong> to run the 30-query{' '}
                  <strong>Recall@K Benchmark</strong>, open <strong>Comparison Matrix</strong>,
                  and inspect all built-in + shared uploaded policies in{' '}
                  <strong>Documents &amp; Qdrant</strong>.
                </li>
              </ul>
            </div>

            <div className="border border-slate-200 bg-[#F8FAFC]/70 rounded-lg p-4 space-y-2">
              <h4 className="text-xs font-semibold text-[#0F172A]">
                2. Google Sign-In &amp; Deployment Setup
              </h4>
              <ul className="space-y-1.5 text-xs text-slate-700 leading-relaxed">
                <li>
                  • <strong>Contributor Upload:</strong> Click <strong>Sign in with Google</strong>{' '}
                  in the header or Documents tab to upload PDF/CSV/MD/JSON policies into the
                  shared RAG index, trigger Qdrant sync, save account history, or delete your own files.
                </li>
                <li>
                  • <strong>Render / Self-Host Build:</strong> Node 22 with{' '}
                  <span className="font-mono">npm install --legacy-peer-deps &amp;&amp; npm run build</span>.
                </li>
                <li>
                  • <strong>Config &amp; Sync:</strong> Set{' '}
                  <span className="font-mono">GEMINI_API_KEY</span>,{' '}
                  <span className="font-mono">QDRANT_URL</span>,{' '}
                  <span className="font-mono">QDRANT_API_KEY</span>,{' '}
                  <span className="font-mono">QDRANT_COLLECTION</span> (optional{' '}
                  <span className="font-mono">REDIS_URL</span>), allowlist{' '}
                  <span className="font-mono">policy-clause.onrender.com</span> in Firebase
                  Authorized Domains, and click <strong>Sync Corpus to Qdrant</strong> once.
                </li>
              </ul>
            </div>
          </div>
        </section>
      </div>

      {/* Right Column: Databases, Account Isolation & Live System Status */}
      <aside className="xl:col-span-5 min-w-0 border-t xl:border-t-0 xl:border-l border-[#E2E8F0] bg-white p-5 sm:p-6 space-y-5">
        {/* Databases Used & How Google Sign-In Isolation Works */}
        <section className="border border-[#E2E8F0] rounded-lg p-5 space-y-4">
          <div className="flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-[#4F46E5] shrink-0" />
            <h3 className="text-sm font-semibold text-[#0F172A]">
              Databases Used &amp; How Google Sign-In Works
            </h3>
          </div>

          <p className="text-xs leading-relaxed text-slate-700">
            PolicyClause uses two specialized cloud databases plus a fast server search
            and cache layer, each handling a distinct job:
          </p>

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
            <div className="p-3.5 space-y-1">
              <div className="text-xs font-semibold text-[#0F172A]">
                1. Qdrant Cloud Vector Database (<span className="font-mono">policy_clauses</span>)
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                The <strong>AI search database</strong>. Stores indexed policy paragraphs,
                neural meaning vectors, sparse keyword vectors, and filter tags (
                <span className="font-mono">org_id</span>,{' '}
                <span className="font-mono">doc_id</span>,{' '}
                <span className="font-mono">doc_type</span>,{' '}
                <span className="font-mono">clause_category</span>).
              </p>
            </div>

            <div className="p-3.5 space-y-1">
              <div className="text-xs font-semibold text-[#0F172A]">
                2. Google Firebase Firestore (NoSQL App Database)
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                The <strong>user &amp; document metadata database</strong>. Stores signed-in
                user profiles and saved search history (<span className="font-mono">users</span>{' '}
                collection) as well as uploaded policy records, processing status, and
                Qdrant sync logs (<span className="font-mono">documents</span> collection).
              </p>
            </div>

            <div className="p-3.5 space-y-1">
              <div className="text-xs font-semibold text-[#0F172A]">
                3. Built-In Server Index &amp; Speed Cache
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Keeps the 4 built-in public handbooks ready in server memory for instant
                zero-setup searching and caches repeated queries and embeddings (via Redis
                when configured, or an in-memory LRU cache).
              </p>
            </div>
          </div>

          {/* Direct Answer on Shared RAG Corpus vs Per-User Google Sign-In */}
          <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#0F172A]">
              <Users className="w-4 h-4 text-[#4F46E5] shrink-0" />
              <span>
                Does signing in with Google give each user a separate database?
              </span>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed">
              <strong>No—everyone shares one central RAG knowledge base so uploaded policy
              documents enrich search for all users, while Google Sign-In protects uploads,
              deletions, and personal search history.</strong>
            </p>
            <ul className="space-y-1.5 text-xs text-slate-600 leading-relaxed">
              <li className="flex items-start gap-2">
                <ShieldCheck className="w-3.5 h-3.5 text-[#059669] shrink-0 mt-0.5" />
                <span>
                  <strong>Unsigned Visitors (Reviewers):</strong> Can search and inspect
                  every built-in handbook and shared uploaded document right away without
                  logging in. Uploads, deletes, and database syncs require sign-in (
                  <span className="font-mono">HTTP 401</span>).
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Lock className="w-3.5 h-3.5 text-[#4F46E5] shrink-0 mt-0.5" />
                <span>
                  <strong>Signed-In Google Users:</strong> Can upload new documents directly
                  into the shared RAG pipeline for everyone to query. Firestore saves their
                  personal recent search history privately per account, and delete rules
                  ensure only the original uploader (or an admin) can remove a document they
                  contributed.
                </span>
              </li>
            </ul>
          </div>
        </section>

        {/* Where Search Executes (Live Qdrant Status & Fallback) */}
        <section className="border border-[#E2E8F0] rounded-lg p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-[#4F46E5] shrink-0" />
              <h3 className="text-sm font-semibold text-[#0F172A]">
                Live Search Engine &amp; Qdrant Connection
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

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
            <div className="p-3.5 space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#0F172A]">
                <span>1. Built-In Hybrid Engine (Always Active)</span>
                <span className="inline-flex items-center gap-1 text-[#059669]">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Active</span>
                </span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Runs inside the Node.js server so the Claims Desk and 30-query benchmark
                work reliably even if external cloud services are offline.
              </p>
            </div>

            <div className="p-3.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#0F172A]">
                <span>2. Qdrant Cloud Vector Cluster</span>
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
                When connected, signed-in contributors can upload new policy PDFs or text
                files that sync to Qdrant Cloud and become searchable by everyone in Live
                Qdrant and Hybrid modes.
              </p>
              <div className="pt-1">
                <button
                  type="button"
                  onClick={onOpenColabSetup}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4F46E5] hover:text-indigo-700 cursor-pointer"
                >
                  <Server className="w-3.5 h-3.5" />
                  <span>Open Cloud Database &amp; Notebook Guide</span>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* System at a Glance */}
        <section className="border border-[#E2E8F0] rounded-lg p-5 space-y-3">
          <h3 className="text-sm font-semibold text-[#0F172A]">
            System at a Glance
          </h3>
          <dl className="divide-y divide-slate-100 text-xs">
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-slate-500">What It Does</dt>
              <dd className="font-medium text-[#0F172A] text-right">
                Citation-Verified Policy Search
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-slate-500">Vector Search DB</dt>
              <dd className="font-medium text-[#0F172A] text-right">
                Qdrant Cloud (policy_clauses)
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-slate-500">App &amp; Metadata DB</dt>
              <dd className="font-medium text-[#0F172A] text-right">
                Google Firebase Firestore
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-slate-500">Auth &amp; Access Model</dt>
              <dd className="font-medium text-[#0F172A] text-right">
                Shared RAG Corpus + Authenticated Uploads
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-slate-500">Current Search Mode</dt>
              <dd className="text-[#4F46E5] font-medium text-right">
                {formatModeLabel(mode)}
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-slate-500">Searchable Clauses</dt>
              <dd className="font-medium text-[#0F172A] tabular-nums text-right">
                {indexedCount.toLocaleString()} indexed clauses
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-slate-500">Accuracy Benchmark</dt>
              <dd className="font-medium text-[#0F172A] tabular-nums text-right">
                30 test questions included
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-slate-500">AI Answer &amp; Embedding Engine</dt>
              <dd className="font-medium text-[#0F172A] text-right">
                Gemini AI (server-protected)
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-slate-500">Qdrant Status</dt>
              <dd className="font-medium text-[#0F172A] text-right">
                {qdrantStatus?.configured
                  ? qdrantStatus.reachable
                    ? 'Connected & Live'
                    : 'Configured (Unreachable)'
                  : 'Standby (Built-In Search Active)'}
              </dd>
            </div>
          </dl>
        </section>
      </aside>

      {/* End of About Section: Interactive 1-Page Executive Summary & QA Test Sheet CTAs */}
      <div className="xl:col-span-12 border-t border-[#E2E8F0] bg-white px-5 sm:px-6 py-5 space-y-4">
        <section className="rounded-lg border border-indigo-200 bg-gradient-to-r from-[#0F172A] via-slate-900 to-indigo-950 text-white p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xs">
          <div className="flex items-start gap-3.5 max-w-[68ch]">
            <div className="w-10 h-10 rounded-lg bg-[#4F46E5] text-white flex items-center justify-center shrink-0 mt-0.5">
              <FileText className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-indigo-200">
                <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                <span>
                  1 Page · {summaryWordCount} Words · Tech Stack, Access Guide &amp; AI Brief
                </span>
              </div>
              <h3 className="text-base font-semibold text-white">
                Executive 1-Page Summary, Tech Stack &amp; Access Guide
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Open a colorful 1-page executive sheet covering the complete technology
                stack, non-sign-in &amp; contributor access instructions (
                <span className="font-mono text-indigo-200">{LIVE_RENDER_URL}</span>), setup
                steps, and all 5 implemented AI solutions with one-click PDF download.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setDownloadNote(null);
                setSummaryModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-md bg-[#4F46E5] text-white hover:bg-indigo-500 transition-colors whitespace-nowrap cursor-pointer shadow-xs"
            >
              <FileText className="w-4 h-4" />
              <span>View 1-Page Summary &amp; Download PDF</span>
            </button>
          </div>
        </section>

        <section className="rounded-lg border border-emerald-200 bg-gradient-to-r from-[#0F172A] via-slate-900 to-emerald-950 text-white p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xs">
          <div className="flex items-start gap-3.5 max-w-[68ch]">
            <div className="w-10 h-10 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0 mt-0.5">
              <ClipboardCheck className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-emerald-200">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                <span className="tabular-nums">
                  1 Page · {totalTestSheetCount} Suggested Tests · Claims, Security, Benchmark &amp; UI QA
                </span>
              </div>
              <h3 className="text-base font-semibold text-white">
                Complete QA &amp; Reviewer Test Sheet (All Suggested Tests)
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Open a formatted checklist of every recommended test across Claims Desk
                grounding prompts, shared RAG &amp; Google auth boundaries, the 30-query
                Recall@K suite, PDF TOC filtering, and build checks with one-click PDF export.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setTestDownloadNote(null);
                setTestSheetModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-md bg-emerald-600 text-white hover:bg-emerald-500 transition-colors whitespace-nowrap cursor-pointer shadow-xs"
            >
              <ClipboardCheck className="w-4 h-4" />
              <span>View Test Sheet &amp; Download PDF</span>
            </button>
          </div>
        </section>
      </div>

      {/* Colorful 1-Page Executive Summary Popup Modal */}
      {summaryModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-[2px] flex items-center justify-center p-4 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="executive-summary-modal-title"
          onClick={() => setSummaryModalOpen(false)}
        >
          <div
            className="bg-[#F8FAFC] border border-slate-200 rounded-xl shadow-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Top Action Bar */}
            <div className="bg-white border-b border-slate-200 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-md bg-indigo-50 border border-indigo-200 text-[#4F46E5] flex items-center justify-center">
                  <FileText className="w-4 h-4" />
                </div>
                <div>
                  <h2
                    id="executive-summary-modal-title"
                    className="text-sm font-semibold text-[#0F172A]"
                  >
                    1-Page Executive Summary Preview
                  </h2>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    {summaryWordCount} words · Formatted for 1 A4 PDF page
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-[#4F46E5] text-white hover:bg-indigo-700 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download 1-Page PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSummaryModalOpen(false)}
                  aria-label="Close summary popup"
                  className="p-2 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {downloadNote && (
              <div className="bg-emerald-50 border-b border-emerald-200 px-5 py-2 text-xs text-emerald-800 flex items-center gap-2 shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>{downloadNote}</span>
              </div>
            )}

            {/* Scrollable 1-Page Sheet Preview */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              <article className="bg-white border border-slate-200 rounded-lg overflow-hidden shadow-sm">
                {/* Dark Navy + Indigo + Emerald Hero Banner */}
                <div className="relative bg-[#0F172A] text-white px-6 py-5 border-b-[3px] border-emerald-500">
                  <div
                    className="absolute inset-y-0 left-0 w-1.5 bg-[#4F46E5]"
                    aria-hidden="true"
                  />
                  <h3 className="text-lg font-bold tracking-tight">
                    {SUMMARY_HEADER.title}
                  </h3>
                  <p className="mt-1 text-xs text-indigo-200">
                    {SUMMARY_HEADER.subtitle}
                  </p>
                  <p className="mt-2 text-[11px] text-slate-400">
                    {SUMMARY_HEADER.meta}
                  </p>
                </div>

                <div className="p-5 sm:p-6 space-y-4 bg-[#F8FAFC]/60">
                  {/* Application Summary Callout */}
                  <div className="relative rounded-lg border border-indigo-200 bg-indigo-50/90 p-4 pl-5 overflow-hidden">
                    <div
                      className="absolute inset-y-0 left-0 w-1 bg-[#4F46E5]"
                      aria-hidden="true"
                    />
                    <div className="text-[11px] font-bold tracking-wide text-indigo-800">
                      APPLICATION SUMMARY
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-800">
                      {SUMMARY_OVERVIEW}
                    </p>
                  </div>

                  {/* Two-Column Technology Stack & Access / Setup Cards */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    <div className="relative rounded-lg border border-emerald-200 bg-emerald-50/80 p-4 pt-5 overflow-hidden">
                      <div
                        className="absolute inset-x-0 top-0 h-1 bg-emerald-600"
                        aria-hidden="true"
                      />
                      <h4 className="text-xs font-bold tracking-wide text-emerald-900">
                        TECHNOLOGY STACK IMPLEMENTED
                      </h4>
                      <ul className="mt-2 space-y-1.5 text-[11px] text-slate-700 leading-relaxed">
                        {SUMMARY_TECH_STACK.map((row) => (
                          <li key={row.label}>
                            <strong className="text-[#0F172A]">{row.label}: </strong>
                            {row.detail}
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="relative rounded-lg border border-indigo-200 bg-indigo-50/70 p-4 pt-5 overflow-hidden">
                      <div
                        className="absolute inset-x-0 top-0 h-1 bg-[#4F46E5]"
                        aria-hidden="true"
                      />
                      <h4 className="text-xs font-bold tracking-wide text-indigo-900">
                        ACCESS &amp; SETUP INSTRUCTIONS
                      </h4>
                      <ul className="mt-2 space-y-1.5 text-[11px] text-slate-700 leading-relaxed">
                        {SUMMARY_ACCESS_SETUP.map((row) => (
                          <li key={row.label}>
                            <strong className="text-[#0F172A]">{row.label}: </strong>
                            {row.detail}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {/* 5 Color-Coded AI Solutions */}
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-1.5 h-4 rounded-xs bg-[#4F46E5]"
                        aria-hidden="true"
                      />
                      <h4 className="text-xs font-bold tracking-wide text-[#0F172A]">
                        IMPLEMENTED AI SOLUTIONS — WHAT THEY DO &amp; WHY CHOSEN
                      </h4>
                    </div>

                    <div className="space-y-2.5">
                      {SUMMARY_AI_SOLUTIONS.map((sol) => (
                        <div
                          key={sol.title}
                          className={`relative rounded-lg border bg-white overflow-hidden ${sol.borderClass}`}
                        >
                          <div
                            className={`absolute inset-y-0 left-0 w-1 ${sol.accentClass}`}
                            aria-hidden="true"
                          />
                          <div
                            className={`px-4 py-2 border-b ${sol.borderClass} ${sol.badgeClass}`}
                          >
                            <h5 className={`text-xs font-bold ${sol.titleClass}`}>
                              {sol.title}
                            </h5>
                          </div>
                          <div className="px-4 py-2.5 pl-4 space-y-1 text-xs text-slate-700 leading-relaxed">
                            <p>
                              <strong className="text-[#0F172A]">What it did: </strong>
                              {sol.whatItDid}
                            </p>
                            <p>
                              <strong className="text-[#0F172A]">Why chosen: </strong>
                              {sol.whyChosen}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Footer line */}
                  <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="font-semibold text-[#4F46E5]">
                      Live URL: {LIVE_RENDER_URL}
                    </span>
                    <span>
                      One-Page Architecture &amp; AI Summary · Ready for Reviewer &amp;
                      Engineering Evaluation
                    </span>
                  </div>
                </div>
              </article>
            </div>
          </div>
        </div>
      )}
      {/* Colorful 1-Page QA & Reviewer Test Sheet Popup Modal */}
      {testSheetModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-[2px] flex items-center justify-center p-4 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="test-sheet-modal-title"
          onClick={() => setTestSheetModalOpen(false)}
        >
          <div
            className="bg-[#F8FAFC] border border-slate-200 rounded-xl shadow-2xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Top Action Bar */}
            <div className="bg-white border-b border-slate-200 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center">
                  <ClipboardCheck className="w-4 h-4" />
                </div>
                <div>
                  <h2
                    id="test-sheet-modal-title"
                    className="text-sm font-semibold text-[#0F172A]"
                  >
                    QA &amp; Reviewer Test Sheet Preview
                  </h2>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    {totalTestSheetCount} verification checks · Formatted for 1 A4 PDF page
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadTestSheetPdf}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-emerald-600 text-white hover:bg-emerald-700 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Test Sheet PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTestSheetModalOpen(false)}
                  aria-label="Close test sheet popup"
                  className="p-2 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {testDownloadNote && (
              <div className="bg-emerald-50 border-b border-emerald-200 px-5 py-2 text-xs text-emerald-800 flex items-center gap-2 shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>{testDownloadNote}</span>
              </div>
            )}

            {/* Scrollable Formatted Test Sheet Preview */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              <article className="bg-white border border-slate-200 rounded-lg overflow-hidden shadow-sm">
                {/* Dark Navy + Indigo + Emerald Hero Banner */}
                <div className="relative bg-[#0F172A] text-white px-6 py-5 border-b-[3px] border-emerald-500">
                  <div
                    className="absolute inset-y-0 left-0 w-1.5 bg-[#4F46E5]"
                    aria-hidden="true"
                  />
                  <h3 className="text-lg font-bold tracking-tight">
                    {TEST_SHEET_HEADER.title}
                  </h3>
                  <p className="mt-1 text-xs text-indigo-200">
                    {TEST_SHEET_HEADER.subtitle}
                  </p>
                  <p className="mt-2 text-[11px] text-slate-400">
                    {TEST_SHEET_HEADER.meta}
                  </p>
                </div>

                <div className="p-5 sm:p-6 space-y-4 bg-[#F8FAFC]/60">
                  {/* Intro Callout */}
                  <div className="relative rounded-lg border border-indigo-200 bg-indigo-50/90 p-3.5 pl-5 overflow-hidden">
                    <div
                      className="absolute inset-y-0 left-0 w-1 bg-[#4F46E5]"
                      aria-hidden="true"
                    />
                    <p className="text-xs leading-relaxed text-slate-800">
                      {TEST_SHEET_INTRO}
                    </p>
                  </div>

                  {/* Color-Coded Test Sections */}
                  <div className="space-y-4">
                    {TEST_SHEET_SECTIONS.map((sec) => (
                      <section
                        key={sec.title}
                        className={`relative rounded-lg border bg-white overflow-hidden ${sec.borderClass}`}
                      >
                        <div
                          className={`absolute inset-y-0 left-0 w-1 ${sec.accentClass}`}
                          aria-hidden="true"
                        />
                        <div
                          className={`px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 ${sec.borderClass} ${sec.badgeClass}`}
                        >
                          <h4 className={`text-xs font-bold ${sec.titleClass}`}>
                            {sec.title}
                          </h4>
                          <span className="text-[11px] text-slate-600">
                            {sec.subtitle}
                          </span>
                        </div>

                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="border-b border-slate-100 bg-slate-50/70 text-[10px] font-semibold text-slate-500 uppercase tracking-wide">
                                <th className="py-2 pl-4 pr-2 w-14">ID</th>
                                <th className="py-2 px-2.5 w-44">Test Case</th>
                                <th className="py-2 px-2.5">How to Test / Prompt</th>
                                <th className="py-2 pl-2.5 pr-4">Expected Pass Criteria</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {sec.items.map((item) => (
                                <tr
                                  key={item.id}
                                  className="align-top hover:bg-slate-50/60"
                                >
                                  <td className="py-2.5 pl-4 pr-2 font-mono font-bold tabular-nums text-[11px] whitespace-nowrap">
                                    <span className={sec.titleClass}>{item.id}</span>
                                  </td>
                                  <td className="py-2.5 px-2.5 font-semibold text-[#0F172A]">
                                    {item.testCase}
                                  </td>
                                  <td className="py-2.5 px-2.5 text-slate-700 leading-relaxed">
                                    {item.howToRun}
                                  </td>
                                  <td className="py-2.5 pl-2.5 pr-4 text-slate-700 leading-relaxed">
                                    {item.expectedResult}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </section>
                    ))}
                  </div>

                  {/* Footer line */}
                  <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="font-semibold text-[#4F46E5]">
                      Live URL: {LIVE_RENDER_URL}
                    </span>
                    <span className="tabular-nums">
                      {totalTestSheetCount} End-to-End Verification Checks · Claims Desk,
                      Security, Benchmark &amp; Build QA
                    </span>
                  </div>
                </div>
              </article>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
