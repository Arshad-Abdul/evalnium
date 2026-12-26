import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Clock,
  HelpCircle,
  Play,
  FileText,
  GraduationCap,
  BookOpen,
  Layers,
  ArrowLeft,
  ArrowRight,
  X,
  FolderOpen,
  List,
  PlayCircle,
  CalendarClock,
  ClipboardList,
} from 'lucide-react';
import type { Quiz, QuizAttemptResult } from '../../types/quiz';
import type { LisResource, LisResourceLayout, LisResourceTypeDef } from '../../types/resource';
import { useAuth } from '../../context/AuthContext';
import { ExamCountdownAction } from '../common/ExamCountdownBadge';

interface LisResourcesPageProps {
  quizzes: Quiz[];
  attemptsHistory?: QuizAttemptResult[];
  onSelectQuiz: (quiz: Quiz) => void;
  onBrowseAllExams: () => void;
  onViewHistory?: () => void;
  onRequireAuth?: () => void;
}

const FALLBACK_TYPES: LisResourceTypeDef[] = [
  { slug: 'syllabus', label: 'Syllabus', layout: 'split_explorer', sortOrder: 10, isSystem: true },
  { slug: 'book', label: 'Books', layout: 'catalogue_grid', sortOrder: 20, isSystem: true },
  { slug: 'notes', label: 'Notes & PDFs', layout: 'full_cards', sortOrder: 30, isSystem: true },
  { slug: 'guide', label: 'Exam Guides', layout: 'full_cards', sortOrder: 40, isSystem: true },
  { slug: 'faq', label: 'FAQs', layout: 'accordion', sortOrder: 50, isSystem: true },
];

const MAX_PRIMARY_TABS = 4;

function getIconForLayout(layout: LisResourceLayout, slug: string) {
  if (slug === 'book' || layout === 'catalogue_grid') return BookOpen;
  if (slug === 'syllabus' || layout === 'split_explorer') return Layers;
  if (slug === 'faq' || layout === 'accordion') return HelpCircle;
  if (layout === 'compact_list') return List;
  if (layout === 'media_grid') return PlayCircle;
  if (layout === 'timeline') return CalendarClock;
  if (layout === 'revision_grid') return ClipboardList;
  if (slug === 'guide') return GraduationCap;
  if (slug === 'notes') return FileText;
  return FolderOpen;
}

function getYouTubeThumbnail(url?: string): string | null {
  if (!url) return null;
  const match = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return match ? `https://i.ytimg.com/vi/${match[1]}/hqdefault.jpg` : null;
}

function getTabFromUrl(): string | null {
  try {
    const searchParams = new URLSearchParams(window.location.search || '');
    const fromSearch = searchParams.get('tab');
    if (fromSearch) return fromSearch.trim().toLowerCase();
    const hash = window.location.hash || '';
    const qIdx = hash.indexOf('?');
    if (qIdx !== -1) {
      const hashParams = new URLSearchParams(hash.slice(qIdx + 1));
      const fromHash = hashParams.get('tab');
      if (fromHash) return fromHash.trim().toLowerCase();
    }
    if (window.location.pathname === '/books' || hash === '#/books') return 'book';
  } catch { }
  return null;
}

function syncTabToUrl(slug: string) {
  try {
    const hash = window.location.hash || '';
    if (hash.startsWith('#/resources') || hash.startsWith('#/books')) {
      const baseHash = hash.split('?')[0];
      const nextHash = `${baseHash}?tab=${encodeURIComponent(slug)}`;
      if (hash !== nextHash) {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${nextHash}`);
      }
      return;
    }
    const url = new URL(window.location.href);
    if (url.pathname === '/resources' || url.pathname === '/books') {
      if (url.searchParams.get('tab') !== slug) {
        url.searchParams.set('tab', slug);
        window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
      }
    }
  } catch { }
}

export const LisResourcesPage: React.FC<LisResourcesPageProps> = ({
  quizzes,
  attemptsHistory = [],
  onSelectQuiz,
  onBrowseAllExams,
  onViewHistory,
  onRequireAuth,
}) => {
  const { currentUser } = useAuth();
  const [resources, setResources] = useState<LisResource[]>([]);
  const [resourceTypes, setResourceTypes] = useState<LisResourceTypeDef[]>(FALLBACK_TYPES);
  const [loading, setLoading] = useState(true);
  const [activeTabSlug, setActiveTabSlug] = useState<string>(() => getTabFromUrl() || 'syllabus');
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [examTrack, setExamTrack] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSyllabusGroup, setSelectedSyllabusGroup] = useState<string>('');
  const [selectedTimelineGroup, setSelectedTimelineGroup] = useState<string>('');
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  const [openFaqId, setOpenFaqId] = useState<string | null>(null);
  const [detailResource, setDetailResource] = useState<LisResource | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch('/api/resources', { credentials: 'include' }).then((r) => (r.ok ? r.json() : [])),
      fetch('/api/resource-types', { credentials: 'include' }).then((r) => (r.ok ? r.json() : [])),
    ])
      .then(([resData, typesData]) => {
        if (!active) return;
        const pub = Array.isArray(resData)
          ? resData.filter((r: LisResource) => r.isPublished !== false)
          : [];
        setResources(pub);
        if (Array.isArray(typesData) && typesData.length > 0) {
          setResourceTypes(typesData);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Sync active tab when browser Back/Forward or hash changes
  useEffect(() => {
    const handleUrlChange = () => {
      const urlTab = getTabFromUrl();
      if (urlTab) setActiveTabSlug(urlTab);
    };
    window.addEventListener('popstate', handleUrlChange);
    window.addEventListener('hashchange', handleUrlChange);
    return () => {
      window.removeEventListener('popstate', handleUrlChange);
      window.removeEventListener('hashchange', handleUrlChange);
    };
  }, []);

  // Close "More ▾" menu on outside click
  useEffect(() => {
    if (!showMoreMenu) return;
    const handleOutside = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setShowMoreMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [showMoreMenu]);

  const publishedQuizzes = useMemo(
    () => quizzes.filter((q) => q.isPublished !== false),
    [quizzes]
  );

  // Only show tabs that have at least 1 published resource (prevents empty/cluttered tabs)
  const visibleTabs = useMemo(() => {
    const withCounts = resourceTypes
      .map((t) => ({
        ...t,
        count: resources.filter((r) => r.resourceType === t.slug).length,
      }))
      .filter((t) => t.count > 0);
    return withCounts.length > 0 ? withCounts : resourceTypes.slice(0, 4).map((t) => ({ ...t, count: 0 }));
  }, [resourceTypes, resources]);

  const activeTypeDef = useMemo(() => {
    return visibleTabs.find((t) => t.slug === activeTabSlug) || visibleTabs[0] || FALLBACK_TYPES[0];
  }, [visibleTabs, activeTabSlug]);

  const primaryTabs = useMemo(() => visibleTabs.slice(0, MAX_PRIMARY_TABS), [visibleTabs]);
  const overflowTabs = useMemo(() => visibleTabs.slice(MAX_PRIMARY_TABS), [visibleTabs]);
  const activeIsInOverflow = overflowTabs.some((t) => t.slug === activeTypeDef?.slug);

  const normalizeExamPill = (rawPart: string): string => {
    const cleaned = rawPart.replace(/\bUnit\s*\d+(\s*&\s*\d+)?\b/gi, '').replace(/[!]+$/g, '').trim();
    if (!cleaned) return '';
    const lower = cleaned.toLowerCase();
    if (lower === 'kvs' || lower === 'nvs' || lower.includes('kvs') || lower.includes('nvs')) return 'KVS / NVS';
    if (lower === 'blis' || lower === 'mlis') return 'BLIS / MLIS';
    if (lower === 'ugc net' || lower === 'ugc net lis') return 'UGC NET LIS';
    if (lower === 'set' || lower === 'state set') return 'State SET';
    return cleaned;
  };

  // Tab-scoped, deduplicated exam filter pills
  const dynamicExamFilters = useMemo(() => {
    const tabItems = resources.filter((r) => r.resourceType === activeTypeDef?.slug);
    const map = new Map<string, string>();
    for (const r of tabItems) {
      const raw = (r.examTag || '').trim();
      if (!raw) continue;
      for (const part of raw.split('/')) {
        const pill = normalizeExamPill(part);
        if (pill.length >= 2) {
          const key = pill.toLowerCase();
          if (!map.has(key)) map.set(key, pill);
        }
      }
    }
    return ['all', ...Array.from(map.values())];
  }, [resources, activeTypeDef]);

  const resolveLinkedQuizzes = (res: LisResource): Quiz[] => {
    const ids =
      Array.isArray(res.linkedQuizIds) && res.linkedQuizIds.length > 0
        ? res.linkedQuizIds
        : res.linkedQuizId
          ? [res.linkedQuizId]
          : [];
    if (ids.length === 0) return [];
    const seen = new Set<string>();
    const matched: Quiz[] = [];
    for (const id of ids) {
      const found = publishedQuizzes.find((q) => q.id === id || q.slug === id);
      if (found && !seen.has(found.id)) {
        seen.add(found.id);
        matched.push(found);
      }
    }
    return matched;
  };

  const activeItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = resources.filter((item) => {
      if (item.resourceType !== activeTypeDef?.slug) return false;
      if (examTrack !== 'all') {
        const itemPills = (item.examTag || '')
          .split('/')
          .map(normalizeExamPill)
          .filter(Boolean)
          .map((p) => p.toLowerCase());
        const haystack = `${item.examTag || ''} ${item.title || ''} ${item.subtitle || ''}`.toLowerCase();
        const target = examTrack.toLowerCase();
        if (!itemPills.includes(target) && !haystack.includes(target)) return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        (item.subtitle || '').toLowerCase().includes(q) ||
        (item.examTag || '').toLowerCase().includes(q) ||
        (item.description || '').toLowerCase().includes(q) ||
        (item.topics || []).some((t) => t.toLowerCase().includes(q))
      );
    });

    // Split explorer & Timeline always sort strictly by sortOrder ASC so units/steps stay in exact sequence
    if (activeTypeDef?.layout === 'split_explorer' || activeTypeDef?.layout === 'timeline') {
      return [...list].sort((a, b) => (a.sortOrder ?? 100) - (b.sortOrder ?? 100));
    }
    return list;
  }, [resources, activeTypeDef, examTrack, searchQuery]);

  // Split Explorer Grouping (Paper I, Paper II, KVS, etc. stay strictly separated)
  const splitGroups = useMemo(() => {
    if (activeTypeDef?.layout !== 'split_explorer') return [];
    const counts = new Map<string, number>();
    for (const u of activeItems) {
      const grp = (u.subtitle || u.examTag || 'General').trim();
      counts.set(grp, (counts.get(grp) || 0) + 1);
    }
    return Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
  }, [activeItems, activeTypeDef]);

  const activeSplitGroup = useMemo(() => {
    if (splitGroups.length === 0) return '';
    if (selectedSyllabusGroup && splitGroups.some((g) => g.name === selectedSyllabusGroup)) {
      return selectedSyllabusGroup;
    }
    return splitGroups[0].name;
  }, [splitGroups, selectedSyllabusGroup]);

  const visibleSplitUnits = useMemo(() => {
    if (!activeSplitGroup) return activeItems;
    return activeItems.filter((u) => (u.subtitle || u.examTag || 'General').trim() === activeSplitGroup);
  }, [activeItems, activeSplitGroup]);

  const activeUnit = useMemo(() => {
    if (visibleSplitUnits.length === 0) return null;
    return visibleSplitUnits.find((u) => u.id === selectedUnitId) || visibleSplitUnits[0];
  }, [visibleSplitUnits, selectedUnitId]);

  // Timeline Grouping (multiple roadmaps / study plans stay cleanly separated)
  const timelineGroups = useMemo(() => {
    if (activeTypeDef?.layout !== 'timeline') return [];
    const counts = new Map<string, number>();
    for (const item of activeItems) {
      const grp = (item.examTag || 'General Roadmap').trim();
      counts.set(grp, (counts.get(grp) || 0) + 1);
    }
    return Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
  }, [activeItems, activeTypeDef]);

  const activeTimelineGroup = useMemo(() => {
    if (timelineGroups.length === 0) return '';
    if (selectedTimelineGroup && timelineGroups.some((g) => g.name === selectedTimelineGroup)) {
      return selectedTimelineGroup;
    }
    return timelineGroups[0].name;
  }, [timelineGroups, selectedTimelineGroup]);

  const visibleTimelineSteps = useMemo(() => {
    if (!activeTimelineGroup) return activeItems;
    return activeItems.filter((item) => (item.examTag || 'General Roadmap').trim() === activeTimelineGroup);
  }, [activeItems, activeTimelineGroup]);

  // Smart Cross-Tab Search Matches (shows helpful 1-click jump when query matches other sections)
  const crossTabMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return visibleTabs
      .filter((tab) => tab.slug !== activeTypeDef?.slug)
      .map((tab) => {
        const count = resources.filter((item) => {
          if (item.resourceType !== tab.slug) return false;
          return (
            item.title.toLowerCase().includes(q) ||
            (item.subtitle || '').toLowerCase().includes(q) ||
            (item.examTag || '').toLowerCase().includes(q) ||
            (item.description || '').toLowerCase().includes(q) ||
            (item.topics || []).some((t) => t.toLowerCase().includes(q))
          );
        }).length;
        return { slug: tab.slug, label: tab.label, count };
      })
      .filter((m) => m.count > 0);
  }, [searchQuery, visibleTabs, activeTypeDef, resources]);

  const activeUnitQuizzes = activeUnit ? resolveLinkedQuizzes(activeUnit) : [];
  const detailQuizzes = detailResource ? resolveLinkedQuizzes(detailResource) : [];

  const myAttempts = useMemo(() => {
    if (!currentUser) return [];
    return attemptsHistory.filter((attempt) => {
      if (currentUser.email && attempt.candidateEmail) {
        return attempt.candidateEmail.toLowerCase().trim() === currentUser.email.toLowerCase().trim();
      }
      return Boolean(
        currentUser.name &&
          attempt.candidateName &&
          attempt.candidateName.trim().toLowerCase() === currentUser.name.trim().toLowerCase()
      );
    });
  }, [attemptsHistory, currentUser]);

  const getQuizAttempts = (quizId: string) => myAttempts.filter((a) => a.quizId === quizId);

  const handleStartLinkedQuiz = (qz: Quiz) => {
    if (!currentUser) {
      onRequireAuth?.();
      return;
    }
    setDetailResource(null);
    onSelectQuiz(qz);
  };

  const renderLinkedQuizRow = (qz: Quiz) => {
    const qAttempts = getQuizAttempts(qz.id);
    const bestAttempt = qAttempts.reduce<QuizAttemptResult | null>(
      (best, curr) => (!best || curr.percentage > best.percentage ? curr : best),
      null
    );
    const maxAtt = qz.maxAttempts && qz.maxAttempts > 0 ? qz.maxAttempts : 0;
    return (
      <div
        key={qz.id}
        className="px-3.5 sm:px-4 py-2.5 sm:py-3 bg-white hover:bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
      >
        <div className="min-w-0">
          <p className="text-[13px] sm:text-sm font-semibold text-slate-900 truncate">{qz.title}</p>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] sm:text-xs text-slate-500 mt-0.5">
            <span>{qz.questionCount ?? qz.questions?.length ?? 0} MCQs</span>
            <span>·</span>
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3 h-3" />
              {qz.timeLimitMinutes > 0 ? `${qz.timeLimitMinutes} min` : 'Untimed'}
            </span>
            {bestAttempt && (
              <span
                className={`font-mono font-semibold text-[10px] px-1.5 py-0.5 rounded border ${
                  bestAttempt.passed
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                Best: {bestAttempt.percentage}%
              </span>
            )}
            {qAttempts.length > 0 && (
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-100">
                {maxAtt > 0 ? `${qAttempts.length}/${maxAtt} attempts` : `${qAttempts.length} attempted`}
              </span>
            )}
          </div>
        </div>
        <div className="shrink-0">
          <ExamCountdownAction
            quiz={qz}
            quizAttempts={qAttempts}
            compact
            currentUser={currentUser}
            onStartExam={handleStartLinkedQuiz}
            onViewHistory={() => {
              setDetailResource(null);
              onViewHistory?.();
            }}
            onRequireAuth={onRequireAuth}
          />
        </div>
      </div>
    );
  };

  const selectTab = (slug: string) => {
    setActiveTabSlug(slug);
    syncTabToUrl(slug);
    setExamTrack('all');
    setSelectedSyllabusGroup('');
    setSelectedTimelineGroup('');
    setSelectedUnitId(null);
    setShowMoreMenu(false);
  };

  return (
    <div className="w-full space-y-3.5 sm:space-y-5">
      {/* Top Header Card — Matches Doubts, Rankings, About & Revision Bank 1:1 */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 shadow-2xs">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onBrowseAllExams}
            className="p-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 transition-colors cursor-pointer shrink-0"
            title="Return to Examination Catalog"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="text-[15px] sm:text-lg font-bold text-slate-900 tracking-tight truncate">
              LIS Syllabus, Books &amp; Resources
            </h1>
            <p className="hidden sm:block text-xs text-slate-500 font-medium mt-0.5">
              UGC NET LIS, KVS/NVS Librarian syllabus, standard textbooks, and linked CBT mock tests.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onBrowseAllExams}
          className="px-3.5 py-2 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200 text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer self-start sm:self-auto whitespace-nowrap shrink-0"
        >
          <Play className="w-3.5 h-3.5 text-slate-500" />
          <span>Exam Catalog</span>
          <span className="font-mono text-[11px] bg-white border border-slate-200 text-slate-700 px-1.5 py-0.2 rounded">
            {publishedQuizzes.length}
          </span>
        </button>
      </div>

      {/* Unified Full-Width Toolbar with Single-Row Mobile Scroll + Overflow-Safe "More ▾" Tabs */}
      <div className="bg-white rounded-xl border border-slate-200 p-2.5 sm:p-3 space-y-2.5 sm:space-y-3 shadow-2xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Search in ${activeTypeDef?.label || 'resources'}...`}
              className="w-full pl-9 pr-8 py-2 sm:py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[13px] sm:text-sm text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-indigo-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                title="Clear search"
                className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Mobile Section Picker (< sm): shows 100% of tabs including FAQs & custom types with zero hidden/clipped tabs */}
          <div className="sm:hidden flex items-center gap-2">
            <label htmlFor="mobile-resource-tab" className="text-[11px] font-semibold text-slate-500 shrink-0">
              Section:
            </label>
            <select
              id="mobile-resource-tab"
              value={activeTypeDef?.slug || ''}
              onChange={(e) => selectTab(e.target.value)}
              className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-slate-100 border border-slate-200 text-[13px] font-semibold text-slate-900 focus:bg-white focus:outline-none focus:border-indigo-500 cursor-pointer"
            >
              {visibleTabs.map((tab) => (
                <option key={tab.slug} value={tab.slug}>
                  {tab.label} ({tab.count})
                </option>
              ))}
            </select>
          </div>

          {/* Tablet & Desktop Segmented Tab Bar + Overflow-Safe "More ▾" Dropdown */}
          <div className="hidden sm:flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
            {primaryTabs.map((tab) => {
              const active = activeTypeDef?.slug === tab.slug;
              const Icon = getIconForLayout(tab.layout, tab.slug);
              return (
                <button
                  key={tab.slug}
                  type="button"
                  onClick={() => selectTab(tab.slug)}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer flex items-center gap-1.5 ${
                    active ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${active ? 'text-indigo-600' : 'text-slate-400'}`} />
                  <span>{tab.label}</span>
                  <span className="text-[10px] font-mono text-slate-400">{tab.count}</span>
                </button>
              );
            })}

            {/* Clean "More ▾" Dropdown for 5th..15th Custom Resource Types (never clipped) */}
            {overflowTabs.length > 0 && (
              <div className="relative shrink-0" ref={moreMenuRef}>
                <button
                  type="button"
                  onClick={() => setShowMoreMenu((prev) => !prev)}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer flex items-center gap-1 ${
                    activeIsInOverflow
                      ? 'bg-white text-indigo-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>
                    {activeIsInOverflow ? activeTypeDef.label : `More (${overflowTabs.length})`}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>

                {showMoreMenu && (
                  <div className="absolute right-0 mt-1.5 w-52 bg-white rounded-xl border border-slate-200 shadow-lg py-1.5 z-30">
                    {overflowTabs.map((tab) => {
                      const active = activeTypeDef?.slug === tab.slug;
                      const Icon = getIconForLayout(tab.layout, tab.slug);
                      return (
                        <button
                          key={tab.slug}
                          type="button"
                          onClick={() => selectTab(tab.slug)}
                          className={`w-full px-3.5 py-2 text-left text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                            active ? 'bg-indigo-50 text-indigo-700' : 'text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <span className="flex items-center gap-2 truncate">
                            <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-indigo-600' : 'text-slate-400'}`} />
                            <span className="truncate">{tab.label}</span>
                          </span>
                          <span className="text-[10px] font-mono text-slate-400">{tab.count}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Clean Tab-Scoped Exam Filter Strip (clean wrap on all screens so no pill is ever silently cut off) */}
        {activeTypeDef?.layout !== 'timeline' && dynamicExamFilters.length > 2 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
            <span className="text-[11px] font-semibold text-slate-400 mr-0.5 shrink-0">Exam:</span>
            {dynamicExamFilters.slice(0, 6).map((track) => {
              const active = examTrack === track;
              return (
                <button
                  key={track}
                  type="button"
                  onClick={() => setExamTrack(track)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    active ? 'bg-slate-900 text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                  }`}
                >
                  {track === 'all' ? 'All Exams' : track}
                </button>
              );
            })}
            {dynamicExamFilters.length > 6 && (
              <select
                value={dynamicExamFilters.slice(6).includes(examTrack) ? examTrack : ''}
                onChange={(e) => {
                  if (e.target.value) setExamTrack(e.target.value);
                }}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer ${
                  dynamicExamFilters.slice(6).includes(examTrack)
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                }`}
              >
                <option value="" className="bg-white text-slate-700">
                  More exams (+{dynamicExamFilters.length - 6})…
                </option>
                {dynamicExamFilters.slice(6).map((track) => (
                  <option key={track} value={track} className="bg-white text-slate-800">
                    {track}
                  </option>
                ))}
              </select>
            )}
            {(searchQuery || examTrack !== 'all') && (
              <button
                type="button"
                onClick={() => { setSearchQuery(''); setExamTrack('all'); }}
                className="ml-auto text-[11px] font-semibold text-indigo-600 hover:underline whitespace-nowrap cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        )}
        {/* Subtle Cross-Tab Search Hint when current tab has results AND other tabs also match */}
        {searchQuery.trim() && activeItems.length > 0 && crossTabMatches.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 text-[11px]">
            <span className="font-semibold text-slate-400 mr-1">Also matched in:</span>
            {crossTabMatches.map((m) => (
              <button
                key={m.slug}
                type="button"
                onClick={() => selectTab(m.slug)}
                className="px-2.5 py-0.5 rounded-full bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold transition-colors cursor-pointer inline-flex items-center gap-1"
              >
                <span>{m.label}</span>
                <span className="font-mono text-[10px] text-indigo-500">({m.count})</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Main Content — Rendered Automatically by the Active Type's Layout Template */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 animate-pulse">
          {[1, 2, 3].map((idx) => (
            <div key={idx} className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
              <div className="h-3 w-24 bg-slate-200 rounded" />
              <div className="h-4 w-3/4 bg-slate-200 rounded" />
              <div className="h-3 w-1/2 bg-slate-100 rounded" />
              <div className="h-14 w-full bg-slate-100 rounded-lg" />
            </div>
          ))}
        </div>
      ) : activeItems.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center space-y-3">
          <p className="text-sm text-slate-600 font-medium">
            {searchQuery.trim()
              ? `No items matched "${searchQuery.trim()}" in ${activeTypeDef?.label}.`
              : `No items matched your filter in ${activeTypeDef?.label}.`}
          </p>
          {crossTabMatches.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <span className="text-xs text-slate-500">Found matches in:</span>
              {crossTabMatches.map((m) => (
                <button
                  key={m.slug}
                  type="button"
                  onClick={() => selectTab(m.slug)}
                  className="px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/80 text-indigo-700 text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5"
                >
                  <span>{m.label}</span>
                  <span className="font-mono text-[11px] bg-white/80 px-1.5 py-0.5 rounded">{m.count}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* ==================== LAYOUT 1: SPLIT EXPLORER (Syllabus / Chapter Modules) ==================== */}
          {activeTypeDef?.layout === 'split_explorer' && (
            <div className="space-y-3 sm:space-y-5">
              {/* Desktop & Tablet Paper Switcher Pills (never cut off, overflow dropdown for 4+ papers) */}
              {splitGroups.length > 0 && (
                <div className="hidden sm:flex flex-wrap items-center gap-2">
                  {splitGroups.slice(0, 3).map((g) => {
                    const isActiveGroup = activeSplitGroup === g.name;
                    return (
                      <button
                        key={g.name}
                        type="button"
                        onClick={() => {
                          setSelectedSyllabusGroup(g.name);
                          setSelectedUnitId(null);
                        }}
                        className={`px-3.5 sm:px-4 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-semibold border whitespace-nowrap shrink-0 transition-colors cursor-pointer flex items-center gap-2 ${
                          isActiveGroup
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <span>{g.name}</span>
                        <span className={`text-[11px] font-mono px-1.5 py-0.5 rounded ${isActiveGroup ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'}`}>
                          {g.count}
                        </span>
                      </button>
                    );
                  })}

                  {/* Overflow-proof dropdown when 4+ Syllabus Papers exist */}
                  {splitGroups.length > 3 && (
                    <select
                      value={splitGroups.slice(3).some((g) => g.name === activeSplitGroup) ? activeSplitGroup : ''}
                      onChange={(e) => {
                        if (e.target.value) {
                          setSelectedSyllabusGroup(e.target.value);
                          setSelectedUnitId(null);
                        }
                      }}
                      className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold border cursor-pointer transition-colors ${
                        splitGroups.slice(3).some((g) => g.name === activeSplitGroup)
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <option value="" className="bg-white text-slate-700">
                        More Papers (+{splitGroups.length - 3})…
                      </option>
                      {splitGroups.slice(3).map((g) => (
                        <option key={g.name} value={g.name} className="bg-white text-slate-800">
                          {g.name} ({g.count} units)
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
                {/* Mobile & Tablet Compact Paper + Unit Selector Card (zero cut-off boxes, zero scrolling past 10 units) */}
                {visibleSplitUnits.length > 0 && (
                  <div className="lg:hidden bg-white rounded-xl border border-slate-200 p-3 space-y-2.5 shadow-2xs">
                    {splitGroups.length > 1 && (
                      <div className="sm:hidden">
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                          Select Syllabus Paper ({splitGroups.length})
                        </label>
                        <select
                          value={activeSplitGroup}
                          onChange={(e) => {
                            setSelectedSyllabusGroup(e.target.value);
                            setSelectedUnitId(null);
                          }}
                          className="w-full px-3 py-2 rounded-lg bg-indigo-50/70 border border-indigo-200 text-xs font-bold text-indigo-900 focus:bg-white focus:outline-none focus:border-indigo-500 cursor-pointer"
                        >
                          {splitGroups.map((g) => (
                            <option key={g.name} value={g.name}>
                              {g.name} ({g.count} {g.count === 1 ? 'Unit' : 'Units'})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                        Select Unit ({visibleSplitUnits.length} {visibleSplitUnits.length === 1 ? 'Unit' : 'Units'})
                      </label>
                      <select
                        value={activeUnit?.id || ''}
                        onChange={(e) => setSelectedUnitId(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs sm:text-sm font-semibold text-slate-900 focus:bg-white focus:outline-none focus:border-indigo-500 cursor-pointer"
                      >
                        {visibleSplitUnits.map((unit, idx) => {
                          const testCount = resolveLinkedQuizzes(unit).length;
                          return (
                            <option key={unit.id} value={unit.id}>
                              {String(idx + 1).padStart(2, '0')}. {unit.title}
                              {testCount > 0 ? ` (${testCount} ${testCount === 1 ? 'test' : 'tests'})` : ''}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  </div>
                )}

                {/* Desktop Sticky Sidebar Unit List */}
                <div className="hidden lg:block lg:col-span-4 bg-white rounded-xl border border-slate-200 overflow-hidden lg:sticky lg:top-20">
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800 truncate">
                      {activeSplitGroup || activeTypeDef.label}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500 shrink-0">
                      {visibleSplitUnits.length} {visibleSplitUnits.length === 1 ? 'Unit' : 'Units'}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100 max-h-[380px] lg:max-h-[620px] overflow-y-auto">
                    {visibleSplitUnits.map((unit, idx) => {
                      const isSelected = activeUnit?.id === unit.id;
                      const testCount = resolveLinkedQuizzes(unit).length;
                      return (
                        <button
                          key={unit.id}
                          type="button"
                          onClick={() => setSelectedUnitId(unit.id)}
                          className={`w-full px-4 py-3 text-left flex items-start gap-3 transition-colors cursor-pointer border-l-[3px] ${
                            isSelected
                              ? 'bg-indigo-50/70 border-l-indigo-600'
                              : 'bg-white border-l-transparent hover:bg-slate-50'
                          }`}
                        >
                          <span className={`text-xs font-mono font-bold mt-0.5 shrink-0 ${isSelected ? 'text-indigo-700' : 'text-slate-400'}`}>
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className={`text-[13px] leading-snug ${isSelected ? 'font-bold text-slate-900' : 'font-medium text-slate-700'}`}>
                              {unit.title}
                            </p>
                            {testCount > 0 && (
                              <span className="text-[11px] font-semibold text-indigo-600 mt-0.5 inline-block">
                                {testCount} {testCount === 1 ? 'test' : 'tests'} linked
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {activeUnit && (
                  <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 overflow-hidden">
                    <div className="px-5 sm:px-6 py-4 sm:py-5 border-b border-slate-100 bg-slate-50/50">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-100 px-2.5 py-0.5 rounded">
                          {activeUnit.examTag}
                        </span>
                        {activeUnit.externalUrl && (
                          <a
                            href={activeUnit.externalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs font-semibold text-slate-600 hover:text-indigo-700 inline-flex items-center gap-1"
                          >
                            <span>Official PDF</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                      <h2 className="text-lg font-bold text-slate-900 mt-2">{activeUnit.title}</h2>
                      {activeUnit.description && (
                        <p className="text-sm text-slate-600 leading-relaxed mt-1.5">{activeUnit.description}</p>
                      )}
                    </div>

                    <div className="p-5 sm:p-6 space-y-6">
                      {activeUnit.imageUrl && (
                        <img
                          src={activeUnit.imageUrl}
                          alt={activeUnit.title}
                          className="w-full max-h-60 object-cover rounded-lg border border-slate-200"
                        />
                      )}

                      {activeUnit.topics && activeUnit.topics.length > 0 && (
                        <div>
                          <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-3">
                            Detailed Syllabus Topics
                          </h3>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {activeUnit.topics.map((topic, i) => (
                              <div
                                key={i}
                                className="px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200/70 text-[13px] text-slate-700 flex items-start gap-2.5 leading-relaxed"
                              >
                                <span className="font-mono text-xs text-slate-400 shrink-0 mt-0.5">{i + 1}.</span>
                                <span>{topic}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="pt-4 border-t border-slate-100">
                        <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-3">
                          Practice Mock Tests {activeUnitQuizzes.length > 0 ? `(${activeUnitQuizzes.length})` : ''}
                        </h3>

                        {activeUnitQuizzes.length > 0 ? (
                          <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
                            {activeUnitQuizzes.map((qz) => renderLinkedQuizRow(qz))}
                          </div>
                        ) : (
                          <div className="px-4 py-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-3">
                            <span className="text-xs sm:text-sm text-slate-600">
                              Practice topic-wise &amp; PYQ papers from the Exam Catalog.
                            </span>
                            <button
                              type="button"
                              onClick={onBrowseAllExams}
                              className="text-xs sm:text-sm font-semibold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 shrink-0 cursor-pointer"
                            >
                              <span>Browse Exams</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Mobile / Tablet Quick Prev & Next Unit Navigation */}
                      {visibleSplitUnits.length > 1 && (() => {
                        const curIdx = visibleSplitUnits.findIndex((u) => u.id === activeUnit.id);
                        const prevUnit = curIdx > 0 ? visibleSplitUnits[curIdx - 1] : null;
                        const nextUnit = curIdx >= 0 && curIdx < visibleSplitUnits.length - 1 ? visibleSplitUnits[curIdx + 1] : null;
                        return (
                          <div className="lg:hidden pt-4 border-t border-slate-100 flex items-center justify-between gap-2">
                            <button
                              type="button"
                              disabled={!prevUnit}
                              onClick={() => prevUnit && setSelectedUnitId(prevUnit.id)}
                              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold text-slate-700 cursor-pointer truncate max-w-[48%]"
                            >
                              ← {prevUnit ? `Unit ${curIdx}` : 'First Unit'}
                            </button>
                            <span className="text-[11px] font-mono text-slate-400 shrink-0">
                              {curIdx + 1} / {visibleSplitUnits.length}
                            </span>
                            <button
                              type="button"
                              disabled={!nextUnit}
                              onClick={() => nextUnit && setSelectedUnitId(nextUnit.id)}
                              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold text-indigo-700 cursor-pointer truncate max-w-[48%]"
                            >
                              {nextUnit ? `Unit ${curIdx + 2}` : 'Last Unit'} →
                            </button>
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ==================== LAYOUT 2: CATALOGUE GRID (Books / Journals / Courses — Horizontal Compact on Mobile, 3-Col Grid on Desktop) ==================== */}
          {activeTypeDef?.layout === 'catalogue_grid' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-5">
              {activeItems.map((book) => {
                const linked = resolveLinkedQuizzes(book);
                return (
                  <article
                    key={book.id}
                    onClick={() => setDetailResource(book)}
                    className="group bg-white rounded-xl border border-slate-200 hover:border-indigo-300 hover:shadow-md transition-all flex flex-row sm:flex-col overflow-hidden cursor-pointer"
                  >
                    <div className="relative w-24 sm:w-full shrink-0 sm:h-48 bg-slate-50 border-r sm:border-r-0 sm:border-b border-slate-100 flex items-center justify-center p-2.5 sm:p-4 overflow-hidden">
                      {book.imageUrl ? (
                        <img
                          src={book.imageUrl}
                          alt={book.title}
                          loading="lazy"
                          className="h-28 sm:h-40 w-auto max-w-full object-contain rounded shadow-sm group-hover:scale-[1.03] transition-transform"
                        />
                      ) : (
                        <div className="w-full h-28 sm:w-28 sm:h-38 rounded bg-white border border-slate-200 border-l-4 border-l-indigo-600 shadow-xs p-2 sm:p-3 flex flex-col justify-between text-left">
                          <span className="text-[8px] sm:text-[9px] font-mono uppercase tracking-wider text-slate-400 truncate">
                            {activeTypeDef.label}
                          </span>
                          <p className="text-[10px] sm:text-[11px] font-bold text-slate-800 leading-snug line-clamp-3 sm:line-clamp-4">
                            {book.title}
                          </p>
                          <p className="text-[8px] sm:text-[9px] text-slate-500 truncate">
                            {book.subtitle || 'Reference'}
                          </p>
                        </div>
                      )}

                      {book.isFeatured && (
                        <span className="hidden sm:inline-block absolute top-2.5 right-2.5 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
                          Recommended
                        </span>
                      )}
                    </div>

                    <div className="flex-1 flex flex-col min-w-0">
                      <div className="p-3 sm:p-5 flex-1 flex flex-col gap-1 sm:gap-2">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-[10px] sm:text-[11px] font-semibold text-indigo-700 truncate">{book.examTag}</span>
                          {book.isFeatured && (
                            <span className="sm:hidden px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[9px] font-bold shrink-0">
                              Top Pick
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm sm:text-base font-bold text-slate-900 group-hover:text-indigo-700 transition-colors leading-snug line-clamp-2">
                          {book.title}
                        </h3>
                        {book.subtitle && (
                          <p className="text-[11px] sm:text-xs font-medium text-slate-500 truncate">by {book.subtitle}</p>
                        )}
                        {book.description && (
                          <p className="text-xs sm:text-[13px] text-slate-600 leading-relaxed line-clamp-2 sm:line-clamp-3 pt-0.5">
                            {book.description}
                          </p>
                        )}
                      </div>

                      <div
                        className="px-3 sm:px-5 py-2 sm:py-3 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between gap-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {linked.length === 1 ? (
                          <ExamCountdownAction
                            quiz={linked[0]}
                            quizAttempts={getQuizAttempts(linked[0].id)}
                            compact
                            currentUser={currentUser}
                            onStartExam={handleStartLinkedQuiz}
                            onViewHistory={() => onViewHistory?.()}
                            onRequireAuth={onRequireAuth}
                          />
                        ) : linked.length > 1 ? (
                          <button
                            type="button"
                            onClick={() => setDetailResource(book)}
                            className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] sm:text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Play className="w-3 h-3 fill-white" />
                            <span>{linked.length} Tests</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setDetailResource(book)}
                            className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span>View Details</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )}

                        {book.externalUrl && (
                          <a
                            href={book.externalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-slate-300 text-slate-700 text-[11px] sm:text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                          >
                            <span>Open</span>
                            <ExternalLink className="w-3 h-3 text-slate-400" />
                          </a>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* ==================== LAYOUT 3: FULL-WIDTH CARDS (Notes, Guides, Articles) ==================== */}
          {activeTypeDef?.layout === 'full_cards' && (
            <div className="space-y-3.5 sm:space-y-5 w-full">
              {activeItems.map((item) => {
                const linked = resolveLinkedQuizzes(item);
                const Icon = getIconForLayout(activeTypeDef.layout, item.resourceType);
                return (
                  <article
                    key={item.id}
                    className="bg-white rounded-xl sm:rounded-2xl border border-slate-200/90 p-4 sm:p-7 space-y-3.5 sm:space-y-5 shadow-2xs w-full"
                  >
                    <div className="flex items-start gap-3 sm:gap-5">
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.title}
                          loading="lazy"
                          className="w-16 h-20 sm:w-24 sm:h-28 rounded-lg object-cover border border-slate-200 shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-lg sm:rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0 mt-0.5">
                          <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
                        </div>
                      )}

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] sm:text-xs">
                          <span className="font-semibold text-indigo-700">{item.examTag}</span>
                          <span className="text-slate-300">•</span>
                          <span className="text-slate-500">{activeTypeDef.label}</span>
                        </div>
                        <h3 className="text-base sm:text-xl font-bold text-slate-900 leading-snug">
                          {item.title}
                        </h3>
                        {item.subtitle && (
                          <p className="text-xs sm:text-sm text-slate-500 font-medium">{item.subtitle}</p>
                        )}
                      </div>
                    </div>

                    {item.description && (
                      <p className="text-[13px] sm:text-sm text-slate-600 leading-[1.65] sm:leading-[1.75]">{item.description}</p>
                    )}

                    {item.topics && item.topics.length > 0 && (
                      <div className="pt-3 sm:pt-4 border-t border-slate-100 space-y-2">
                        <p className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-400">
                          Key Highlights / Topics
                        </p>
                        <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-1.5 sm:gap-y-2 text-[13px] sm:text-sm text-slate-700 leading-relaxed">
                          {item.topics.map((t, i) => (
                            <li key={i} className="flex items-start gap-2">
                              <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 mt-2 shrink-0" />
                              <span>{t}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="pt-3 sm:pt-4 border-t border-slate-100 flex flex-wrap items-center gap-2.5 sm:gap-3">
                      {item.externalUrl && (
                        <a
                          href={item.externalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3.5 sm:px-4 py-1.5 sm:py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5"
                        >
                          <span>Open Material</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                      {linked.length === 1 ? (
                        <ExamCountdownAction
                          quiz={linked[0]}
                          quizAttempts={getQuizAttempts(linked[0].id)}
                          compact
                          currentUser={currentUser}
                          onStartExam={handleStartLinkedQuiz}
                          onViewHistory={() => onViewHistory?.()}
                          onRequireAuth={onRequireAuth}
                        />
                      ) : linked.length > 1 ? (
                        <button
                          type="button"
                          onClick={() => setDetailResource(item)}
                          className="px-3.5 sm:px-4 py-1.5 sm:py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5 fill-white" />
                          <span>{linked.length} Practice Tests</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={onBrowseAllExams}
                          className="text-xs sm:text-sm font-semibold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <span>Browse Mock Tests</span>
                          <ArrowRight className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* ==================== LAYOUT 4: ACCORDION Q&A (FAQs / Glossaries) ==================== */}
          {activeTypeDef?.layout === 'accordion' && (
            <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-200 overflow-hidden">
              {activeItems.map((faq) => {
                const isOpen = openFaqId === faq.id;
                return (
                  <div key={faq.id}>
                    <button
                      type="button"
                      onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                      className="w-full px-4 sm:px-5 py-3 sm:py-4 text-left flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        {faq.examTag && (
                          <span className="text-[10px] font-semibold text-indigo-600 uppercase tracking-wide block mb-0.5">
                            {faq.examTag}
                          </span>
                        )}
                        <span className="text-[13px] sm:text-sm font-semibold text-slate-900 leading-snug">{faq.title}</span>
                      </div>
                      {isOpen ? (
                        <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                    </button>
                    {isOpen && (
                      <div className="px-4 sm:px-5 pb-3.5 sm:pb-4 text-[13px] sm:text-sm text-slate-600 leading-[1.65] sm:leading-[1.7]">{faq.description}</div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* ==================== LAYOUT 5: COMPACT LIST / DIRECTORY (PYQ PDFs, Job Alerts, Portals) ==================== */}
          {activeTypeDef?.layout === 'compact_list' && (
            <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
              {activeItems.map((item, idx) => {
                const linked = resolveLinkedQuizzes(item);
                const hasMoreDetails = Boolean(item.description || (item.topics && item.topics.length > 0));
                return (
                  <div
                    key={item.id}
                    className="px-3.5 sm:px-5 py-3 sm:py-3.5 hover:bg-slate-50/70 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3"
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <span className="text-xs font-mono font-semibold text-slate-400 pt-0.5 shrink-0 w-6">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setDetailResource(item)}
                            className="text-sm font-semibold text-slate-900 hover:text-indigo-700 text-left leading-snug cursor-pointer"
                          >
                            {item.title}
                          </button>
                          {item.examTag && (
                            <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-semibold whitespace-nowrap">
                              {item.examTag}
                            </span>
                          )}
                          {item.isFeatured && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-semibold whitespace-nowrap">
                              Featured
                            </span>
                          )}
                        </div>
                        {(item.subtitle || item.description) && (
                          <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">
                            {item.subtitle ? item.subtitle : item.description}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 pl-9 sm:pl-0">
                      {linked.length === 1 ? (
                        <ExamCountdownAction
                          quiz={linked[0]}
                          quizAttempts={getQuizAttempts(linked[0].id)}
                          compact
                          currentUser={currentUser}
                          onStartExam={handleStartLinkedQuiz}
                          onViewHistory={() => onViewHistory?.()}
                          onRequireAuth={onRequireAuth}
                        />
                      ) : linked.length > 1 ? (
                        <button
                          type="button"
                          onClick={() => setDetailResource(item)}
                          className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <Play className="w-3 h-3 fill-white" />
                          <span>{linked.length} Tests</span>
                        </button>
                      ) : null}
                      {item.externalUrl && (
                        <a
                          href={item.externalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          <span>Open</span>
                          <ExternalLink className="w-3 h-3 text-slate-400" />
                        </a>
                      )}
                      {!item.externalUrl && hasMoreDetails && (
                        <button
                          type="button"
                          onClick={() => setDetailResource(item)}
                          className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-slate-300 text-slate-700 text-xs font-semibold whitespace-nowrap cursor-pointer"
                        >
                          Details
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* ==================== LAYOUT 6: VIDEO / MEDIA GRID (2-Col 16:9 Lectures & Playlists) ==================== */}
          {activeTypeDef?.layout === 'media_grid' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-5">
              {activeItems.map((item) => {
                const linked = resolveLinkedQuizzes(item);
                const thumbUrl = item.imageUrl || getYouTubeThumbnail(item.externalUrl);
                return (
                  <article
                    key={item.id}
                    onClick={() => setDetailResource(item)}
                    className="group bg-white rounded-xl border border-slate-200 hover:border-indigo-300 hover:shadow-md transition-all overflow-hidden flex flex-col cursor-pointer"
                  >
                    <div className="relative aspect-video bg-slate-100 border-b border-slate-100 overflow-hidden flex items-center justify-center">
                      {thumbUrl ? (
                        <>
                          <img
                            src={thumbUrl}
                            alt={item.title}
                            loading="lazy"
                            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform"
                          />
                          {item.externalUrl && (
                            <div className="absolute inset-0 bg-slate-900/15 group-hover:bg-slate-900/25 transition-colors flex items-center justify-center">
                              <div className="w-12 h-12 rounded-full bg-white/95 shadow-md flex items-center justify-center text-indigo-600 group-hover:scale-105 transition-transform">
                                <Play className="w-5 h-5 fill-indigo-600 ml-0.5" />
                              </div>
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="flex flex-col items-center justify-center gap-2 text-slate-400 p-4 text-center">
                          <div className="w-12 h-12 rounded-full bg-white border border-slate-200 shadow-xs flex items-center justify-center text-indigo-600 group-hover:scale-105 transition-transform">
                            <Play className="w-5 h-5 fill-indigo-600 ml-0.5" />
                          </div>
                          <span className="text-[11px] font-semibold text-slate-500">
                            {item.subtitle || activeTypeDef.label}
                          </span>
                        </div>
                      )}

                      {item.isFeatured && (
                        <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
                          Recommended
                        </span>
                      )}
                    </div>

                    <div className="p-3.5 sm:p-5 flex-1 flex flex-col gap-1 sm:gap-1.5">
                      <span className="text-[11px] font-semibold text-indigo-700">{item.examTag}</span>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900 group-hover:text-indigo-700 transition-colors leading-snug line-clamp-2">
                        {item.title}
                      </h3>
                      {item.subtitle && (
                        <p className="text-xs font-medium text-slate-500">{item.subtitle}</p>
                      )}
                      {item.description && (
                        <p className="text-xs sm:text-[13px] text-slate-600 leading-relaxed line-clamp-2 pt-0.5">
                          {item.description}
                        </p>
                      )}
                    </div>

                    <div
                      className="px-3.5 sm:px-5 py-2.5 sm:py-3 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {item.externalUrl ? (
                        <a
                          href={item.externalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <Play className="w-3 h-3 fill-white" />
                          <span>Watch / Open</span>
                          <ExternalLink className="w-3 h-3 text-slate-300" />
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setDetailResource(item)}
                          className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>View Details</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {linked.length === 1 ? (
                        <ExamCountdownAction
                          quiz={linked[0]}
                          quizAttempts={getQuizAttempts(linked[0].id)}
                          compact
                          currentUser={currentUser}
                          onStartExam={handleStartLinkedQuiz}
                          onViewHistory={() => onViewHistory?.()}
                          onRequireAuth={onRequireAuth}
                        />
                      ) : linked.length > 1 ? (
                        <button
                          type="button"
                          onClick={() => setDetailResource(item)}
                          className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Play className="w-3 h-3 fill-white" />
                          <span>{linked.length} Tests</span>
                        </button>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* ==================== LAYOUT 7: TIMELINE / ROADMAP (Study Plans, Prep Phases, Exam Dates) ==================== */}
          {activeTypeDef?.layout === 'timeline' && (
            <div className="space-y-3.5 sm:space-y-5">
              {timelineGroups.length > 1 && (
                <>
                  {/* Mobile compact Timeline selector (never cut off) */}
                  <div className="sm:hidden bg-white rounded-xl border border-slate-200 p-3 shadow-2xs">
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      Select Roadmap ({timelineGroups.length})
                    </label>
                    <select
                      value={activeTimelineGroup}
                      onChange={(e) => setSelectedTimelineGroup(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-indigo-50/70 border border-indigo-200 text-xs font-bold text-indigo-900 focus:bg-white focus:outline-none focus:border-indigo-500 cursor-pointer"
                    >
                      {timelineGroups.map((g) => (
                        <option key={g.name} value={g.name}>
                          {g.name} ({g.count} steps)
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Desktop & Tablet Timeline Switcher Pills */}
                  <div className="hidden sm:flex flex-wrap items-center gap-2">
                  {timelineGroups.slice(0, 3).map((g) => {
                    const isActiveGroup = activeTimelineGroup === g.name;
                    return (
                      <button
                        key={g.name}
                        type="button"
                        onClick={() => setSelectedTimelineGroup(g.name)}
                        className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-semibold border whitespace-nowrap shrink-0 transition-colors cursor-pointer flex items-center gap-2 ${
                          isActiveGroup
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <span>{g.name}</span>
                        <span className={`text-[11px] font-mono px-1.5 py-0.5 rounded ${isActiveGroup ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'}`}>
                          {g.count}
                        </span>
                      </button>
                    );
                  })}

                  {timelineGroups.length > 3 && (
                    <select
                      value={timelineGroups.slice(3).some((g) => g.name === activeTimelineGroup) ? activeTimelineGroup : ''}
                      onChange={(e) => {
                        if (e.target.value) setSelectedTimelineGroup(e.target.value);
                      }}
                      className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold border cursor-pointer transition-colors ${
                        timelineGroups.slice(3).some((g) => g.name === activeTimelineGroup)
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <option value="" className="bg-white text-slate-700">
                        More Timelines (+{timelineGroups.length - 3})…
                      </option>
                      {timelineGroups.slice(3).map((g) => (
                        <option key={g.name} value={g.name} className="bg-white text-slate-800">
                          {g.name} ({g.count} steps)
                        </option>
                      ))}
                    </select>
                  )}
                  </div>
                </>
              )}

              <div className="relative pl-7 sm:pl-10 space-y-3.5 sm:space-y-5">
                <div className="absolute left-3 sm:left-4 top-3 bottom-3 w-px bg-slate-200" />
                {visibleTimelineSteps.map((step, idx) => {
                const linked = resolveLinkedQuizzes(step);
                return (
                  <div key={step.id} className="relative">
                    <div className="absolute -left-7 sm:-left-10 top-3.5 sm:top-4 w-6 h-6 sm:w-8 sm:h-8 rounded-full bg-white border-2 border-indigo-600 text-indigo-700 text-[10px] sm:text-[11px] font-mono font-bold flex items-center justify-center shadow-2xs">
                      {String(idx + 1).padStart(2, '0')}
                    </div>

                    <article className="bg-white rounded-xl border border-slate-200 p-3.5 sm:p-5 space-y-2.5 sm:space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-semibold text-indigo-700">{step.examTag}</span>
                          {step.subtitle && (
                            <>
                              <span className="text-slate-300">•</span>
                              <span className="font-semibold text-slate-600">{step.subtitle}</span>
                            </>
                          )}
                        </div>
                        {step.isFeatured && (
                          <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
                            Key Milestone
                          </span>
                        )}
                      </div>

                      <div>
                        <h3 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">
                          {step.title}
                        </h3>
                        {step.description && (
                          <p className="text-sm text-slate-600 leading-relaxed mt-1">
                            {step.description}
                          </p>
                        )}
                      </div>

                      {step.topics && step.topics.length > 0 && (
                        <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5 pt-3 border-t border-slate-100 text-[13px] text-slate-700">
                          {step.topics.map((t, i) => (
                            <li key={i} className="flex items-start gap-2">
                              <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 mt-2 shrink-0" />
                              <span>{t}</span>
                            </li>
                          ))}
                        </ul>
                      )}

                      {(step.externalUrl || linked.length > 0) && (
                        <div className="pt-2.5 sm:pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
                          {linked.length === 1 ? (
                            <ExamCountdownAction
                              quiz={linked[0]}
                              quizAttempts={getQuizAttempts(linked[0].id)}
                              compact
                              currentUser={currentUser}
                              onStartExam={handleStartLinkedQuiz}
                              onViewHistory={() => onViewHistory?.()}
                              onRequireAuth={onRequireAuth}
                            />
                          ) : linked.length > 1 ? (
                            <button
                              type="button"
                              onClick={() => setDetailResource(step)}
                              className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Play className="w-3 h-3 fill-white" />
                              <span>{linked.length} Practice Tests</span>
                            </button>
                          ) : null}
                          {step.externalUrl && (
                            <a
                              href={step.externalUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-slate-300 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
                            >
                              <span>Open Guide</span>
                              <ExternalLink className="w-3 h-3 text-slate-400" />
                            </a>
                          )}
                        </div>
                      )}
                    </article>
                  </div>
                );
              })}
              </div>
            </div>
          )}

          {/* ==================== LAYOUT 8: QUICK-REVISION / CHEAT SHEET GRID (2-Col Acronyms, Laws, Formulas) ==================== */}
          {activeTypeDef?.layout === 'revision_grid' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
              {activeItems.map((card) => {
                const linked = resolveLinkedQuizzes(card);
                return (
                  <article
                    key={card.id}
                    className="bg-white rounded-xl border border-slate-200 p-3.5 sm:p-5 flex flex-col gap-2.5 sm:gap-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[11px] font-semibold text-indigo-700">{card.examTag}</span>
                        <h3 className="text-[15px] font-bold text-slate-900 leading-snug mt-0.5">
                          {card.title}
                        </h3>
                        {card.subtitle && (
                          <p className="text-xs font-medium text-slate-500 mt-0.5">{card.subtitle}</p>
                        )}
                      </div>
                      {card.isFeatured && (
                        <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold shrink-0">
                          Must Know
                        </span>
                      )}
                    </div>

                    {card.description && (
                      <p className="text-[13px] text-slate-600 leading-relaxed">{card.description}</p>
                    )}

                    {card.topics && card.topics.length > 0 && (
                      <ul className="space-y-1.5 pt-2.5 border-t border-slate-100 text-[13px] text-slate-700">
                        {card.topics.map((t, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span className="font-mono text-[11px] text-slate-400 mt-0.5 shrink-0">{i + 1}.</span>
                            <span>{t}</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    {(card.externalUrl || linked.length > 0) && (
                      <div className="mt-auto pt-2.5 sm:pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                        {linked.length === 1 ? (
                          <ExamCountdownAction
                            quiz={linked[0]}
                            quizAttempts={getQuizAttempts(linked[0].id)}
                            compact
                            currentUser={currentUser}
                            onStartExam={handleStartLinkedQuiz}
                            onViewHistory={() => onViewHistory?.()}
                            onRequireAuth={onRequireAuth}
                          />
                        ) : linked.length > 1 ? (
                          <button
                            type="button"
                            onClick={() => setDetailResource(card)}
                            className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Play className="w-3 h-3 fill-white" />
                            <span>{linked.length} Tests</span>
                          </button>
                        ) : (
                          <span />
                        )}
                        {card.externalUrl && (
                          <a
                            href={card.externalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs font-semibold text-slate-600 hover:text-indigo-700 inline-flex items-center gap-1"
                          >
                            <span>Reference</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Resource Catalogue Detail Modal */}
      {detailResource && (
        <div
          className="fixed inset-0 z-[70] bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setDetailResource(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-indigo-700">{detailResource.examTag}</span>
              <button
                type="button"
                onClick={() => setDetailResource(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-6 overflow-y-auto space-y-4 sm:space-y-5">
              {(() => {
                const detailLayout =
                  resourceTypes.find((t) => t.slug === detailResource.resourceType)?.layout || activeTypeDef?.layout;
                const isMediaDetail = detailLayout === 'media_grid';
                const detailThumb =
                  detailResource.imageUrl || (isMediaDetail ? getYouTubeThumbnail(detailResource.externalUrl) : null);

                if (isMediaDetail) {
                  return (
                    <div className="space-y-3">
                      {detailThumb && (
                        <img
                          src={detailThumb}
                          alt={detailResource.title}
                          className="w-full aspect-video rounded-xl object-cover border border-slate-200 bg-slate-100 shadow-xs"
                        />
                      )}
                      <div className="space-y-1.5">
                        <h2 className="text-base sm:text-xl font-bold text-slate-900 leading-snug">
                          {detailResource.title}
                        </h2>
                        {detailResource.subtitle && (
                          <p className="text-xs sm:text-sm font-medium text-slate-500">{detailResource.subtitle}</p>
                        )}
                        {detailResource.description && (
                          <p className="text-[13px] sm:text-sm text-slate-600 leading-[1.7] pt-0.5">{detailResource.description}</p>
                        )}
                      </div>
                    </div>
                  );
                }

                return (
                  <div className="space-y-3">
                    <div className="flex flex-row gap-3.5 sm:gap-5 items-start">
                      {detailThumb && (
                        <img
                          src={detailThumb}
                          alt={detailResource.title}
                          className="w-20 h-28 sm:w-28 sm:h-38 rounded-lg object-cover border border-slate-200 shrink-0 bg-slate-50 shadow-xs"
                        />
                      )}
                      <div className="space-y-1 min-w-0 flex-1">
                        <h2 className="text-base sm:text-xl font-bold text-slate-900 leading-snug">
                          {detailResource.title}
                        </h2>
                        {detailResource.subtitle && (
                          <p className="text-xs sm:text-sm font-medium text-slate-500">{detailResource.subtitle}</p>
                        )}
                        {detailResource.description && (
                          <p className="hidden sm:block text-sm text-slate-600 leading-[1.7] pt-1">
                            {detailResource.description}
                          </p>
                        )}
                      </div>
                    </div>
                    {detailResource.description && (
                      <p className="sm:hidden text-[13px] text-slate-600 leading-[1.65]">
                        {detailResource.description}
                      </p>
                    )}
                  </div>
                );
              })()}

              {detailResource.topics && detailResource.topics.length > 0 && (
                <div className="pt-4 border-t border-slate-100 space-y-2">
                  <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider">Key Coverage</h3>
                  <ul className="space-y-1.5 text-sm text-slate-700">
                    {detailResource.topics.map((t, i) => (
                      <li key={i} className="flex items-start gap-2.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 mt-2 shrink-0" />
                        <span>{t}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="pt-4 border-t border-slate-100 space-y-2.5">
                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                  {detailQuizzes.length > 0 ? `Linked Practice Tests (${detailQuizzes.length})` : 'Practice on Evalnium'}
                </h3>
                {detailQuizzes.length > 0 ? (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {detailQuizzes.map((qz) => renderLinkedQuizRow(qz))}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setDetailResource(null);
                      onBrowseAllExams();
                    }}
                    className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>Browse Exam Catalog</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
              {detailResource.externalUrl ? (
                <a
                  href={detailResource.externalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5"
                >
                  <span>
                    {activeTypeDef?.layout === 'media_grid'
                      ? 'Watch Video'
                      : activeTypeDef?.layout === 'compact_list'
                      ? 'Download / Open Link'
                      : 'Open External Resource'}
                  </span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => setDetailResource(null)}
                className="px-4 py-2 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs sm:text-sm font-semibold hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
