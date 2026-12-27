import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  X,
  BookOpen,
  Briefcase,
  FileText,
  Tag,
  ArrowRight,
  LayoutDashboard,
  MessageSquare,
  Trophy,
  Wrench,
} from 'lucide-react';
import type { Quiz } from '../../types/quiz';

interface QuickJobItem {
  id: string;
  slug?: string;
  title: string;
  organization?: string;
  location?: string;
}

interface QuickResourceItem {
  id: string;
  title: string;
  category?: string;
}

interface QuickSearchPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  quizzes: Quiz[];
  onSelectQuiz: (quiz: Quiz) => void;
  onOpenJob: (slug: string) => void;
  onNavigateTab: (tab: 'user' | 'dashboard' | 'jobs' | 'resources' | 'tools' | 'doubts' | 'leaderboard') => void;
  onLaunchSubtopic?: (subtopic: string) => void;
}

export const QuickSearchPalette: React.FC<QuickSearchPaletteProps> = ({
  isOpen,
  onClose,
  quizzes,
  onSelectQuiz,
  onOpenJob,
  onNavigateTab,
  onLaunchSubtopic,
}) => {
  const [query, setQuery] = useState('');
  const [jobs, setJobs] = useState<QuickJobItem[]>([]);
  const [resources, setResources] = useState<QuickResourceItem[]>([]);
  const [subtopics, setSubtopics] = useState<Array<{ subtopic: string; count: number }>>([]);
  const [loadedExtra, setLoadedExtra] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) {
      setQuery('');
      return;
    }
    setTimeout(() => inputRef.current?.focus(), 40);
    if (loadedExtra) return;
    setLoadedExtra(true);
    Promise.all([
      fetch('/api/jobs?status=active').then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch('/api/resources').then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch('/api/analytics/pyq-weightage').then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]).then(([jData, rData, wData]) => {
      if (Array.isArray(jData?.jobs)) setJobs(jData.jobs.slice(0, 60));
      if (Array.isArray(rData)) setResources(rData.slice(0, 50));
      if (Array.isArray(wData?.subtopics)) setSubtopics(wData.subtopics.slice(0, 80));
    });
  }, [isOpen, loadedExtra]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const q = query.trim().toLowerCase();

  const matchedQuizzes = useMemo(() => {
    const pub = quizzes.filter((x) => x.isPublished);
    if (!q) return pub.slice(0, 5);
    return pub.filter((x) => `${x.title} ${x.topic || ''}`.toLowerCase().includes(q)).slice(0, 6);
  }, [quizzes, q]);

  const matchedJobs = useMemo(() => {
    if (!q) return jobs.slice(0, 4);
    return jobs.filter((j) => `${j.title} ${j.organization || ''} ${j.location || ''}`.toLowerCase().includes(q)).slice(0, 5);
  }, [jobs, q]);

  const matchedSubtopics = useMemo(() => {
    if (!q) return subtopics.slice(0, 5);
    return subtopics.filter((s) => s.subtopic.toLowerCase().includes(q)).slice(0, 6);
  }, [subtopics, q]);

  const matchedResources = useMemo(() => {
    if (!q) return [];
    return resources.filter((r) => `${r.title} ${r.category || ''}`.toLowerCase().includes(q)).slice(0, 4);
  }, [resources, q]);

  if (!isOpen) return null;

  const hasAny = matchedQuizzes.length > 0 || matchedJobs.length > 0 || matchedSubtopics.length > 0 || matchedResources.length > 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-start justify-center p-3 sm:p-6 pt-[10vh]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[78vh]"
      >
        {/* Search Input */}
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-200">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to any Mock Test, LIS Job, Subtopic, or Resource..."
            className="flex-1 bg-transparent border-none text-sm text-slate-900 placeholder-slate-400 focus:outline-none"
          />
          <kbd className="hidden sm:inline-block px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-mono text-slate-500">
            ESC
          </kbd>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick search"
            className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Results */}
        <div className="overflow-y-auto p-3 space-y-4">
          {!q && (
            <div className="space-y-1.5">
              <div className="px-2 text-[10.5px] font-bold uppercase tracking-wider text-slate-400">Quick Navigation</div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                {[
                  { label: 'Dashboard', icon: LayoutDashboard, tab: 'dashboard' as const },
                  { label: 'LIS Jobs', icon: Briefcase, tab: 'jobs' as const },
                  { label: 'LIS Tools', icon: Wrench, tab: 'tools' as const },
                  { label: 'Doubts Hub', icon: MessageSquare, tab: 'doubts' as const },
                  { label: 'Rankings', icon: Trophy, tab: 'leaderboard' as const },
                ].map((nav) => (
                  <button
                    key={nav.tab}
                    type="button"
                    onClick={() => { onNavigateTab(nav.tab); onClose(); }}
                    className="px-2.5 py-2 rounded-lg bg-slate-50 hover:bg-blue-50 border border-slate-200 text-xs font-semibold text-slate-700 hover:text-blue-700 flex items-center gap-1.5 cursor-pointer"
                  >
                    <nav.icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{nav.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {matchedQuizzes.length > 0 && (
            <div className="space-y-1">
              <div className="px-2 text-[10.5px] font-bold uppercase tracking-wider text-slate-400">Mock Tests</div>
              {matchedQuizzes.map((qz) => (
                <button
                  key={qz.id}
                  type="button"
                  onClick={() => { onSelectQuiz(qz); onClose(); }}
                  className="w-full px-3 py-2 rounded-lg hover:bg-slate-100 text-left flex items-center justify-between gap-2 cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <BookOpen className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    <span className="text-xs font-semibold text-slate-900 truncate">{qz.title}</span>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          )}

          {matchedSubtopics.length > 0 && onLaunchSubtopic && (
            <div className="space-y-1">
              <div className="px-2 text-[10.5px] font-bold uppercase tracking-wider text-slate-400">LIS Subtopics (Click to Practice)</div>
              <div className="flex flex-wrap gap-1.5 px-1">
                {matchedSubtopics.map((st) => (
                  <button
                    key={st.subtopic}
                    type="button"
                    onClick={() => { onLaunchSubtopic(st.subtopic); onClose(); }}
                    className="px-2.5 py-1 rounded-md bg-slate-50 hover:bg-blue-50 border border-slate-200 text-xs font-semibold text-slate-700 hover:text-blue-700 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Tag className="w-3 h-3 text-slate-400" />
                    <span>{st.subtopic}</span>
                    <span className="font-mono text-[11px] text-slate-400">{st.count}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {matchedJobs.length > 0 && (
            <div className="space-y-1">
              <div className="px-2 text-[10.5px] font-bold uppercase tracking-wider text-slate-400">Active LIS Jobs</div>
              {matchedJobs.map((j) => (
                <button
                  key={j.id}
                  type="button"
                  onClick={() => { onOpenJob(j.slug || j.id); onClose(); }}
                  className="w-full px-3 py-2 rounded-lg hover:bg-slate-100 text-left flex items-center justify-between gap-2 cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Briefcase className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">{j.title}</div>
                      {j.organization && <div className="text-[10.5px] text-slate-500 truncate">{j.organization}</div>}
                    </div>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          )}

          {matchedResources.length > 0 && (
            <div className="space-y-1">
              <div className="px-2 text-[10.5px] font-bold uppercase tracking-wider text-slate-400">Study Resources</div>
              {matchedResources.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => { onNavigateTab('resources'); onClose(); }}
                  className="w-full px-3 py-2 rounded-lg hover:bg-slate-100 text-left flex items-center justify-between gap-2 cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span className="text-xs font-semibold text-slate-900 truncate">{r.title}</span>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          )}

          {q && !hasAny && (
            <div className="py-8 text-center text-xs text-slate-500">
              No exams, jobs, or subtopics matched &ldquo;{query}&rdquo;.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
