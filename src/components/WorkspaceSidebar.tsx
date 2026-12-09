import React from 'react';
import {
  Briefcase,
  Code2,
  Database,
  FileText,
  FolderKanban,
  History,
  Info,
  Layers,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ClauseCategory,
  DocTypeFilter,
  RetrievalMode,
} from '../types/rag';

export type WorkspaceView = 'END_USER' | 'DEVELOPER' | 'DOCUMENTS' | 'ABOUT';

interface WorkspaceSidebarProps {
  workspaceView: WorkspaceView;
  onViewSwitch: (view: WorkspaceView) => void;
  docTypeFilter: DocTypeFilter;
  onDocTypeChange: (val: DocTypeFilter) => void;
  categoryFilter: ClauseCategory;
  onCategoryChange: (val: ClauseCategory) => void;
  mode: RetrievalMode;
  onModeChange: (val: RetrievalMode) => void;
  totalChunks: number;
  countsByDocType: Record<Exclude<DocTypeFilter, 'ALL'>, number>;
  recentQueries: string[];
  activeQuery: string;
  accountLabel?: string;
  onSelectRecent: (q: string) => void;
  onClearRecent: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const DOC_TREE: {
  value: DocTypeFilter;
  label: string;
  friendly: string;
  count: number;
}[] = [
  { value: 'ALL', label: 'All Handbooks', friendly: 'All Policies', count: 50 },
  { value: 'HEALTH_POLICY', label: 'Health Policy', friendly: 'Health & Medical', count: 20 },
  { value: 'CLAIMS_SOP', label: 'Claims SOP', friendly: 'Claims & Pre-Auth SOP', count: 11 },
  { value: 'MOTOR_POLICY', label: 'Motor PSV', friendly: 'Motor & PSV', count: 10 },
  { value: 'GROUP_LIFE', label: 'Group Life', friendly: 'Group Life & Credit', count: 9 },
];

const TOPIC_TREE: {
  value: ClauseCategory;
  label: string;
  friendly: string;
}[] = [
  { value: 'ALL', label: 'All Clauses', friendly: 'All Topics' },
  { value: 'Waiting Periods', label: 'Waiting Periods', friendly: 'Waiting Periods' },
  { value: 'Outpatient/Inpatient Limits', label: 'Outpatient / Inpatient Limits', friendly: 'Benefit Limits' },
  { value: 'Exclusions', label: 'Exclusions', friendly: 'Exclusions' },
  { value: 'Subrogation', label: 'Subrogation', friendly: 'Third-Party Recovery' },
];

const PIPELINE_MODES: { value: RetrievalMode; label: string; hint: string }[] = [
  { value: 'HYBRID', label: 'Hybrid Dense + Sparse + Rerank', hint: 'BM25 + Dense + RRF' },
  { value: 'DENSE', label: 'Dense Semantic Only', hint: 'Vector cosine baseline' },
  { value: 'SPARSE', label: 'Sparse Lexical Only', hint: 'BM25 IDF exact match' },
  { value: 'LIVE_QDRANT', label: 'Live Qdrant Backend', hint: 'External FastAPI bridge' },
];

export const WorkspaceSidebar: React.FC<WorkspaceSidebarProps> = ({
  workspaceView,
  onViewSwitch,
  docTypeFilter,
  onDocTypeChange,
  categoryFilter,
  onCategoryChange,
  mode,
  onModeChange,
  totalChunks,
  countsByDocType,
  recentQueries,
  activeQuery,
  accountLabel,
  onSelectRecent,
  onClearRecent,
  mobileOpen,
  onCloseMobile,
}) => {
  const sidebarBody = (
    <div className="flex flex-col h-full bg-[#0F172A] text-slate-200 select-none">
      {/* Brand Header */}
      <div className="px-4 py-4 border-b border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#4F46E5] text-white flex items-center justify-center shrink-0">
            <Layers className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-white tracking-tight truncate">
              PolicyClause
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              {workspaceView === 'END_USER'
                ? 'Claims & Coverage Desk'
                : workspaceView === 'DOCUMENTS'
                  ? 'Documents & Qdrant DB'
                  : workspaceView === 'ABOUT'
                    ? 'System Guide & Pipeline'
                    : 'Hybrid RAG Workbench'}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation sidebar"
          className="lg:hidden p-1.5 text-slate-400 hover:text-white rounded cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Rail Sections */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        {/* Audience / Workspace Switcher */}
        <section>
          <div className="px-2 mb-2 text-[11px] font-semibold text-slate-400 tracking-wide">
            Workspace Mode
          </div>
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => {
                onViewSwitch('END_USER');
                onCloseMobile();
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                workspaceView === 'END_USER'
                  ? 'bg-[#4F46E5] text-white'
                  : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
              }`}
            >
              <Briefcase className="w-3.5 h-3.5 shrink-0" />
              <span>Claims Desk</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onViewSwitch('DEVELOPER');
                onCloseMobile();
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                workspaceView === 'DEVELOPER'
                  ? 'bg-[#4F46E5] text-white'
                  : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
              }`}
            >
              <Code2 className="w-3.5 h-3.5 shrink-0" />
              <span>Engineering Workbench</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onViewSwitch('DOCUMENTS');
                onCloseMobile();
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                workspaceView === 'DOCUMENTS'
                  ? 'bg-[#4F46E5] text-white'
                  : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
              }`}
            >
              <FolderKanban className="w-3.5 h-3.5 shrink-0" />
              <span>Documents &amp; Qdrant DB</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onViewSwitch('ABOUT');
                onCloseMobile();
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                workspaceView === 'ABOUT'
                  ? 'bg-[#4F46E5] text-white'
                  : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
              }`}
            >
              <Info className="w-3.5 h-3.5 shrink-0" />
              <span>About &amp; Pipeline</span>
            </button>
          </div>
        </section>

        {/* Policy Handbooks Scope */}
        <section>
          <div className="px-2 mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-slate-400 tracking-wide">
            <FileText className="w-3 h-3" />
            <span>Policy Handbooks</span>
          </div>
          <div className="space-y-0.5">
            {DOC_TREE.map((item) => {
              const active = docTypeFilter === item.value;
              const liveCount =
                item.value === 'ALL'
                  ? totalChunks
                  : countsByDocType[item.value] ?? item.count;
              return (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => {
                    onDocTypeChange(item.value);
                    onCloseMobile();
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                    active
                      ? 'bg-slate-800 text-white font-medium'
                      : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
                  }`}
                >
                  <span className="truncate">
                    {workspaceView === 'END_USER' ? item.friendly : item.label}
                  </span>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                    {liveCount}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Clause Topic Filter */}
        <section>
          <div className="px-2 mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-slate-400 tracking-wide">
            <SlidersHorizontal className="w-3 h-3" />
            <span>Clause Topic</span>
          </div>
          <div className="space-y-0.5">
            {TOPIC_TREE.map((item) => {
              const active = categoryFilter === item.value;
              return (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => {
                    onCategoryChange(item.value);
                    onCloseMobile();
                  }}
                  className={`w-full text-left px-3 py-1.5 rounded-md text-xs transition-colors truncate cursor-pointer ${
                    active
                      ? 'bg-slate-800 text-white font-medium'
                      : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
                  }`}
                >
                  {workspaceView === 'END_USER' ? item.friendly : item.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Retrieval Pipeline Selector (Engineering Workbench Only) */}
        {workspaceView === 'DEVELOPER' && (
          <section>
            <div className="px-2 mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-slate-400 tracking-wide">
              <Database className="w-3 h-3" />
              <span>Retrieval Pipeline</span>
            </div>
            <div className="space-y-1">
              {PIPELINE_MODES.map((m) => {
                const active = mode === m.value;
                return (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => {
                      onModeChange(m.value);
                      onCloseMobile();
                    }}
                    className={`w-full text-left px-3 py-2 rounded-md border text-xs transition-colors cursor-pointer ${
                      active
                        ? 'border-indigo-500/60 bg-indigo-950/60 text-white'
                        : 'border-transparent text-slate-300 hover:bg-slate-800/60 hover:text-white'
                    }`}
                  >
                    <div className="font-medium truncate">{m.label}</div>
                    <div className="text-[11px] text-slate-400 truncate mt-0.5">
                      {m.hint}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Recent Checks History (Personalized per Signed-In Account) */}
        <section>
          <div className="px-2 mb-2 flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-400 tracking-wide">
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <History className="w-3 h-3 shrink-0" />
              <span className="truncate">Recent Checks</span>
            </span>
            {recentQueries.length > 0 && (
              <button
                type="button"
                onClick={onClearRecent}
                title="Clear your recent checks"
                className="text-slate-500 hover:text-slate-200 p-0.5 cursor-pointer shrink-0"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            )}
          </div>
          {accountLabel && (
            <div
              className="px-2 mb-1.5 text-[10px] text-slate-500 truncate"
              title={
                accountLabel === 'Public Reviewer Session'
                  ? 'Saved in browser session (sign in with Google to sync to your account)'
                  : `Synced to ${accountLabel}`
              }
            >
              {accountLabel === 'Public Reviewer Session'
                ? 'Browser session history'
                : `Saved for ${accountLabel}`}
            </div>
          )}

          {recentQueries.length === 0 ? (
            <p className="px-3 text-[11px] text-slate-500">
              Checks you run will appear here.
            </p>
          ) : (
            <div className="space-y-0.5">
              {recentQueries.map((q) => {
                const isCurrent = q === activeQuery;
                return (
                  <button
                    key={q}
                    type="button"
                    onClick={() => {
                      onSelectRecent(q);
                      onCloseMobile();
                    }}
                    title={q}
                    className={`w-full text-left px-3 py-1.5 rounded-md text-[11px] truncate transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-slate-800 text-indigo-300 font-medium'
                        : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
                    }`}
                  >
                    {q}
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Rail */}
      <aside className="hidden lg:block w-[256px] shrink-0 border-r border-slate-800">
        <div className="sticky top-0 h-screen">{sidebarBody}</div>
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-[272px] max-w-[85vw] h-full z-10 shadow-xl">
            {sidebarBody}
          </aside>
        </div>
      )}
    </>
  );
};
