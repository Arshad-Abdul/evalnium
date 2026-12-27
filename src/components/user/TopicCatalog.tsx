import React, { useEffect, useMemo, useRef, useState, lazy, Suspense } from 'react';
import type { Quiz, QuizAttemptResult } from '../../types/quiz';
import {
  type CatalogDisplaySettings,
  DEFAULT_CATALOG_DISPLAY_SETTINGS,
} from '../../types/catalogSettings';
import { Search, BookOpen, Clock, Play, History, X, Lock, Award, AlertCircle, LayoutGrid, List, Calendar, Share2, Check, ArrowLeft, FolderOpen, ChevronRight, ChevronDown, Radio } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { HeroBannerCarousel } from '../home/HeroBannerCarousel';
import { CatalogAdCard } from './CatalogAdCard';
import { DailyQuestionCard } from './DailyQuestionCard';
import { TopicQuizGenerator } from './TopicQuizGenerator';
import { UpcomingLiveTestsStrip } from './ExamCountdownAndUpcomingBar';
import { MobileCollapsibleSection } from '../common/MobileCollapsibleSection';
import { SubjectFilterBar } from '../common/SubjectFilterBar';
import { ExamCountdownBadge, ExamCountdownAction } from '../common/ExamCountdownBadge';
import { SmartQuizBadge } from '../common/SmartQuizBadge';
import { getQuizCardAccent, getQuizTypeDescriptor } from '../../utils/badgeHelper';
import { parseISTDateMs } from '../../utils/countdown';

const CertificateModal = lazy(() => import('./CertificateModal').then(m => ({ default: m.CertificateModal })));

function formatContestScheduleWindow(startIso: string, endIso?: string, isLiveContest = false): string {
  const startMs = parseISTDateMs(startIso);
  const startDate = new Date(isNaN(startMs) ? startIso : startMs);
  const dateTimeOpts: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  };
  const startStr = startDate.toLocaleDateString('en-IN', dateTimeOpts);
  if (!isLiveContest || !endIso) return startStr;

  const endMs = parseISTDateMs(endIso);
  const endDate = new Date(isNaN(endMs) ? endIso : endMs);
  const istDayOpts: Intl.DateTimeFormatOptions = { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Kolkata' };
  const sameDay = startDate.toLocaleDateString('en-CA', istDayOpts) === endDate.toLocaleDateString('en-CA', istDayOpts);

  const endStr = sameDay
    ? endDate.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })
    : endDate.toLocaleDateString('en-IN', dateTimeOpts);

  return `${startStr} – ${endStr}`;
}

function formatShortAge(ms: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 3600) return `${Math.max(1, Math.floor(diffSec / 60))}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  const days = Math.floor(diffSec / 86400);
  if (days === 1) return '1d ago';
  if (days < 30) return `${days}d ago`;
  return new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

interface TopicCatalogProps {
  quizzes: Quiz[];
  attemptsHistory: QuizAttemptResult[];
  isLoading?: boolean;
  catalogDisplaySettings?: CatalogDisplaySettings;
  onSelectQuiz: (quiz: Quiz) => void;
  onRequireAuth?: () => void;
  onOpenPyqHub?: () => void;
}

const normalizeTopic = (value?: string) => (value || '').replace(/\s+/g, ' ').trim();
const resolveCatalogCategory = (q: Quiz): string => {
  const explicit = (q.category || '').replace(/\s+/g, ' ').trim();
  if (explicit && explicit.toLowerCase() !== 'general' && explicit.toLowerCase() !== 'auto') {
    return explicit;
  }
  const title = (q.title || '').toLowerCase();
  if (q.quizType === 'live_contest') return 'Live Contest';
  if (q.quizType === 'scheduled_unlock' || /daily\s*quiz|\bday[\s-]*\d+/i.test(title)) return 'Daily Quiz';
  if (/\bpyq\b|previous\s*year|solved\s*paper|\b20\d\d\s*pyq\b/i.test(title)) return 'PYQ Archive';
  return 'Topic & Practice Tests';
};

export const TopicCatalog: React.FC<TopicCatalogProps> = ({
  quizzes,
  attemptsHistory,
  isLoading = false,
  catalogDisplaySettings,
  onSelectQuiz,
  onRequireAuth,
  onOpenPyqHub,
}) => {
  const displaySettings = catalogDisplaySettings || DEFAULT_CATALOG_DISPLAY_SETTINGS;
  const { currentUser } = useAuth();
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [selectedTopic, setSelectedTopic] = useState<string>('All');
  const [selectedDifficulty, setSelectedDifficulty] = useState<string>('All');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(() => {
    if (typeof window !== 'undefined' && window.history.state?.catalogFolder) {
      return window.history.state.catalogFolder;
    }
    return null;
  });

  const foldersScrollYRef = useRef<number>(0);

  useEffect(() => {
    const handlePopState = (e: PopStateEvent) => {
      const folder = e.state?.catalogFolder ?? null;
      setSelectedCategory((prev) => {
        if (prev && !folder) {
          const restoreY = foldersScrollYRef.current;
          window.requestAnimationFrame(() => {
            window.scrollTo({ top: restoreY, left: 0, behavior: 'instant' as ScrollBehavior });
          });
        } else if (!prev && folder) {
          window.requestAnimationFrame(() => {
            window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
          });
        }
        return folder;
      });
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const openCategoryFolder = (folderName: string | null) => {
    if (folderName === null) {
      if (typeof window !== 'undefined' && window.history.state?.catalogFolder) {
        window.history.back();
      } else {
        setSelectedCategory(null);
        const restoreY = foldersScrollYRef.current;
        window.requestAnimationFrame(() => {
          window.scrollTo({ top: restoreY, left: 0, behavior: 'instant' as ScrollBehavior });
        });
      }
      return;
    }
    foldersScrollYRef.current = window.scrollY;
    setSelectedCategory(folderName);
    if (typeof window !== 'undefined' && window.history.state?.catalogFolder !== folderName) {
      window.history.pushState({ ...(window.history.state || {}), catalogFolder: folderName }, '', window.location.href);
    }
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
    });
  };
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [showHistoryModal, setShowHistoryModal] = useState<boolean>(false);
  const [selectedCertAttempt, setSelectedCertAttempt] = useState<QuizAttemptResult | null>(null);
  const [copiedQuizId, setCopiedQuizId] = useState<string | null>(null);

  const handleCopyQuizLink = (e: React.MouseEvent, quiz: Quiz) => {
    e.stopPropagation();
    const slugOrId = quiz.slug || quiz.id;
    const url = `${window.location.origin}/exam/${encodeURIComponent(slugOrId)}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(() => {
        setCopiedQuizId(quiz.id);
        setTimeout(() => setCopiedQuizId(null), 2500);
      }).catch(() => fallbackCopy(url, quiz.id));
    } else {
      fallbackCopy(url, quiz.id);
    }
  };

  const fallbackCopy = (text: string, quizId: string) => {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopiedQuizId(quizId);
      setTimeout(() => setCopiedQuizId(null), 2500);
    } catch { }
  };

  const handleStartExamAttempt = (quiz: Quiz) => {
    if (!currentUser) {
      onRequireAuth?.();
      return;
    }
    onSelectQuiz(quiz);
  };

  const renderQuizAction = (quiz: Quiz, quizAttempts: QuizAttemptResult[], compact = false) => {
    return (
      <ExamCountdownAction
        quiz={quiz}
        quizAttempts={quizAttempts}
        compact={compact}
        currentUser={currentUser}
        onStartExam={handleStartExamAttempt}
        onViewHistory={() => setShowHistoryModal(true)}
        onRequireAuth={onRequireAuth}
      />
    );
  };

  const myAttempts = useMemo(() => attemptsHistory.filter(attempt => {
    if (!currentUser) return false;
    if (currentUser.email && attempt.candidateEmail) {
      return attempt.candidateEmail.toLowerCase().trim() === currentUser.email.toLowerCase().trim();
    }
    return Boolean(currentUser.name && attempt.candidateName.trim().toLowerCase() === currentUser.name.trim().toLowerCase());
  }), [attemptsHistory, currentUser]);

  // Coarse (1-minute) clock so time-based memoized values (publishAt / 48h "new" /
  // live-contest windows) still refresh on later renders without recomputing per keystroke.
  const minuteBucket = Math.floor(Date.now() / 60000);

  const getCategoryMeta = (catName: string) => {
    const lower = catName.toLowerCase();
    if (lower.includes('contest')) {
      return {
        description: 'Strict timed competitions with single-attempt leaderboard ranking.',
        accentClass: 'border-l-amber-500',
        badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    }
    if (lower.includes('daily')) {
      return {
        description: 'Scheduled daily practice series with live unlock countdowns.',
        accentClass: 'border-l-indigo-600',
        badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
      };
    }
    if (lower.includes('pyq') || lower.includes('previous') || lower.includes('past')) {
      return {
        description: 'Previous year solved question papers for exam pattern mastery.',
        accentClass: 'border-l-emerald-600',
        badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      };
    }
    return {
      description: 'Self-paced mock tests and topic-wise practice assessments.',
      accentClass: 'border-l-slate-700',
      badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    };
  };

  const publishedQuizzes = useMemo(() => quizzes.filter(q => {
    if (!q.isPublished) return false;
    if (q.publishAt) {
      const pubMs = parseISTDateMs(q.publishAt);
      if (!isNaN(pubMs) && pubMs > 0 && Date.now() < pubMs) return false;
    }
    if (q.allowedEmails && q.allowedEmails.length > 0) {
      if (!currentUser || !currentUser.email) return false;
      const lowerEmails = q.allowedEmails.map(e => e.toLowerCase());
      if (!lowerEmails.includes(currentUser.email.toLowerCase())) {
        return false;
      }
    }
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [quizzes, currentUser, minuteBucket]);

  const categoryMap = useMemo(() => publishedQuizzes.reduce<Record<string, Quiz[]>>((acc, q) => {
    const cat = resolveCatalogCategory(q);
    if (!acc[cat]) acc[cat] = [];
    acc[cat].push(q);
    return acc;
  }, {}), [publishedQuizzes]);

  const attemptedQuizIds = useMemo(() => new Set(myAttempts.map((a) => a.quizId)), [myAttempts]);
  const nowMs = Date.now();

  const categoryFolders = useMemo(() => {
    const folderNewWindowMs = Math.max(1, displaySettings.folderNewHours) * 60 * 60 * 1000;
    const defaultOrder = ['Live Contest', 'Daily Quiz', 'PYQ Archive', 'Full Mock Test', 'Topic & Practice Tests'];
    const customOrder = Array.isArray(displaySettings.folderOrder) && displaySettings.folderOrder.length > 0
      ? displaySettings.folderOrder
      : defaultOrder;
    const preferredOrder = Array.from(new Set([...customOrder, ...defaultOrder]));
    const folderNowMs = Date.now();
    return Object.entries(categoryMap)
      .sort(([a], [b]) => {
        const ia = preferredOrder.indexOf(a);
        const ib = preferredOrder.indexOf(b);
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return a.localeCompare(b);
      })
      .map(([name, items]) => {
        let newCount = 0;
        let hasLiveContest = false;
        let latestQuiz: Quiz | null = null;
        let latestMs = 0;

        for (const item of items) {
          const refMs = item.publishAt
            ? parseISTDateMs(item.publishAt)
            : (item.createdAt ? new Date(item.createdAt).getTime() : 0);
          if (!isNaN(refMs) && refMs > 0) {
            if (folderNowMs >= refMs && folderNowMs - refMs <= folderNewWindowMs) {
              newCount++;
            }
            if (refMs > latestMs) {
              latestMs = refMs;
              latestQuiz = item;
            }
          }
          if (item.quizType === 'live_contest' && item.scheduledStartDateTime && item.scheduledEndDateTime) {
            const sMs = parseISTDateMs(item.scheduledStartDateTime);
            const eMs = parseISTDateMs(item.scheduledEndDateTime);
            if (!isNaN(sMs) && !isNaN(eMs) && folderNowMs >= sMs && folderNowMs < eMs) {
              hasLiveContest = true;
            }
          }
        }

        const unattemptedCount = currentUser
          ? items.filter((item) => !attemptedQuizIds.has(item.id)).length
          : null;

        return {
          name,
          count: items.length,
          items,
          newCount,
          hasLiveContest,
          unattemptedCount,
          latestQuiz,
          latestMs,
        };
      });
      // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryMap, attemptedQuizIds, currentUser, minuteBucket, displaySettings.folderNewHours]);

  // Live & Upcoming Contests (within admin-configured upcomingHoursWindow)
  const liveAndUpcomingContests = useMemo(() => {
    if (!displaySettings.showLiveContestsStrip) return [];
    const now = Date.now();
    const lookaheadMs = Math.max(1, displaySettings.upcomingHoursWindow) * 60 * 60 * 1000;
    const list: Array<{ quiz: Quiz; isLive: boolean; startMs: number }> = [];

    for (const q of publishedQuizzes) {
      if (q.quizType !== 'live_contest' && q.quizType !== 'scheduled_unlock') continue;
      if (!q.scheduledStartDateTime) continue;
      const startMs = parseISTDateMs(q.scheduledStartDateTime);
      if (isNaN(startMs)) continue;
      const endMs = q.scheduledEndDateTime ? parseISTDateMs(q.scheduledEndDateTime) : 0;

      const isLive =
        q.quizType === 'live_contest'
          ? now >= startMs && (!endMs || isNaN(endMs) || now < endMs)
          : false;
      const isUpcoming = startMs > now && startMs - now <= lookaheadMs;

      if (isLive || isUpcoming) {
        list.push({ quiz: q, isLive, startMs });
      }
    }

    list.sort((a, b) => {
      if (a.isLive !== b.isLive) return a.isLive ? -1 : 1;
      return a.startMs - b.startMs;
    });
    return list.slice(0, 4);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publishedQuizzes, minuteBucket, displaySettings.showLiveContestsStrip, displaySettings.upcomingHoursWindow]);

  // Recently Added Tests (within admin-configured recentDaysWindow, excluding items already in Live strip)
  const recentlyAddedQuizzes = useMemo(() => {
    if (!displaySettings.showRecentQuizzesStrip) return [];
    const now = Date.now();
    const lookbackMs = Math.max(1, displaySettings.recentDaysWindow) * 24 * 60 * 60 * 1000;
    const liveIds = new Set(liveAndUpcomingContests.map((item) => item.quiz.id));

    return publishedQuizzes
      .map((q) => {
        const refMs = q.publishAt
          ? parseISTDateMs(q.publishAt)
          : (q.createdAt ? new Date(q.createdAt).getTime() : 0);
        return { quiz: q, refMs };
      })
      .filter(({ quiz, refMs }) => {
        if (liveIds.has(quiz.id)) return false;
        if (!refMs || isNaN(refMs)) return false;
        return now >= refMs && now - refMs <= lookbackMs;
      })
      .sort((a, b) => b.refMs - a.refMs)
      .slice(0, Math.max(2, displaySettings.recentMaxItems));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    publishedQuizzes,
    liveAndUpcomingContests,
    minuteBucket,
    displaySettings.showRecentQuizzesStrip,
    displaySettings.recentDaysWindow,
    displaySettings.recentMaxItems,
  ]);

  const isSearching = searchTerm.trim().length > 0;
  const isInsideFolder = selectedCategory !== null || isSearching;
  const activeFolderQuizzes = useMemo(
    () => selectedCategory && selectedCategory !== '__all__' && !isSearching
      ? (categoryMap[selectedCategory] || [])
      : publishedQuizzes,
    [selectedCategory, isSearching, categoryMap, publishedQuizzes]
  );

  const subjectItems = useMemo(() => Object.entries(
    activeFolderQuizzes.reduce<Record<string, number>>((acc, q) => {
      const name = normalizeTopic(q.topic);
      if (name) {
        acc[name] = (acc[name] || 0) + 1;
      }
      return acc;
    }, {})
  ).map(([name, count]) => ({ name, count })), [activeFolderQuizzes]);

  const filteredQuizzes = useMemo(() => activeFolderQuizzes.filter(quiz => {
    const matchesSearch = quiz.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      quiz.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
      normalizeTopic(quiz.topic).toLowerCase().includes(searchTerm.toLowerCase()) ||
      resolveCatalogCategory(quiz).toLowerCase().includes(searchTerm.toLowerCase());
    const matchesTopic = selectedTopic === 'All' || normalizeTopic(quiz.topic) === selectedTopic;
    const effectiveDifficulty = quiz.difficulty || 'Medium';
    const matchesDifficulty = selectedDifficulty === 'All' || effectiveDifficulty === selectedDifficulty;

    return matchesSearch && matchesTopic && matchesDifficulty;
  }), [activeFolderQuizzes, searchTerm, selectedTopic, selectedDifficulty]);

  const folderCompletedCount = currentUser
    ? activeFolderQuizzes.filter((q) => attemptedQuizIds.has(q.id)).length
    : 0;
  const folderProgressPct = activeFolderQuizzes.length > 0
    ? Math.round((folderCompletedCount / activeFolderQuizzes.length) * 100)
    : 0;

  const showFeaturedSpotlight =
    isInsideFolder &&
    !isSearching &&
    selectedTopic === 'All' &&
    selectedDifficulty === 'All' &&
    filteredQuizzes.length >= 2;
  const featuredQuiz = showFeaturedSpotlight ? filteredQuizzes[0] : null;
  const remainingQuizzes = featuredQuiz ? filteredQuizzes.slice(1) : filteredQuizzes;

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Dynamic Hero Showcase Carousel */}
      <HeroBannerCarousel quizzes={publishedQuizzes} onSelectQuiz={handleStartExamAttempt} />

      {/* Unified Editorial Masthead — Consistent across Exams, Dashboard, Jobs, Resources, Doubts, Rankings & About */}
      <header className="pb-3.5 sm:pb-4 border-b border-slate-200 flex items-end justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1 id="catalog-heading" className="text-xl sm:text-[24px] font-bold tracking-tight text-slate-900 leading-tight">
            <span className="sm:hidden">LIS &amp; UGC NET Exams</span>
            <span className="hidden sm:inline">NTA-Style CBT Mock Tests &amp; PYQ Bank</span>
          </h1>
          <p className="sm:hidden text-[12.5px] text-slate-500">
            {publishedQuizzes.length} free timed {publishedQuizzes.length === 1 ? 'paper' : 'papers'} · UGC NET, KVS &amp; SET
          </p>
          <p className="seo-lead hidden sm:block text-[13.5px] text-slate-500">
            {publishedQuizzes.length} free timed {publishedQuizzes.length === 1 ? 'paper' : 'papers'} for UGC NET (Paper 1 &amp; LIS Code 59), KVS/NVS/DSSSB Librarian &amp; State SET
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onOpenPyqHub && (
            <button
              type="button"
              onClick={onOpenPyqHub}
              className="px-3 py-2 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 text-blue-700" />
              <span className="hidden sm:inline">Year-Wise PYQs</span>
              <span className="sm:hidden">PYQs</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (!currentUser) {
                onRequireAuth?.();
                return;
              }
              setShowHistoryModal(true);
            }}
            className="px-3 py-2 rounded-lg bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0"
          >
            <History className="w-3.5 h-3.5 text-blue-700" />
            <span className="hidden sm:inline">My Scorecards</span>
            <span className="sm:hidden">Scores</span>
            <span className="font-mono text-[11px] bg-blue-50 text-blue-700 px-1.5 py-0.2 rounded-md font-bold">
              {myAttempts.length}
            </span>
          </button>
        </div>
      </header>

      {/* Unified Search & Filter Strip */}
      <div className="portal-card p-3 sm:p-4 space-y-3">
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          {/* Search Input with Clear Button */}
          <div className="relative flex-1 md:max-w-md">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search exams by title, category, or subject..."
              className="w-full pl-9 pr-8 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs sm:text-[13px] text-slate-900 placeholder-slate-400 focus:outline-none focus:border-blue-600 focus:bg-white transition-colors"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {!isInsideFolder ? (
            <div className="flex items-center justify-between sm:justify-end gap-2">
              <span className="text-xs text-slate-500">
                {categoryFolders.length} {categoryFolders.length === 1 ? 'category' : 'categories'}
              </span>
              {publishedQuizzes.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    openCategoryFolder('__all__');
                    setSelectedTopic('All');
                    setSelectedDifficulty('All');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold transition-colors cursor-pointer"
                >
                  View All ({publishedQuizzes.length})
                </button>
              )}
            </div>
          ) : (
            /* Difficulty Filter & View Mode Toggle */
            <div className="flex items-center justify-between sm:justify-end gap-2">
              <div className="grid grid-cols-4 sm:flex items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200/70 w-full sm:w-auto">
                {['All', 'Easy', 'Medium', 'Hard'].map((diff) => (
                  <button
                    key={diff}
                    type="button"
                    onClick={() => setSelectedDifficulty(diff)}
                    className={`px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-md text-xs font-medium text-center transition-colors cursor-pointer whitespace-nowrap ${selectedDifficulty === diff
                        ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                      }`}
                  >
                    {diff}
                  </button>
                ))}
              </div>

              <div className="hidden sm:flex items-center gap-0.5 bg-slate-100 p-1 rounded-lg border border-slate-200/70 shrink-0" role="group" aria-label="Layout view">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${viewMode === 'grid'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800'
                    }`}
                  title="Grid view"
                  aria-label="Grid view"
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${viewMode === 'list'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800'
                    }`}
                  title="Compact list view"
                  aria-label="List view"
                >
                  <List className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Folder Breadcrumb & Subject Filter Strip (Only when inside a category or searching) */}
        {isInsideFolder && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  openCategoryFolder(null);
                  setSearchTerm('');
                  setSelectedTopic('All');
                  setSelectedDifficulty('All');
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>All Categories</span>
              </button>
              <span className="text-xs font-bold text-slate-900">
                {isSearching
                  ? `Search results (${filteredQuizzes.length})`
                  : selectedCategory === '__all__'
                    ? `All Papers (${filteredQuizzes.length})`
                    : `${selectedCategory} (${filteredQuizzes.length})`}
              </span>
            </div>

            {categoryFolders.length > 1 && !isSearching && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {categoryFolders.map((folder) => {
                  const isActive = selectedCategory === folder.name;
                  return (
                    <button
                      key={folder.name}
                      type="button"
                      onClick={() => {
                        setSelectedCategory(folder.name);
                        setSelectedTopic('All');
                        if (typeof window !== 'undefined') {
                          window.history.replaceState({ ...(window.history.state || {}), catalogFolder: folder.name }, '', window.location.href);
                        }
                      }}
                      className={`px-2.5 py-1 rounded-full text-[11.5px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-blue-700 text-white'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                      }`}
                    >
                      {folder.name} ({folder.count})
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Folder Completion Progress Bar (Signed-in learners only) */}
        {currentUser && isInsideFolder && !isSearching && activeFolderQuizzes.length > 0 && (
          <div className="pt-2.5 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-slate-800">
                {folderCompletedCount} of {activeFolderQuizzes.length}{' '}
                {selectedCategory && selectedCategory !== '__all__' ? selectedCategory : 'papers'} completed
              </span>
              <span className="font-mono text-[11px] text-slate-500">
                ({folderProgressPct}%)
              </span>
            </div>
            <div className="w-full sm:w-56 h-1.5 rounded-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  folderProgressPct === 100 ? 'bg-emerald-500' : 'bg-blue-700'
                }`}
                style={{ width: `${folderProgressPct}%` }}
              />
            </div>
          </div>
        )}

        {/* Subject Filter Strip */}
        {isInsideFolder && subjectItems.length > 1 && (
          <SubjectFilterBar
            allLabel="All"
            items={subjectItems}
            selected={selectedTopic}
            onSelect={setSelectedTopic}
            className="pt-2.5 border-t border-slate-100"
          />
        )}
      </div>

      {/* Category Hub Landing View OR Exam Cards Grid */}
      {!isInsideFolder ? (
        categoryFolders.length === 0 ? (
          isLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4" aria-busy="true">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="portal-card p-5 sm:p-6 animate-pulse space-y-3">
                  <div className="flex items-center gap-2">
                    <div className="w-4 h-4 rounded bg-slate-200" />
                    <div className="h-4 w-36 bg-slate-200 rounded" />
                    <div className="h-4 w-16 bg-slate-100 rounded-full" />
                  </div>
                  <div className="h-3 w-4/5 bg-slate-100 rounded" />
                  <div className="h-2.5 w-2/3 bg-slate-100 rounded" />
                </div>
              ))}
            </div>
          ) : (
            <div className="portal-card p-10 sm:p-12 text-center space-y-2.5">
              <BookOpen className="w-8 h-8 mx-auto text-slate-300" />
              <h2 className="text-sm font-bold text-slate-900">No published test papers yet</h2>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                Check back soon for upcoming mock tests and daily practice quizzes.
              </p>
            </div>
          )
        ) : (
          <div className="space-y-6">
            {/* Optional Daily Question / Capsule Card (Top Placement) */}
            <DailyQuestionCard placement="top" onRequireAuth={onRequireAuth} />

            {/* 1. Live & Upcoming Contests Spotlight (Auto-shown only when contests are live or starting soon) */}
            {liveAndUpcomingContests.length > 0 && (
              <section aria-label={displaySettings.liveContestsHeading} className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-2 w-2 rounded-full bg-rose-600 animate-pulse" />
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                      {displaySettings.liveContestsHeading}
                    </h2>
                    <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-mono text-[11px] font-semibold">
                      {liveAndUpcomingContests.length}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {liveAndUpcomingContests.map(({ quiz, isLive }) => {
                    const quizAttempts = myAttempts.filter((a) => a.quizId === quiz.id);
                    return (
                      <div
                        key={quiz.id}
                        className={`portal-card p-4 border-l-4 ${isLive ? 'border-l-rose-600 bg-white' : 'border-l-indigo-600 bg-white'} flex flex-col justify-between gap-3`}
                      >
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-bold uppercase tracking-wide border ${
                              isLive
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                            }`}>
                              {isLive ? (
                                <>
                                  <Radio className="w-3 h-3" />
                                  <span>Live Now</span>
                                </>
                              ) : (
                                <>
                                  <Calendar className="w-3 h-3" />
                                  <span>Upcoming</span>
                                </>
                              )}
                            </span>
                            <span className="text-[11px] font-medium text-slate-500 truncate">
                              {resolveCatalogCategory(quiz)}
                            </span>
                            <ExamCountdownBadge quiz={quiz} />
                          </div>

                          <h3 className="text-sm font-bold text-slate-900 leading-snug line-clamp-2">
                            {quiz.title}
                          </h3>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 font-mono">
                            <span>{quiz.questionCount ?? quiz.questions.length} MCQs</span>
                            <span>·</span>
                            <span>{quiz.timeLimitMinutes > 0 ? `${quiz.timeLimitMinutes} mins` : 'Untimed'}</span>
                            {quiz.scheduledStartDateTime && (
                              <>
                                <span>·</span>
                                <span className="font-sans text-slate-600">
                                  {formatContestScheduleWindow(quiz.scheduledStartDateTime, quiz.scheduledEndDateTime, quiz.quizType === 'live_contest')}
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                          <span className="text-[11px] text-slate-500 truncate">{quiz.topic}</span>
                          <div className="shrink-0">{renderQuizAction(quiz, quizAttempts, true)}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* 2. Recently Added Tests Strip (Auto-populated from latest published papers) */}
            {recentlyAddedQuizzes.length > 0 && (
              <section aria-label={displaySettings.recentQuizzesHeading} className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                      {displaySettings.recentQuizzesHeading}
                    </h2>
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 font-mono text-[11px] font-semibold">
                      {recentlyAddedQuizzes.length}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openCategoryFolder('__all__')}
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 transition-colors cursor-pointer"
                  >
                    Browse all papers
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {recentlyAddedQuizzes.map(({ quiz, refMs }) => {
                    const quizAttempts = myAttempts.filter((a) => a.quizId === quiz.id);
                    const catName = resolveCatalogCategory(quiz);
                    return (
                      <div
                        key={quiz.id}
                        className="portal-card p-3.5 sm:p-4 bg-white flex flex-col justify-between gap-2.5 hover:border-slate-300 transition-colors"
                      >
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex items-center justify-between gap-2 text-[10.5px]">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold uppercase tracking-wide text-[11px] shrink-0">
                                New
                              </span>
                              <span className="text-slate-500 font-medium truncate">{catName}</span>
                            </div>
                            <span className="text-slate-400 font-mono shrink-0">{formatShortAge(refMs)}</span>
                          </div>

                          <h3 className="text-xs sm:text-sm font-bold text-slate-900 leading-snug line-clamp-2">
                            {quiz.title}
                          </h3>

                          <div className="flex items-center gap-2 text-[11px] text-slate-500 font-mono">
                            <span>{quiz.questionCount ?? quiz.questions.length} MCQs</span>
                            <span>·</span>
                            <span>{quiz.timeLimitMinutes > 0 ? `${quiz.timeLimitMinutes}m` : 'Untimed'}</span>
                          </div>
                        </div>

                        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                          <span className="text-[11px] text-slate-500 truncate">{quiz.topic}</span>
                          <div className="shrink-0">{renderQuizAction(quiz, quizAttempts, true)}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Optional Daily Question / Capsule Card (Above Folders Placement) */}
            <DailyQuestionCard placement="above_folders" onRequireAuth={onRequireAuth} />

            {/* Bank-First AI Custom Topic Practice Quiz Generator */}
            <UpcomingLiveTestsStrip onRequireAuth={onRequireAuth} />

            <MobileCollapsibleSection
              title="Topic Practice & PYQ Drills"
              subtitle="By Subtopic, Syllabus Unit, or Subject"
              badge="Bank + AI"
            >
              <TopicQuizGenerator
                onRequireAuth={onRequireAuth}
                quizzes={quizzes}
                onSelectQuiz={onSelectQuiz}
              />
            </MobileCollapsibleSection>

            {/* 3. Category Folders Grid */}
            <div className="space-y-2.5">
              {(liveAndUpcomingContests.length > 0 || recentlyAddedQuizzes.length > 0) && (
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Browse by Category
                </h2>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                {categoryFolders.map((folder) => {
                  const meta = getCategoryMeta(folder.name);
                  const showLive = displaySettings.showFolderLiveBadge && folder.hasLiveContest;
                  const showNew = displaySettings.showFolderNewBadge && folder.newCount > 0;
                  return (
                    <button
                      key={folder.name}
                      type="button"
                      onClick={() => {
                        openCategoryFolder(folder.name);
                        setSelectedTopic('All');
                        setSelectedDifficulty('All');
                      }}
                      className={`portal-card-interactive p-4 sm:p-5 text-left border-l-4 ${meta.accentClass} flex items-center justify-between gap-3.5 cursor-pointer group`}
                    >
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <FolderOpen className="w-4 h-4 text-blue-700 shrink-0" />
                          <h2 id={`category-${folder.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`} className="text-[15px] sm:text-base font-bold text-slate-900 truncate">
                            {folder.name}
                          </h2>
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold border ${meta.badgeClass}`}>
                            {folder.count} {folder.count === 1 ? 'Paper' : 'Papers'}
                          </span>
                          {showLive && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold uppercase tracking-wide bg-rose-50 text-rose-700 border border-rose-200">
                              <span className="w-1.5 h-1.5 rounded-full bg-rose-600 animate-pulse" />
                              Live
                            </span>
                          )}
                          {showNew && (
                            <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              {folder.newCount} new
                            </span>
                          )}
                        </div>
                        <p className="text-[12.5px] text-slate-600 line-clamp-1">
                          {meta.description}
                          {folder.unattemptedCount !== null && folder.unattemptedCount > 0 && (
                            <span className="text-slate-800 font-semibold"> · {folder.unattemptedCount} left</span>
                          )}
                        </p>
                        {folder.latestQuiz && (
                          <p className="text-[11.5px] text-slate-500 truncate pt-1 border-t border-slate-100">
                            Latest: <span className="text-slate-700 font-medium">{folder.latestQuiz.title}</span>
                            {folder.latestMs > 0 ? ` · ${formatShortAge(folder.latestMs)}` : ''}
                          </p>
                        )}
                      </div>
                      <div className="w-8 h-8 rounded-full bg-slate-100 group-hover:bg-blue-700 group-hover:text-white text-slate-600 flex items-center justify-center shrink-0 transition-colors">
                        <ChevronRight className="w-4 h-4" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )
      ) : filteredQuizzes.length === 0 ? (
        <div className="portal-card p-10 sm:p-12 text-center space-y-2.5">
          <BookOpen className="w-8 h-8 mx-auto text-slate-300" />
          <h3 className="text-sm font-bold text-slate-900">No matching test papers</h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            Try clearing your search or switching subject and difficulty filters.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Featured Latest Release / Live Now Spotlight Strip */}
          {featuredQuiz && (() => {
            const fDifficulty = featuredQuiz.difficulty || 'Medium';
            const fDifficultyDot =
              fDifficulty === 'Easy' ? 'bg-emerald-500' : fDifficulty === 'Hard' ? 'bg-rose-500' : 'bg-amber-500';
            const fAttempts = myAttempts.filter((a) => a.quizId === featuredQuiz.id);
            const fBest = fAttempts.reduce<QuizAttemptResult | null>(
              (best, curr) => (!best || curr.percentage > best.percentage ? curr : best),
              null
            );
            const fAccent = getQuizCardAccent(featuredQuiz);
            const fTypeInfo = getQuizTypeDescriptor(featuredQuiz);
            const isLiveNow =
              featuredQuiz.quizType === 'live_contest' &&
              featuredQuiz.scheduledStartDateTime &&
              featuredQuiz.scheduledEndDateTime &&
              nowMs >= parseISTDateMs(featuredQuiz.scheduledStartDateTime) &&
              nowMs < parseISTDateMs(featuredQuiz.scheduledEndDateTime);

            return (
              <div className={`portal-card relative overflow-hidden border-l-4 ${fAccent.leftStripClass} bg-gradient-to-r from-indigo-50/45 via-white to-white p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4`}>
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md font-bold uppercase tracking-wider text-[11px] border ${
                      isLiveNow
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : 'bg-blue-700 text-white border-indigo-600'
                    }`}>
                      {isLiveNow ? 'Live Now' : 'Latest Release'}
                    </span>
                    <span className="font-semibold text-slate-600 truncate">{featuredQuiz.topic}</span>
                    <span className="text-slate-300">·</span>
                    <span className="inline-flex items-center gap-1 font-medium text-slate-600">
                      <span className={`w-1.5 h-1.5 rounded-full ${fDifficultyDot}`} />
                      {fDifficulty}
                    </span>
                    <SmartQuizBadge quiz={featuredQuiz} compact />
                    {fBest ? (
                      <span className={`inline-flex items-center gap-1 font-mono font-semibold px-1.5 py-0.5 rounded border ${fBest.passed
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-slate-100 text-slate-700 border-slate-200'
                      }`}>
                        <Check className="w-3 h-3" />
                        Attempted · {fBest.percentage}%
                      </span>
                    ) : currentUser ? (
                      <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded border border-slate-200/80 bg-slate-50 text-[10.5px] font-medium text-slate-500">
                        Not Attempted
                      </span>
                    ) : null}
                  </div>

                  <div>
                    <h2 className="font-bold text-[15px] sm:text-[17px] text-slate-900 leading-snug">
                      {featuredQuiz.title}
                    </h2>
                    <p className="hidden sm:block text-xs text-slate-600 mt-1 line-clamp-2 leading-relaxed">
                      {featuredQuiz.description || 'Timed multiple-choice practice paper.'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-slate-700">
                    <span className="inline-flex items-center gap-1 font-sans font-semibold text-slate-600 text-[11px]">
                      <span className={`w-1.5 h-1.5 rounded-full ${fTypeInfo.dotColorClass}`} />
                      {fTypeInfo.label}
                    </span>
                    <span className="text-slate-300">·</span>
                    <span className="inline-flex items-center gap-1 font-semibold">
                      <BookOpen className="w-3.5 h-3.5 text-slate-400" />
                      {featuredQuiz.questionCount ?? featuredQuiz.questions.length} Qs
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      {Number(featuredQuiz.timeLimitMinutes) > 0 ? `${featuredQuiz.timeLimitMinutes} min` : 'Untimed'}
                    </span>
                    <span className="text-slate-300">·</span>
                    {Number(featuredQuiz.passingPercentage) > 0 ? (
                      <span className="text-slate-500">Pass {featuredQuiz.passingPercentage}%</span>
                    ) : (
                      <span className="text-emerald-700 font-semibold">No Cutoff</span>
                    )}
                    {Number(featuredQuiz.negativeMarks) > 0 && (
                      <span className="text-rose-600 font-semibold">-{featuredQuiz.negativeMarks} neg</span>
                    )}
                  </div>

                  <ExamCountdownBadge quiz={featuredQuiz} compact />
                </div>

                <div className="flex items-center gap-2 shrink-0 lg:min-w-[200px]">
                  <div className="flex-1">
                    {renderQuizAction(featuredQuiz, fAttempts)}
                  </div>
                  <button
                    type="button"
                    onClick={(e) => handleCopyQuizLink(e, featuredQuiz)}
                    title="Copy Direct Exam Link (Share on WhatsApp/Telegram)"
                    className={`p-2 rounded-lg border transition-all cursor-pointer shrink-0 flex items-center justify-center ${copiedQuizId === featuredQuiz.id
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-300 ring-2 ring-emerald-200'
                      : 'bg-white hover:bg-slate-100 text-slate-500 hover:text-slate-800 border-slate-200 shadow-2xs'
                    }`}
                    aria-label="Copy Direct Exam Link"
                  >
                    {copiedQuizId === featuredQuiz.id ? (
                      <Check className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Share2 className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            );
          })()}

          {viewMode === 'list' ? (
        <div className="portal-card divide-y divide-slate-100 overflow-hidden">
          {remainingQuizzes.map((quiz) => {
            const difficulty = quiz.difficulty || 'Medium';
            const difficultyDot =
              difficulty === 'Easy'
                ? 'bg-emerald-500'
                : difficulty === 'Hard'
                  ? 'bg-rose-500'
                  : 'bg-amber-500';
            const quizAttempts = myAttempts.filter((a) => a.quizId === quiz.id);
            const bestAttempt = quizAttempts.reduce<QuizAttemptResult | null>(
              (best, curr) => (!best || curr.percentage > best.percentage ? curr : best),
              null
            );

            const accent = getQuizCardAccent(quiz);
            const typeInfo = getQuizTypeDescriptor(quiz);

            return (
              <div key={quiz.id} className={`p-4 sm:px-5 flex flex-col md:flex-row md:items-center justify-between gap-3.5 hover:bg-slate-50/90 transition-colors border-l-[3px] ${accent.leftStripClass}`}>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="font-semibold text-slate-500">{quiz.topic}</span>
                    <span className="text-slate-300">·</span>
                    <span className="inline-flex items-center gap-1 font-medium text-slate-600">
                      <span className={`w-1.5 h-1.5 rounded-full ${difficultyDot}`} />
                      {difficulty}
                    </span>
                    <SmartQuizBadge quiz={quiz} compact />
                    {quiz.isGuestDemo && (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-[11px] font-semibold text-emerald-700">
                        Free Demo · No Login
                      </span>
                    )}
                    {bestAttempt ? (
                      <span className={`inline-flex items-center gap-1 font-mono font-semibold px-1.5 py-0.5 rounded border ${bestAttempt.passed
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-slate-100 text-slate-700 border-slate-200'
                        }`}>
                        <Check className="w-3 h-3" />
                        Attempted · {bestAttempt.percentage}%
                      </span>
                    ) : currentUser ? (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-slate-200/80 bg-slate-50 text-[10.5px] font-medium text-slate-500">
                        Not Attempted
                      </span>
                    ) : null}
                  </div>

                  <h3 className="font-bold text-sm sm:text-[15px] text-slate-900 leading-snug">
                    {quiz.title}
                  </h3>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-slate-600">
                    <span className="inline-flex items-center gap-1 font-sans font-semibold text-slate-600 text-[11px]">
                      <span className={`w-1.5 h-1.5 rounded-full ${typeInfo.dotColorClass}`} />
                      {typeInfo.label}
                    </span>
                    <span className="text-slate-300">·</span>
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                      <BookOpen className="w-3.5 h-3.5 text-slate-400" />
                      {quiz.questionCount ?? quiz.questions.length} Qs
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      {Number(quiz.timeLimitMinutes) > 0 ? `${quiz.timeLimitMinutes} min` : 'Untimed'}
                    </span>
                    <span className="text-slate-300">·</span>
                    {Number(quiz.passingPercentage) > 0 ? (
                      <span className="text-slate-500">Pass {quiz.passingPercentage}%</span>
                    ) : (
                      <span className="text-emerald-700 font-semibold">No Cutoff</span>
                    )}
                    {Number(quiz.negativeMarks) > 0 && (
                      <>
                        <span className="text-slate-300">·</span>
                        <span className="text-rose-600 font-semibold">-{quiz.negativeMarks} neg</span>
                      </>
                    )}
                  </div>

                  <ExamCountdownBadge quiz={quiz} compact />

                  {quiz.showDates !== false && quiz.scheduledStartDateTime && (quiz.quizType === 'live_contest' || parseISTDateMs(quiz.scheduledStartDateTime) > Date.now()) && (
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500 font-mono">
                      <Calendar className="w-3 h-3 text-slate-400 shrink-0" />
                      <span>
                        {formatContestScheduleWindow(
                          quiz.scheduledStartDateTime,
                          quiz.scheduledEndDateTime,
                          quiz.quizType === 'live_contest'
                        )}
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {renderQuizAction(quiz, quizAttempts, true)}
                  <button
                    type="button"
                    onClick={(e) => handleCopyQuizLink(e, quiz)}
                    title="Copy Direct Exam Link (Share on WhatsApp/Telegram)"
                    className={`p-2 rounded-lg border transition-all cursor-pointer shrink-0 flex items-center justify-center ${copiedQuizId === quiz.id
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-300 ring-2 ring-emerald-200'
                        : 'bg-white hover:bg-slate-100 text-slate-500 hover:text-slate-800 border-slate-200 shadow-2xs'
                      }`}
                    aria-label="Copy Direct Exam Link"
                  >
                    {copiedQuizId === quiz.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Share2 className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {remainingQuizzes.map((quiz, index) => {
            const adInsertIndex = remainingQuizzes.length >= 5 ? 4 : Math.floor(remainingQuizzes.length / 2);
            const difficulty = quiz.difficulty || 'Medium';
            const difficultyDot =
              difficulty === 'Easy'
                ? 'bg-emerald-500'
                : difficulty === 'Hard'
                  ? 'bg-rose-500'
                  : 'bg-amber-500';
            const quizAttempts = myAttempts.filter((a) => a.quizId === quiz.id);
            const bestAttempt = quizAttempts.reduce<QuizAttemptResult | null>(
              (best, curr) => (!best || curr.percentage > best.percentage ? curr : best),
              null
            );

            const accent = getQuizCardAccent(quiz);
            const typeInfo = getQuizTypeDescriptor(quiz);

            return (
              <React.Fragment key={quiz.id}>
                {index === adInsertIndex && (
                  <CatalogAdCard
                    quizzes={quizzes}
                    onSelectQuiz={onSelectQuiz}
                  />
                )}
                <div className="portal-card relative overflow-hidden flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md hover:border-slate-300/90">
                  {/* Sleek 3px Category Color Accent Strip */}
                  <div className={`absolute top-0 left-0 right-0 h-[3px] ${accent.topStripClass}`} />

                  <div className="p-3.5 sm:p-5 pb-3 sm:pb-3.5 space-y-2 sm:space-y-2.5 flex-1">
                    {/* Clean Metadata Line */}
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs">
                      <span className="text-[11px] font-semibold text-slate-500 truncate max-w-[65%] sm:max-w-none">
                        {quiz.topic}
                      </span>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {bestAttempt ? (
                          <span className={`inline-flex items-center gap-1 font-mono font-semibold text-[10.5px] px-1.5 py-0.5 rounded border ${bestAttempt.passed
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                            }`}>
                            <Check className="w-3 h-3" />
                            {bestAttempt.percentage}%
                          </span>
                        ) : currentUser ? (
                          <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded border border-slate-200/80 bg-slate-50 text-[11px] font-medium text-slate-500">
                            Not Attempted
                          </span>
                        ) : null}
                        <SmartQuizBadge quiz={quiz} />
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600">
                          <span className={`w-1.5 h-1.5 rounded-full ${difficultyDot}`} />
                          {difficulty}
                        </span>
                      </div>
                    </div>

                    {/* Live Ticking Countdown Badge (Scheduled Contests & Tests) */}
                    <ExamCountdownBadge quiz={quiz} />

                    {/* Scheduled Date & Window (Only for Live Contests or Upcoming Locked Quizzes) */}
                    {quiz.showDates !== false && quiz.scheduledStartDateTime && (quiz.quizType === 'live_contest' || parseISTDateMs(quiz.scheduledStartDateTime) > Date.now()) && (
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-500 font-mono">
                        <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>
                          {formatContestScheduleWindow(
                            quiz.scheduledStartDateTime,
                            quiz.scheduledEndDateTime,
                            quiz.quizType === 'live_contest'
                          )}
                        </span>
                      </div>
                    )}

                    {/* Paper Title & Summary */}
                    <div className="pt-0.5">
                      <h2 className="font-bold text-[15px] text-slate-900 leading-snug line-clamp-2">
                        {quiz.title}
                      </h2>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 mt-1">
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-600 text-[11px]">
                          <span className={`w-1.5 h-1.5 rounded-full ${typeInfo.dotColorClass}`} />
                          {typeInfo.label}
                        </span>
                        {quiz.isGuestDemo && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-[11px] font-semibold text-emerald-700">
                            Free Demo · No Login
                          </span>
                        )}
                      </div>
                      <p className="hidden sm:block text-xs text-slate-500 line-clamp-2 mt-1.5 leading-relaxed">
                        {quiz.description || 'Timed multiple-choice practice paper.'}
                      </p>
                    </div>
                  </div>

                  {/* Tinted Specs & Action Footer Zone */}
                  <div className="px-4 sm:px-5 py-3.5 bg-slate-50/75 border-t border-slate-100 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
                      <div className="flex items-center gap-3 text-slate-700 font-semibold">
                        <span className="inline-flex items-center gap-1">
                          <BookOpen className="w-3.5 h-3.5 text-slate-400" />
                          <span>{quiz.questionCount ?? quiz.questions.length} Qs</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                          <span>{Number(quiz.timeLimitMinutes) > 0 ? `${quiz.timeLimitMinutes} min` : 'Untimed'}</span>
                        </span>
                      </div>

                      <div className="flex items-center gap-2 text-[11px] text-slate-500 font-medium">
                        {Number(quiz.passingPercentage) > 0 ? (
                          <span>Pass {quiz.passingPercentage}%</span>
                        ) : (
                          <span className="text-emerald-700 bg-emerald-50 border border-emerald-200/60 font-semibold px-1.5 py-0.5 rounded text-[11px]">
                            No Cutoff
                          </span>
                        )}
                        {Number(quiz.negativeMarks) > 0 && (
                          <span className="text-rose-600 font-semibold">-{quiz.negativeMarks} neg</span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="flex-1">
                        {renderQuizAction(quiz, quizAttempts)}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => handleCopyQuizLink(e, quiz)}
                        title="Copy Direct Exam Link (Share on WhatsApp/Telegram)"
                        className={`p-2 rounded-lg border transition-all cursor-pointer shrink-0 flex items-center justify-center ${copiedQuizId === quiz.id
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-300 ring-2 ring-emerald-200'
                            : 'bg-white hover:bg-slate-100 text-slate-500 hover:text-slate-800 border-slate-200 shadow-2xs'
                          }`}
                        aria-label="Copy Direct Exam Link"
                      >
                        {copiedQuizId === quiz.id ? (
                          <Check className="w-4 h-4 text-emerald-600" />
                        ) : (
                          <Share2 className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </React.Fragment>
            );
          })}
        </div>
          )}
        </div>
      )}

      {/* Clean SEO / AEO / GEO Guide & Visible FAQ Section on Main Catalog (matches JSON-LD FAQPage 1:1) */}
      {!isInsideFolder && (
        <section
          id="evalnium-faq-section"
          aria-labelledby="lis-guide-heading"
          className="portal-card overflow-hidden"
        >
          <details className="group">
            <summary className="list-none [&::-webkit-details-marker]:hidden px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 cursor-pointer select-none hover:bg-slate-50/70 transition-colors">
              <div className="min-w-0">
                <h2 id="lis-guide-heading" className="text-xs sm:text-sm font-bold text-slate-800 group-hover:text-indigo-600 transition-colors">
                  Frequently Asked Questions &amp; About Evalnium LIS Portal
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                  UGC NET Paper-II (Code 59), KVS/NVS Librarian, State SET mock tests &amp; bilingual support
                </p>
              </div>
              <span className="w-7 h-7 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center text-slate-500 group-hover:text-indigo-600 group-hover:border-indigo-200 shrink-0 transition-colors">
                <ChevronDown className="w-4 h-4 transition-transform duration-200 group-open:rotate-180" />
              </span>
            </summary>

            <div className="px-4 sm:px-5 pb-5 pt-4 border-t border-slate-100 space-y-5 text-xs text-slate-600 leading-relaxed">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="space-y-2">
                  <h3 id="faq-what-is-evalnium" className="text-xs font-bold text-slate-800">
                    What is Evalnium Library &amp; Information Science Portal?
                  </h3>
                  <p>
                    Evalnium is a free mock test and study portal built for Library and Information Science students in India. It offers timed practice papers, previous year questions, instant scorecards, and All-India rankings. Learners can practice real exam patterns anytime without paywalls or cluttered PDFs.
                  </p>
                </div>

                <div className="space-y-2">
                  <h3 id="faq-which-exams" className="text-xs font-bold text-slate-800">
                    Which Library Science exams are covered on Evalnium?
                  </h3>
                  <p>
                    Evalnium covers major Library Science exams across India, including UGC NET Paper-II (Code 59), KVS Librarian, NVS Librarian, and EMRS exams. It also includes State SET papers, DSSSB, RPSC, and Central University Library Assistant mock tests with updated syllabus guides.
                  </p>
                </div>

                <div className="space-y-2">
                  <h3 id="faq-how-to-attempt" className="text-xs font-bold text-slate-800">
                    How to attempt a free UGC NET mock test on Evalnium?
                  </h3>
                  <ol className="list-decimal list-inside space-y-1 text-slate-600">
                    <li>Open any category such as Live Contest, Daily Quiz, PYQ Archive, or Practice Tests.</li>
                    <li>Select your exam paper and review the timing and negative marking rules.</li>
                    <li>Click Start Exam, switch between English and Hindi if needed, and submit.</li>
                    <li>Check your instant scorecard, detailed answer review, and live All-India rank.</li>
                  </ol>
                </div>

                <div className="space-y-2">
                  <h3 id="faq-free-and-bilingual" className="text-xs font-bold text-slate-800">
                    Are Evalnium mock tests free and available in Hindi?
                  </h3>
                  <p>
                    Yes, all mock tests, PYQ practice sets, scorecards, leaderboards, and certificates on Evalnium are completely free. Many papers support bilingual English and Hindi switching during the test. You can also bookmark tough questions into your personal Revision Bank for quick review.
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto border border-slate-200/80 rounded-lg">
                <table className="w-full text-left text-[11.5px]">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                    <tr>
                      <th className="px-3 py-2">Exam Category</th>
                      <th className="px-3 py-2">Timing &amp; Access</th>
                      <th className="px-3 py-2">Best For</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-600">
                    <tr>
                      <td className="px-3 py-2 font-semibold text-slate-800">Live Contest</td>
                      <td className="px-3 py-2">Fixed window, single attempt</td>
                      <td className="px-3 py-2">Real exam pressure &amp; rankings</td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 font-semibold text-slate-800">Daily Quiz</td>
                      <td className="px-3 py-2">Scheduled unlock, open 24/7 after</td>
                      <td className="px-3 py-2">Daily practice habit</td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 font-semibold text-slate-800">PYQ &amp; Practice</td>
                      <td className="px-3 py-2">Always open, unlimited retakes</td>
                      <td className="px-3 py-2">Past papers &amp; topic revision</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap gap-3 font-semibold text-indigo-600">
                  <a href="/resources?tab=syllabus" className="hover:underline">UGC NET Syllabus (Units 1–10)</a>
                  <a href="/resources?tab=book" className="hover:underline">Recommended Books</a>
                  <a href="/resources?tab=faq" className="hover:underline">More Exam FAQs</a>
                  <a href="/doubts" className="hover:underline">Doubts Hub</a>
                </div>
                <time dateTime="2026-12-08" className="text-[11px] font-mono text-slate-400">
                  Updated Dec 8, 2026
                </time>
              </div>
            </div>
          </details>
        </section>
      )}

      {/* Candidate Scorecard History Modal */}
      {showHistoryModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 sm:backdrop-blur-[2px] flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto">
          <div className="bg-white max-w-2xl w-full p-4 sm:p-6 rounded-xl border border-slate-200 space-y-4 shadow-xl my-auto max-h-[88dvh] sm:max-h-[90dvh] flex flex-col">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <History className="w-4 h-4 text-blue-600 shrink-0" />
                <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">Your Scorecards</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
                aria-label="Close scorecards"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto flex-1 space-y-2.5 pr-1 text-xs">
              {myAttempts.length === 0 ? (
                <div className="text-center py-8 text-slate-500">
                  No attempts recorded yet for {currentUser?.name || 'this account'}.
                </div>
              ) : (
                myAttempts.map((attempt) => (
                  <div
                    key={attempt.id}
                    className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <h4 className="font-semibold text-slate-900 text-xs sm:text-sm">{attempt.quizTitle}</h4>
                      <p className="text-slate-500 text-[11px] font-mono mt-0.5">
                        {new Date(attempt.attemptedAt).toLocaleDateString()} · {attempt.candidateName}
                      </p>
                    </div>

                    <div className="flex sm:flex-col items-center sm:items-end justify-between gap-1.5">
                      {(() => {
                        const matchedQuiz = quizzes.find(q => q.id === attempt.quizId);
                        const isNoCutoff = matchedQuiz && (!matchedQuiz.passingPercentage || Number(matchedQuiz.passingPercentage) <= 0);
                        const isPassed = isNoCutoff ? true : (matchedQuiz ? attempt.percentage >= Number(matchedQuiz.passingPercentage) : attempt.passed);
                        return (
                      <span
                        className={`px-2 py-0.5 rounded font-mono font-semibold text-[11px] ${isNoCutoff ? 'bg-slate-100 text-slate-700' : isPassed ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                          }`}
                      >
                        {isNoCutoff ? `${attempt.percentage}% (Practice)` : `${attempt.percentage}% (${isPassed ? 'Passed' : 'Below Pass'})`}
                      </span>
                        );
                      })()}
                      <p className="text-[11px] font-mono text-slate-500">
                        {attempt.score} / {attempt.maxScore}
                      </p>

                      {(() => {
                        const certQuiz = quizzes.find(q => q.id === attempt.quizId);
                        return attempt.passed && certQuiz?.enableCertificate !== false && Number(certQuiz?.passingPercentage) > 0;
                      })() && (
                        <button
                          type="button"
                          onClick={() => setSelectedCertAttempt(attempt)}
                          className="text-[11px] text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 px-2.5 py-1 rounded-md font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <Award className="w-3 h-3" />
                          <span>Certificate</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="pt-3 border-t border-slate-100 flex justify-end">
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-semibold text-xs transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Official QR-Verifiable Certificate Modal */}
      {selectedCertAttempt && (
        <Suspense fallback={null}>
          <CertificateModal
            result={selectedCertAttempt}
            onClose={() => setSelectedCertAttempt(null)}
          />
        </Suspense>
      )}

      {/* Link Copied Floating Notification */}
      {copiedQuizId && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-xl shadow-2xl flex items-center gap-2.5 border border-slate-700 text-xs font-semibold animate-in fade-in slide-in-from-bottom-2 duration-200">
          <Check className="w-4 h-4 text-emerald-400" />
          <span>Direct exam link copied! Ready to share on WhatsApp & Telegram.</span>
        </div>
      )}
    </div>
  );
};
