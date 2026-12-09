import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  ChevronDown,
  Database,
  FolderKanban,
  Info,
  Loader2,
  LogIn,
  LogOut,
  Menu,
  Search,
  Server,
  Sparkles,
  X,
} from 'lucide-react';
import {
  AboutWorkspace,
  DEFAULT_ABOUT_CONTENT,
  type AboutCustomContent,
} from './components/AboutWorkspace';
import { ColabSetupTab } from './components/ColabSetupTab';
import { DocumentsQdrantWorkspace } from './components/DocumentsQdrantWorkspace';
import { EndUserWorkspace } from './components/EndUserWorkspace';
import { EvalBenchmarkTab } from './components/EvalBenchmarkTab';
import { ExplainablePipeline } from './components/ExplainablePipeline';
import { GroundedAnswerPane } from './components/GroundedAnswerPane';
import { RetrievedChunksTab } from './components/RetrievedChunksTab';
import {
  WorkspaceSidebar,
  type WorkspaceView,
} from './components/WorkspaceSidebar';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthProvider, useAuth } from './context/AuthContext';
import {
  getUserRecentQueriesFromFirestore,
  sanitizeRecentQueries,
  saveUserRecentQueriesToFirestore,
} from './lib/firestoreDocuments';
import type {
  ClauseCategory,
  DocTypeFilter,
  DocumentsListResponse,
  EvalQueryPair,
  EvalRunResponse,
  QdrantStatusResponse,
  RetrievalMode,
  RetrievedChunk,
  SearchResponse,
} from './types/rag';
import { readJsonSafe } from './utils/http';

const END_USER_SAMPLES = [
  'Is pre-existing hypertension covered immediately, or is there a waiting period?',
  'Can we recover repair costs from a negligent third-party truck fleet?',
  'What is the Group Life limit before medical tests are required?',
  'Are cosmetic dental implants covered under medical plans?',
  'Compare Gold outpatient limits and 90-day chronic waiting period for E11.9',
];

const DEV_SAMPLES = [
  'Section 4.2(b) waiting period for pre-existing hypertension',
  'Subrogation recovery against third-party fleet',
  'What is the free cover limit on Group Life?',
  'Are cosmetic dental implants covered?',
  'Compare Gold outpatient limits and 90-day chronic waiting period for E11.9',
];

const DOC_LABELS: Record<DocTypeFilter, string> = {
  ALL: 'All Handbooks',
  HEALTH_POLICY: 'Health & Medical',
  MOTOR_POLICY: 'Motor & PSV',
  GROUP_LIFE: 'Group Life',
  CLAIMS_SOP: 'Claims SOP',
};

const TOPIC_LABELS: Record<ClauseCategory, string> = {
  ALL: 'All Topics',
  'Waiting Periods': 'Waiting Periods',
  Exclusions: 'Exclusions',
  'Outpatient/Inpatient Limits': 'Benefit Limits',
  Subrogation: 'Subrogation',
};

const getRecentStorageKey = (uid: string) =>
  `policyclause_recent_checks_v2_${uid}`;
const GUEST_RECENT_STORAGE_KEY = 'policyclause_recent_checks_guest_v1';
const ABOUT_STORAGE_KEY = 'policyclause_about_content_v3';

type InspectorTab = 'CHUNKS' | 'EVAL' | 'COLAB';

function AppShell() {
  const {
    user,
    authReady,
    signingIn,
    authError,
    clearAuthError,
    signInWithGoogle,
    signOutUser,
    getOptionalAuthHeaders,
  } = useAuth();

  const [workspaceView, setWorkspaceView] = useState<WorkspaceView>('END_USER');
  const [lastDeskView, setLastDeskView] = useState<'END_USER' | 'DEVELOPER'>('END_USER');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [promptsOpen, setPromptsOpen] = useState(false);
  const promptsRef = useRef<HTMLDivElement | null>(null);

  const [aboutContent, setAboutContent] = useState<AboutCustomContent>(() => {
    try {
      const saved = localStorage.getItem(ABOUT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<AboutCustomContent>;
        if (parsed && typeof parsed.overviewParagraph === 'string') {
          return {
            ...DEFAULT_ABOUT_CONTENT,
            ...parsed,
          };
        }
      }
    } catch {
      // Ignore storage read errors
    }
    return DEFAULT_ABOUT_CONTENT;
  });

  const [queryInput, setQueryInput] = useState(END_USER_SAMPLES[0]);
  const [submittedQuery, setSubmittedQuery] = useState(END_USER_SAMPLES[0]);
  const [docTypeFilter, setDocTypeFilter] = useState<DocTypeFilter>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<ClauseCategory>('ALL');
  const [mode, setMode] = useState<RetrievalMode>('HYBRID');

  const [recentQueries, setRecentQueries] = useState<string[]>([]);

  const [searchResult, setSearchResult] = useState<SearchResponse | null>(null);
  const [searchLoading, setSearchLoading] = useState<boolean>(true);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<InspectorTab>('CHUNKS');
  const [activeCitation, setActiveCitation] = useState<number | null>(null);
  const [pinnedChunks, setPinnedChunks] = useState<RetrievedChunk[]>([]);

  const [qdrantStatus, setQdrantStatus] = useState<QdrantStatusResponse | null>(null);
  const [probingQdrant, setProbingQdrant] = useState<boolean>(false);

  const [totalChunks, setTotalChunks] = useState<number>(50);
  const [countsByDocType, setCountsByDocType] = useState<
    Record<Exclude<DocTypeFilter, 'ALL'>, number>
  >({
    HEALTH_POLICY: 20,
    CLAIMS_SOP: 11,
    MOTOR_POLICY: 10,
    GROUP_LIFE: 9,
  });

  const [evalData, setEvalData] = useState<EvalRunResponse | null>(null);
  const [evalLoading, setEvalLoading] = useState<boolean>(false);
  const [evalError, setEvalError] = useState<string | null>(null);

  const prevUidRef = useRef<string | null>(null);

  // Load recent checks personalized to the active Google account, or browser-local session history in public demo mode
  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      if (prevUidRef.current) {
        setSearchResult(null);
        setSearchError(null);
        setPinnedChunks([]);
        setActiveCitation(null);
        setEvalData(null);
        setEvalError(null);
      }
      prevUidRef.current = null;
      try {
        const guestCached = localStorage.getItem(GUEST_RECENT_STORAGE_KEY);
        setRecentQueries(
          guestCached ? sanitizeRecentQueries(JSON.parse(guestCached)) : []
        );
      } catch {
        setRecentQueries([]);
      }
      return;
    }

    if (prevUidRef.current !== user.uid) {
      setSearchResult(null);
      setSearchError(null);
      setPinnedChunks([]);
      setActiveCitation(null);
      setEvalData(null);
      setEvalError(null);
      setQdrantStatus(null);
    }
    prevUidRef.current = user.uid;

    let cancelled = false;
    const storageKey = getRecentStorageKey(user.uid);
    try {
      const cached = localStorage.getItem(storageKey);
      if (cached) {
        setRecentQueries(sanitizeRecentQueries(JSON.parse(cached)));
      } else {
        setRecentQueries([]);
      }
    } catch {
      setRecentQueries([]);
    }

    void getUserRecentQueriesFromFirestore(user.uid)
      .then((remote) => {
        if (cancelled) return;
        setRecentQueries(remote);
        try {
          localStorage.setItem(storageKey, JSON.stringify(remote));
        } catch {
          // Ignore storage write errors
        }
      })
      .catch(() => {
        // Keep per-account local fallback if Firestore is temporarily unreachable
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  const recordRecentQuery = useCallback(
    (q: string) => {
      const clean = q.trim().slice(0, 500);
      if (!clean) return;
      setRecentQueries((prev) => {
        const next = sanitizeRecentQueries([clean, ...prev]);
        if (user) {
          try {
            localStorage.setItem(getRecentStorageKey(user.uid), JSON.stringify(next));
          } catch {
            // Ignore storage write errors
          }
          void saveUserRecentQueriesToFirestore(user, next).catch(() => {});
        } else {
          try {
            localStorage.setItem(GUEST_RECENT_STORAGE_KEY, JSON.stringify(next));
          } catch {
            // Ignore storage write errors
          }
        }
        return next;
      });
    },
    [user]
  );

  const fetchQdrantStatus = useCallback(
    async (probe = false) => {
      setProbingQdrant(true);
      try {
        const headers = await getOptionalAuthHeaders();
        const res = await fetch(`/api/qdrant-status${probe ? '?probe=true' : ''}`, {
          headers,
        });
        if (res.ok) {
          const data = (await res.json()) as QdrantStatusResponse;
          setQdrantStatus(data);
        }
      } catch {
        // Ignore transient probe errors
      } finally {
        setProbingQdrant(false);
      }
    },
    [getOptionalAuthHeaders]
  );

  const executeSearch = useCallback(
    async (
      q: string,
      docType: DocTypeFilter,
      cat: ClauseCategory,
      m: RetrievalMode
    ) => {
      const trimmed = q.trim();
      if (!trimmed) return;

      setSearchLoading(true);
      setSearchError(null);
      setActiveCitation(null);

      try {
        const authHeaders = await getOptionalAuthHeaders();
        const res = await fetch('/api/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({
            query: trimmed,
            docTypeFilter: docType,
            categoryFilter: cat,
            mode: m,
          }),
        });

        const parsed = await readJsonSafe<SearchResponse & { error?: string }>(res);
        if (!parsed.ok || !parsed.data) {
          setSearchError(
            parsed.errorText || `Search request failed with HTTP ${res.status}.`
          );
          setSearchResult(null);
        } else {
          setSearchResult(parsed.data);
        }
      } catch (err) {
        setSearchError(
          err instanceof Error
            ? err.message
            : 'Network error communicating with search server.'
        );
        setSearchResult(null);
      } finally {
        setSearchLoading(false);
      }
    },
    [getOptionalAuthHeaders]
  );

  const fetchDocumentsSummary = useCallback(async () => {
    try {
      const headers = await getOptionalAuthHeaders();
      const res = await fetch('/api/documents', { headers });
      if (res.ok) {
        const data = (await res.json()) as DocumentsListResponse;
        setTotalChunks(data.totalChunks);
        setCountsByDocType(data.countsByDocType);
      }
    } catch {
      // Ignore transient document summary errors
    }
  }, [getOptionalAuthHeaders]);

  useEffect(() => {
    if (!authReady) return;
    void fetchQdrantStatus(false);
    void fetchDocumentsSummary();
  }, [authReady, user, fetchQdrantStatus, fetchDocumentsSummary]);

  useEffect(() => {
    if (!authReady) return;
    void executeSearch(submittedQuery, docTypeFilter, categoryFilter, mode);
  }, [authReady, user, submittedQuery, docTypeFilter, categoryFilter, mode, executeSearch]);

  useEffect(() => {
    const handleOutsideClick = (ev: MouseEvent) => {
      if (promptsRef.current && !promptsRef.current.contains(ev.target as Node)) {
        setPromptsOpen(false);
      }
    };
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setPromptsOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleViewSwitch = (nextView: WorkspaceView) => {
    if (nextView === 'END_USER' || nextView === 'DEVELOPER') {
      setLastDeskView(nextView);
    }
    setWorkspaceView(nextView);
    if (nextView === 'END_USER' && mode === 'LIVE_QDRANT' && !qdrantStatus?.reachable) {
      setMode('HYBRID');
    }
  };

  const handleSaveAbout = (next: AboutCustomContent) => {
    setAboutContent(next);
    try {
      localStorage.setItem(ABOUT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage write errors
    }
  };

  const handleResetAbout = () => {
    const resetVal = { ...DEFAULT_ABOUT_CONTENT, updatedAt: new Date().toISOString() };
    setAboutContent(resetVal);
    try {
      localStorage.removeItem(ABOUT_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = queryInput.trim();
    if (!trimmed) return;
    recordRecentQuery(trimmed);
    setSubmittedQuery(trimmed);
    setPromptsOpen(false);
    if (workspaceView === 'DEVELOPER') setActiveTab('CHUNKS');
  };

  const handleSelectPrompt = (sample: string) => {
    recordRecentQuery(sample);
    setQueryInput(sample);
    setSubmittedQuery(sample);
    setPromptsOpen(false);
    if (workspaceView === 'DEVELOPER') setActiveTab('CHUNKS');
  };

  const handleCitationClick = (citeNum: number) => {
    if (workspaceView === 'DEVELOPER') setActiveTab('CHUNKS');
    setActiveCitation(citeNum);
  };

  const handleTogglePin = (rc: RetrievedChunk) => {
    setPinnedChunks((prev) => {
      const exists = prev.some((p) => p.chunk.chunkId === rc.chunk.chunkId);
      if (exists) {
        return prev.filter((p) => p.chunk.chunkId !== rc.chunk.chunkId);
      }
      if (prev.length >= 4) {
        return [...prev.slice(1), rc];
      }
      return [...prev, rc];
    });
  };

  const handleRunEval = async (
    includeFaithfulness: boolean,
    customDataset?: EvalQueryPair[]
  ) => {
    setEvalLoading(true);
    setEvalError(null);
    try {
      const authHeaders = await getOptionalAuthHeaders();
      const res = await fetch('/api/run-eval', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify(
          customDataset
            ? { customDataset, includeFaithfulness }
            : { includeDiagnostics: true, includeFaithfulness }
        ),
      });
      const parsed = await readJsonSafe<EvalRunResponse & { error?: string }>(res);
      if (!parsed.ok || !parsed.data) {
        setEvalError(parsed.errorText || 'Benchmark evaluation failed.');
      } else {
        setEvalData(parsed.data);
      }
    } catch (err) {
      setEvalError(
        err instanceof Error ? err.message : 'Failed to run benchmark evaluation.'
      );
    } finally {
      setEvalLoading(false);
    }
  };

  const activeSamples =
    workspaceView === 'END_USER' ? END_USER_SAMPLES : DEV_SAMPLES;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col">
      {/* Three-Pane Enterprise Shell */}
      <div className="flex-1 flex min-w-0">
        {/* Left Navigation & Scope Rail */}
        <WorkspaceSidebar
          workspaceView={workspaceView}
          onViewSwitch={handleViewSwitch}
          docTypeFilter={docTypeFilter}
          onDocTypeChange={setDocTypeFilter}
          categoryFilter={categoryFilter}
          onCategoryChange={setCategoryFilter}
          mode={mode}
          onModeChange={setMode}
          totalChunks={totalChunks}
          countsByDocType={countsByDocType}
          recentQueries={recentQueries}
          activeQuery={submittedQuery}
          accountLabel={
            user
              ? user.displayName || user.email || undefined
              : 'Public Reviewer Session'
          }
          onSelectRecent={handleSelectPrompt}
          onClearRecent={() => {
            setRecentQueries([]);
            if (user) {
              try {
                localStorage.removeItem(getRecentStorageKey(user.uid));
              } catch {
                // Ignore
              }
              void saveUserRecentQueriesToFirestore(user, []).catch(() => {});
            } else {
              try {
                localStorage.removeItem(GUEST_RECENT_STORAGE_KEY);
              } catch {
                // Ignore
              }
            }
          }}
          mobileOpen={mobileNavOpen}
          onCloseMobile={() => setMobileNavOpen(false)}
        />

        {/* Center + Right Main Workspace Column */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Single-Row Top Breadcrumb Bar (52px) */}
          <header className="h-[52px] bg-white border-b border-[#E2E8F0] px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Open navigation sidebar"
                className="lg:hidden p-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
              >
                <Menu className="w-4 h-4" />
              </button>

              <nav
                aria-label="Workspace Breadcrumb"
                className="flex items-center gap-2 text-xs text-slate-500 min-w-0 truncate"
              >
                <span className="font-semibold text-[#0F172A] whitespace-nowrap">
                  {workspaceView === 'END_USER'
                    ? 'Claims Desk'
                    : workspaceView === 'DOCUMENTS'
                      ? 'Documents & Qdrant DB'
                      : workspaceView === 'ABOUT'
                        ? 'About & Pipeline'
                        : 'Engineering Lab'}
                </span>
                {workspaceView !== 'ABOUT' && workspaceView !== 'DOCUMENTS' && (
                  <>
                    <span aria-hidden="true">/</span>
                    <span className="truncate">{DOC_LABELS[docTypeFilter]}</span>
                    <span aria-hidden="true">/</span>
                    <span className="text-slate-700 font-medium truncate">
                      {TOPIC_LABELS[categoryFilter]}
                    </span>
                  </>
                )}
              </nav>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  handleViewSwitch(
                    workspaceView === 'DOCUMENTS' ? lastDeskView : 'DOCUMENTS'
                  )
                }
                className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  workspaceView === 'DOCUMENTS'
                    ? 'bg-indigo-50 text-[#4F46E5]'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-[#0F172A]'
                }`}
              >
                <FolderKanban className="w-3.5 h-3.5 text-[#4F46E5]" />
                <span>Documents &amp; Qdrant</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  handleViewSwitch(
                    workspaceView === 'ABOUT' ? lastDeskView : 'ABOUT'
                  )
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  workspaceView === 'ABOUT'
                    ? 'bg-indigo-50 text-[#4F46E5]'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-[#0F172A]'
                }`}
              >
                <Info className="w-3.5 h-3.5 text-[#4F46E5]" />
                <span>
                  {workspaceView === 'ABOUT' ? 'Back to Desk' : 'About & Pipeline'}
                </span>
              </button>

              {workspaceView === 'DEVELOPER' && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('COLAB');
                    fetchQdrantStatus(true);
                  }}
                  title={qdrantStatus?.statusMessage}
                  className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Database className="w-3.5 h-3.5 text-slate-500" />
                  <span>
                    {qdrantStatus?.configured
                      ? qdrantStatus.reachable
                        ? 'Qdrant Connected'
                        : 'Probe Qdrant'
                      : 'In-App RRF'}
                  </span>
                </button>
              )}

              <div className="flex items-center gap-2 pl-2 border-l border-slate-200 text-xs text-slate-600">
                {user ? (
                  <>
                    <span
                      className="hidden md:inline max-w-[140px] truncate font-medium text-[#0F172A]"
                      title={user.email || undefined}
                    >
                      {user.displayName || user.email || 'Signed In'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void signOutUser()}
                      title="Sign out"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-[#0F172A] whitespace-nowrap cursor-pointer"
                    >
                      <LogOut className="w-3 h-3" />
                      <span>Sign Out</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => void signInWithGoogle()}
                    disabled={signingIn || !authReady}
                    title="Sign in with Google to upload private documents & sync history"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#4F46E5] text-white hover:bg-indigo-700 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>{signingIn ? 'Signing in...' : 'Sign in with Google'}</span>
                  </button>
                )}
              </div>
            </div>
          </header>

          {authError && !user && (
            <div className="bg-[#FEF3C7] border-b border-amber-300 px-4 sm:px-6 py-2 flex items-center justify-between gap-3 text-xs text-amber-950">
              <span>{authError}</span>
              <button
                type="button"
                onClick={clearAuthError}
                aria-label="Dismiss sign-in notice"
                className="p-1 text-amber-800 hover:text-amber-950 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Command Search Bar Strip (Shown on Claims Desk & Engineering Lab) */}
          {workspaceView !== 'ABOUT' && workspaceView !== 'DOCUMENTS' && (
            <div className="bg-white border-b border-[#E2E8F0] px-4 sm:px-6 py-3">
              <form
                onSubmit={handleSearchSubmit}
                className="flex flex-wrap sm:flex-nowrap items-center gap-2.5"
              >
                <div className="flex-1 min-w-[240px] h-11 flex items-center gap-2 pl-3.5 pr-1.5 bg-[#F8FAFC] border border-slate-200 rounded-lg focus-within:bg-white focus-within:border-[#4F46E5] focus-within:ring-2 focus-within:ring-indigo-500/15 transition-colors">
                  <Search className="w-4 h-4 text-slate-400 shrink-0 pointer-events-none" />
                  <input
                    type="text"
                    value={queryInput}
                    onChange={(e) => setQueryInput(e.target.value)}
                    placeholder={
                      workspaceView === 'END_USER'
                        ? 'Ask a claims, waiting period, or policy coverage question...'
                        : 'Search policy sections, ICD-10 codes (e.g. E11.9), waiting periods, or KES tier limits...'
                    }
                    className="flex-1 min-w-0 h-full bg-transparent text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none"
                  />
                  {queryInput && (
                    <button
                      type="button"
                      onClick={() => setQueryInput('')}
                      aria-label="Clear search query"
                      className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md transition-colors cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={searchLoading || !queryInput.trim()}
                    aria-label={
                      workspaceView === 'END_USER'
                        ? 'Submit policy check'
                        : 'Search policy clauses'
                    }
                    title={
                      workspaceView === 'END_USER'
                        ? 'Check policy (Enter)'
                        : 'Search clauses (Enter)'
                    }
                    className={`h-8 w-8 rounded-md inline-flex items-center justify-center transition-colors shrink-0 ${
                      queryInput.trim() && !searchLoading
                        ? 'bg-[#4F46E5] text-white hover:bg-indigo-700 cursor-pointer'
                        : 'bg-slate-200/80 text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    {searchLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ArrowRight className="w-4 h-4" />
                    )}
                  </button>
                </div>

                {/* Quick Prompts Popover */}
                <div className="relative shrink-0" ref={promptsRef}>
                  <button
                    type="button"
                    onClick={() => setPromptsOpen((prev) => !prev)}
                    aria-expanded={promptsOpen}
                    className="h-11 inline-flex items-center gap-1.5 px-3 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#4F46E5]" />
                    <span>Quick Prompts</span>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                  </button>

                  {promptsOpen && (
                    <div className="absolute right-0 mt-1.5 w-[340px] sm:w-[400px] z-30 rounded-lg border border-[#E2E8F0] bg-white shadow-lg py-1.5">
                      <div className="px-3 py-1.5 text-[11px] font-semibold text-slate-500 border-b border-slate-100">
                        {workspaceView === 'END_USER'
                          ? 'Common Claims & Coverage Questions'
                          : 'Benchmark & Exact-Clause Test Queries'}
                      </div>
                      {activeSamples.map((sample) => {
                        const active = submittedQuery === sample;
                        return (
                          <button
                            key={sample}
                            type="button"
                            onClick={() => handleSelectPrompt(sample)}
                            className={`w-full text-left px-3 py-2 text-xs leading-snug transition-colors cursor-pointer ${
                              active
                                ? 'bg-indigo-50 text-[#4F46E5] font-medium'
                                : 'text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {sample}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </form>
            </div>
          )}

          {/* Dual-Audience Split Content Area / Documents / About View */}
          {workspaceView === 'DOCUMENTS' ? (
            <DocumentsQdrantWorkspace
              qdrantStatus={qdrantStatus}
              probingQdrant={probingQdrant}
              onProbeQdrant={() => fetchQdrantStatus(true)}
              onCorpusChanged={fetchDocumentsSummary}
              onSearchUploadedDoc={(suggestedQuery) => {
                handleViewSwitch('END_USER');
                handleSelectPrompt(suggestedQuery);
              }}
            />
          ) : workspaceView === 'ABOUT' ? (
            <AboutWorkspace
              aboutContent={aboutContent}
              onSaveAbout={handleSaveAbout}
              onResetAbout={handleResetAbout}
              mode={mode}
              qdrantStatus={qdrantStatus}
              probingQdrant={probingQdrant}
              onProbeQdrant={() => fetchQdrantStatus(true)}
              evalData={evalData}
              totalChunks={totalChunks}
              onBackToDesk={() => handleViewSwitch('END_USER')}
              onOpenColabSetup={() => {
                handleViewSwitch('DEVELOPER');
                setActiveTab('COLAB');
                fetchQdrantStatus(true);
              }}
            />
          ) : workspaceView === 'END_USER' ? (
            <EndUserWorkspace
              result={searchResult}
              loading={searchLoading}
              error={searchError}
              activeCitation={activeCitation}
              onCitationHover={setActiveCitation}
              onCitationClick={handleCitationClick}
              pinnedChunks={pinnedChunks}
              onTogglePin={handleTogglePin}
              onClearPinned={() => setPinnedChunks([])}
              onRetrySearch={() =>
                executeSearch(submittedQuery, docTypeFilter, categoryFilter, 'HYBRID')
              }
              pipelineSlot={
                <ExplainablePipeline
                  audience="END_USER"
                  result={searchResult}
                  loading={searchLoading}
                />
              }
            />
          ) : (
            <div className="flex-1 grid grid-cols-1 xl:grid-cols-12 min-h-0">
              {/* Center Engineering Canvas */}
              <div className="xl:col-span-7 min-w-0 p-5 sm:p-6 space-y-5">
                <ExplainablePipeline
                  audience="DEVELOPER"
                  result={searchResult}
                  loading={searchLoading}
                />

                <GroundedAnswerPane
                  result={searchResult}
                  loading={searchLoading}
                  error={searchError}
                  activeCitation={activeCitation}
                  onCitationHover={setActiveCitation}
                  onCitationClick={handleCitationClick}
                  pinnedChunks={pinnedChunks}
                  onUnpinChunk={(chunkId) =>
                    setPinnedChunks((prev) =>
                      prev.filter((p) => p.chunk.chunkId !== chunkId)
                    )
                  }
                  onClearPinned={() => setPinnedChunks([])}
                  onSwitchToHybrid={() => setMode('HYBRID')}
                />
              </div>

              {/* Right Engineering Inspector */}
              <aside className="xl:col-span-5 min-w-0 border-t xl:border-t-0 xl:border-l border-[#E2E8F0] bg-white p-5 sm:p-6 space-y-4">
                <div className="bg-slate-100 p-1 rounded-lg grid grid-cols-3 gap-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('CHUNKS')}
                    className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      activeTab === 'CHUNKS'
                        ? 'bg-white text-[#0F172A] shadow-xs'
                        : 'text-slate-600 hover:text-[#0F172A]'
                    }`}
                  >
                    <BookOpen className="w-3.5 h-3.5 text-[#4F46E5]" />
                    <span>Chunks</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('EVAL')}
                    className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      activeTab === 'EVAL'
                        ? 'bg-white text-[#0F172A] shadow-xs'
                        : 'text-slate-600 hover:text-[#0F172A]'
                    }`}
                  >
                    <BarChart3 className="w-3.5 h-3.5 text-[#4F46E5]" />
                    <span>Recall@K</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('COLAB')}
                    className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      activeTab === 'COLAB'
                        ? 'bg-white text-[#0F172A] shadow-xs'
                        : 'text-slate-600 hover:text-[#0F172A]'
                    }`}
                  >
                    <Server className="w-3.5 h-3.5 text-[#4F46E5]" />
                    <span>Colab (40%)</span>
                  </button>
                </div>

                {activeTab === 'CHUNKS' && (
                  <RetrievedChunksTab
                    chunks={searchResult?.retrievedChunks ?? []}
                    loading={searchLoading}
                    activeCitation={activeCitation}
                    pinnedChunkIds={pinnedChunks.map((p) => p.chunk.chunkId)}
                    onTogglePin={handleTogglePin}
                  />
                )}

                {activeTab === 'EVAL' && (
                  <EvalBenchmarkTab
                    evalData={evalData}
                    loading={evalLoading}
                    error={evalError}
                    onRunBuiltIn={(withFaith) => handleRunEval(withFaith)}
                    onRunCustom={(customDataset, withFaith) =>
                      handleRunEval(withFaith, customDataset)
                    }
                    onImportColabBenchmark={(imported) => {
                      setEvalError(null);
                      setEvalData(imported);
                    }}
                  />
                )}

                {activeTab === 'COLAB' && (
                  <ColabSetupTab
                    qdrantStatus={qdrantStatus}
                    probing={probingQdrant}
                    onProbeQdrant={() => fetchQdrantStatus(true)}
                  />
                )}
              </aside>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
