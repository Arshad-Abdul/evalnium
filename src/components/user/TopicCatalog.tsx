import React, { useEffect, useState, lazy, Suspense } from 'react';
import type { Quiz, QuizAttemptResult } from '../../types/quiz';
import { Search, BookOpen, Clock, Play, History, X, Lock, Award, AlertCircle, LayoutGrid, List, Calendar, Share2, Check, ArrowLeft, FolderOpen, ChevronRight } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { HeroBannerCarousel } from '../home/HeroBannerCarousel';
import { CatalogAdCard } from './CatalogAdCard';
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
  onSelectQuiz: (quiz: Quiz) => void;
  onRequireAuth?: () => void;
}

export const TopicCatalog: React.FC<TopicCatalogProps> = ({
  quizzes,
  attemptsHistory,
  onSelectQuiz,
  onRequireAuth,
}) => {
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

  useEffect(() => {
    const handlePopState = (e: PopStateEvent) => {
      const folder = e.state?.catalogFolder ?? null;
      setSelectedCategory(folder);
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
      }
      return;
    }
    setSelectedCategory(folderName);
    if (typeof window !== 'undefined' && window.history.state?.catalogFolder !== folderName) {
      window.history.pushState({ ...(window.history.state || {}), catalogFolder: folderName }, '', window.location.href);
    }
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

  const myAttempts = attemptsHistory.filter(attempt => {
    if (!currentUser) return false;
    if (currentUser.email && attempt.candidateEmail) {
      return attempt.candidateEmail.toLowerCase().trim() === currentUser.email.toLowerCase().trim();
    }
    return Boolean(currentUser.name && attempt.candidateName.trim().toLowerCase() === currentUser.name.trim().toLowerCase());
  });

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

  const publishedQuizzes = quizzes.filter(q => {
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
  });

  const categoryMap = publishedQuizzes.reduce<Record<string, Quiz[]>>((acc, q) => {
    const cat = resolveCatalogCategory(q);
    if (!acc[cat]) acc[cat] = [];
    acc[cat].push(q);
    return acc;
  }, {});

  const attemptedQuizIds = new Set(myAttempts.map((a) => a.quizId));
  const nowMs = Date.now();
  const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;

  const preferredOrder = ['Live Contest', 'Daily Quiz', 'PYQ Archive', 'Full Mock Test', 'Topic & Practice Tests'];
  const categoryFolders = Object.entries(categoryMap)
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
          if (nowMs >= refMs && nowMs - refMs <= FORTY_EIGHT_HOURS_MS) {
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
          if (!isNaN(sMs) && !isNaN(eMs) && nowMs >= sMs && nowMs < eMs) {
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

  const isSearching = searchTerm.trim().length > 0;
  const isInsideFolder = selectedCategory !== null || isSearching;
  const activeFolderQuizzes =
    selectedCategory && selectedCategory !== '__all__' && !isSearching
      ? (categoryMap[selectedCategory] || [])
      : publishedQuizzes;

  const subjectItems = Object.entries(
    activeFolderQuizzes.reduce<Record<string, number>>((acc, q) => {
      const name = normalizeTopic(q.topic);
      if (name) {
        acc[name] = (acc[name] || 0) + 1;
      }
      return acc;
    }, {})
  ).map(([name, count]) => ({ name, count }));

  const filteredQuizzes = activeFolderQuizzes.filter(quiz => {
    const matchesSearch = quiz.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      quiz.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
      normalizeTopic(quiz.topic).toLowerCase().includes(searchTerm.toLowerCase()) ||
      resolveCatalogCategory(quiz).toLowerCase().includes(searchTerm.toLowerCase());
    const matchesTopic = selectedTopic === 'All' || normalizeTopic(quiz.topic) === selectedTopic;
    const effectiveDifficulty = quiz.difficulty || 'Medium';
    const matchesDifficulty = selectedDifficulty === 'All' || effectiveDifficulty === selectedDifficulty;

    return matchesSearch && matchesTopic && matchesDifficulty;
  });

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Dynamic Hero Showcase Carousel */}
      <HeroBannerCarousel quizzes={publishedQuizzes} onSelectQuiz={handleStartExamAttempt} />

      {/* Top Header Card — Unified across Exams, Rankings, Doubts, Resources & About */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2 rounded-lg border border-slate-200 bg-slate-50 text-indigo-600 shrink-0">
            <BookOpen className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900">
              Library &amp; Information Science (LIS) CBT Mock Tests
            </h1>
            <p className="seo-lead text-xs text-slate-500 font-medium mt-0.5">
              {publishedQuizzes.length} free {publishedQuizzes.length === 1 ? 'paper' : 'papers'} for UGC NET LIS (Code 59), KVS/NVS Librarian, State SET &amp; BLIS/MLIS practice
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            if (!currentUser) {
              onRequireAuth?.();
              return;
            }
            setShowHistoryModal(true);
          }}
          className="px-3.5 py-2 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200 text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer self-start sm:self-auto shrink-0"
        >
          <History className="w-3.5 h-3.5 text-slate-500" />
          <span>My Scorecards</span>
          <span className="font-mono text-[11px] bg-white border border-slate-200 text-slate-700 px-1.5 py-0.2 rounded">
            {myAttempts.length}
          </span>
        </button>
      </div>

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
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200/70 overflow-x-auto max-w-full no-scrollbar">
                {['All', 'Easy', 'Medium', 'Hard'].map((diff) => (
                  <button
                    key={diff}
                    type="button"
                    onClick={() => setSelectedDifficulty(diff)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${selectedDifficulty === diff
                        ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                      }`}
                  >
                    {diff}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-0.5 bg-slate-100 p-1 rounded-lg border border-slate-200/70 shrink-0" role="group" aria-label="Layout view">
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
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-slate-900 text-white'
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
          <div className="portal-card p-10 sm:p-12 text-center space-y-2.5">
            <BookOpen className="w-8 h-8 mx-auto text-slate-300" />
            <h2 className="text-sm font-bold text-slate-900">No published test papers yet</h2>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              Check back soon for upcoming mock tests and daily practice quizzes.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {categoryFolders.map((folder) => {
              const meta = getCategoryMeta(folder.name);
              return (
                <button
                  key={folder.name}
                  type="button"
                  onClick={() => {
                    openCategoryFolder(folder.name);
                    setSelectedTopic('All');
                    setSelectedDifficulty('All');
                  }}
                  className={`portal-card-interactive p-5 text-left border-l-4 ${meta.accentClass} flex items-center justify-between gap-4 cursor-pointer group`}
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <FolderOpen className="w-4 h-4 text-slate-500 shrink-0" />
                      <h2 className="text-base font-bold text-slate-900 truncate">
                        {folder.name}
                      </h2>
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold border ${meta.badgeClass}`}>
                        {folder.count} {folder.count === 1 ? 'Paper' : 'Papers'}
                      </span>
                      {folder.hasLiveContest ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide bg-rose-50 text-rose-700 border border-rose-200">
                          Live
                        </span>
                      ) : folder.newCount > 0 ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          {folder.newCount} new
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs text-slate-500 line-clamp-1">
                      {meta.description}
                      {folder.unattemptedCount !== null && folder.unattemptedCount > 0 && (
                        <span className="text-slate-600 font-medium"> · {folder.unattemptedCount} unattempted</span>
                      )}
                    </p>
                    {folder.latestQuiz && (
                      <p className="text-[11px] text-slate-400 truncate">
                        Latest: <span className="text-slate-600 font-medium">{folder.latestQuiz.title}</span>
                        {folder.latestMs > 0 ? ` · ${formatShortAge(folder.latestMs)}` : ''}
                      </p>
                    )}
                  </div>
                  <div className="w-8 h-8 rounded-lg bg-slate-100 group-hover:bg-slate-900 group-hover:text-white text-slate-600 flex items-center justify-center shrink-0 transition-colors">
                    <ChevronRight className="w-4 h-4" />
                  </div>
                </button>
              );
            })}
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
      ) : viewMode === 'list' ? (
        <div className="portal-card divide-y divide-slate-100 overflow-hidden">
          {filteredQuizzes.map((quiz) => {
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
              <div key={quiz.id} className={`p-4 sm:px-5 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-slate-50/80 transition-colors border-l-4 ${accent.leftStripClass}`}>
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="font-medium text-slate-500">{quiz.topic}</span>
                    <span className="text-slate-300">·</span>
                    <span className="inline-flex items-center gap-1 font-medium text-slate-600">
                      <span className={`w-1.5 h-1.5 rounded-full ${difficultyDot}`} />
                      {difficulty}
                    </span>
                    <SmartQuizBadge quiz={quiz} compact />
                    {bestAttempt && (
                      <span className={`font-mono font-semibold px-1.5 py-0.2 rounded border ${bestAttempt.passed
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-slate-100 text-slate-700 border-slate-200'
                        }`}>
                        Best: {bestAttempt.percentage}%
                      </span>
                    )}
                  </div>

                  <h3 className="font-bold text-sm sm:text-[15px] text-slate-900 truncate">
                    {quiz.title}
                  </h3>

                  <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-0.5">
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-600 text-[11px]">
                      <span className={`w-1.5 h-1.5 rounded-full ${typeInfo.dotColorClass}`} />
                      {typeInfo.label}
                    </span>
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

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 font-mono tabular-nums">
                    <span>{quiz.questionCount ?? quiz.questions.length} Qs</span>
                    <span>·</span>
                    <span>{Number(quiz.timeLimitMinutes) > 0 ? `${quiz.timeLimitMinutes} min` : 'Untimed Practice'}</span>
                    <span>·</span>
                    {Number(quiz.passingPercentage) > 0 ? (
                      <span>Pass: {quiz.passingPercentage}%</span>
                    ) : (
                      <span className="text-emerald-600 font-semibold">No Cutoff</span>
                    )}
                    {Number(quiz.negativeMarks) > 0 && (
                      <>
                        <span>·</span>
                        <span className="text-rose-600">Neg: -{quiz.negativeMarks}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {renderQuizAction(quiz, quizAttempts, true)}
                  <button
                    type="button"
                    onClick={(e) => handleCopyQuizLink(e, quiz)}
                    title="Copy Direct Exam Link (Share on WhatsApp/Telegram)"
                    className={`p-2 rounded-lg border transition-all cursor-pointer shrink-0 flex items-center justify-center ${copiedQuizId === quiz.id
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-300 ring-2 ring-emerald-200'
                        : 'bg-white hover:bg-slate-100 text-slate-500 hover:text-slate-800 border-slate-200'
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
          {filteredQuizzes.map((quiz, index) => {
            const adInsertIndex = filteredQuizzes.length >= 5 ? 4 : Math.floor(filteredQuizzes.length / 2);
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
                <div className="portal-card-interactive relative overflow-hidden p-5 flex flex-col justify-between gap-4">
                  {/* Option A: Solid 4px Top Accent Strip */}
                  <div className={`absolute top-0 left-0 right-0 h-1 ${accent.topStripClass}`} />

                  <div className="space-y-2.5">
                    {/* Clean Metadata Line */}
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-500 truncate">
                        {quiz.topic}
                      </span>

                      <div className="flex items-center gap-2 shrink-0">
                        {bestAttempt && (
                          <span className={`font-mono font-semibold text-[11px] px-1.5 py-0.5 rounded border ${bestAttempt.passed
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                            }`}>
                            Best: {bestAttempt.percentage}%
                          </span>
                        )}
                        <SmartQuizBadge quiz={quiz} />
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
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
                    <div>
                      <h2 className="font-bold text-[15px] text-slate-900 leading-snug line-clamp-2">
                        {quiz.title}
                      </h2>
                      <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-1">
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-600 text-[11px]">
                          <span className={`w-1.5 h-1.5 rounded-full ${typeInfo.dotColorClass}`} />
                          {typeInfo.label}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 line-clamp-2 mt-1.5 leading-relaxed">
                        {quiz.description || 'Timed multiple-choice practice paper.'}
                      </p>
                    </div>
                  </div>

                  {/* Specs & Action Button */}
                  <div className="pt-3 border-t border-slate-100 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 font-mono tabular-nums">
                      <div className="flex items-center gap-3">
                        <span className="inline-flex items-center gap-1">
                          <BookOpen className="w-3.5 h-3.5 text-slate-400" />
                          <span>{quiz.questionCount ?? quiz.questions.length} Qs</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                          <span>{Number(quiz.timeLimitMinutes) > 0 ? `${quiz.timeLimitMinutes} min` : 'Untimed'}</span>
                        </span>
                      </div>

                      <div className="flex items-center gap-2 text-[11px] text-slate-500">
                        {Number(quiz.passingPercentage) > 0 ? (
                          <span>Pass {quiz.passingPercentage}%</span>
                        ) : (
                          <span className="text-emerald-700 bg-emerald-50 border border-emerald-200/60 font-semibold px-1.5 py-0.5 rounded text-[10px]">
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
                        className={`p-2.5 rounded-lg border transition-all cursor-pointer shrink-0 flex items-center justify-center ${copiedQuizId === quiz.id
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-300 ring-2 ring-emerald-200'
                            : 'bg-white hover:bg-slate-100 text-slate-500 hover:text-slate-800 border-slate-200'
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

      {/* Clean SEO / AEO / GEO Guide & Visible FAQ Section on Main Catalog (matches JSON-LD FAQPage 1:1) */}
      {!isInsideFolder && (
        <section
          id="evalnium-faq-section"
          aria-labelledby="lis-guide-heading"
          className="portal-card p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h2 id="lis-guide-heading" className="text-sm sm:text-base font-bold text-slate-900">
                What is Evalnium Library &amp; Information Science (LIS) CBT Portal?
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Dedicated NTA-style practice platform for UGC NET Paper-II (Code 59), KVS/NVS Librarian, and State SET aspirants.
              </p>
            </div>
            <time dateTime="2026-12-08" className="text-[11px] font-mono text-slate-400 shrink-0">
              Updated Dec 8, 2026
            </time>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-600 leading-relaxed">
            <div className="space-y-1.5">
              <h3 className="text-xs font-bold text-slate-800">
                Which Library Science exams are covered?
              </h3>
              <p>
                Evalnium is India&apos;s free Computer-Based Testing (CBT) portal for Library &amp; Information Science competitive exams including UGC NET/JRF (Code 59), KVS &amp; NVS Librarian, State SET, DSSSB, RPSC, and Central University Library Assistant recruitments.
              </p>
              <div className="flex flex-wrap gap-3 pt-1 font-semibold text-indigo-600">
                <a href="/resources?tab=syllabus" className="hover:underline">UGC NET LIS Syllabus (Units 1–10)</a>
                <a href="/resources?tab=book" className="hover:underline">Recommended LIS Books</a>
                <a href="/doubts" className="hover:underline">LIS Doubts &amp; Discussions</a>
              </div>
            </div>

            <div className="space-y-1.5">
              <h3 className="text-xs font-bold text-slate-800">
                Frequently Asked Questions
              </h3>
              <dl className="space-y-2">
                <div>
                  <dt className="font-semibold text-slate-800">Are mock tests on Evalnium free?</dt>
                  <dd className="text-slate-600">Yes. All NTA-style CBT mock tests, PYQ practice sets, instant scorecards, All-India rankings, and practice certificates are completely free.</dd>
                </div>
                <div>
                  <dt className="font-semibold text-slate-800">Does Evalnium support bilingual English &amp; Hindi questions?</dt>
                  <dd className="text-slate-600">Yes. Candidates can switch between English and Hindi questions and options mid-exam with sectional timers and negative marking support.</dd>
                </div>
              </dl>
            </div>
          </div>
        </section>
      )}

      {/* Candidate Scorecard History Modal */}
      {showHistoryModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-2.5 sm:p-4">
          <div className="bg-white max-w-2xl w-full p-4 sm:p-6 rounded-xl border border-slate-200 space-y-4 shadow-xl my-auto max-h-[92vh] flex flex-col">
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
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clean SEO / AEO / GEO Guide & Visible FAQ Section on Main Catalog (matches JSON-LD FAQPage 1:1) */}
      {!isInsideFolder && (
        <section
          id="evalnium-faq-section"
          aria-labelledby="lis-guide-heading"
          className="portal-card p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h2 id="lis-guide-heading" className="text-sm sm:text-base font-bold text-slate-900">
                What is Evalnium Library &amp; Information Science (LIS) CBT Portal?
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Dedicated NTA-style practice platform for UGC NET Paper-II (Code 59), KVS/NVS Librarian, and State SET aspirants.
              </p>
            </div>
            <time dateTime="2026-12-08" className="text-[11px] font-mono text-slate-400 shrink-0">
              Updated Dec 8, 2026
            </time>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-600 leading-relaxed">
            <div className="space-y-1.5">
              <h3 className="text-xs font-bold text-slate-800">
                Which Library Science exams are covered?
              </h3>
              <p>
                Evalnium is India&apos;s free Computer-Based Testing (CBT) portal for Library &amp; Information Science competitive exams including UGC NET/JRF (Code 59), KVS &amp; NVS Librarian, State SET, DSSSB, RPSC, and Central University Library Assistant recruitments.
              </p>
              <div className="flex flex-wrap gap-3 pt-1 font-semibold text-indigo-600">
                <a href="/resources?tab=syllabus" className="hover:underline">UGC NET LIS Syllabus (Units 1–10)</a>
                <a href="/resources?tab=book" className="hover:underline">Recommended LIS Books</a>
                <a href="/doubts" className="hover:underline">LIS Doubts &amp; Discussions</a>
              </div>
            </div>

            <div className="space-y-1.5">
              <h3 className="text-xs font-bold text-slate-800">
                Frequently Asked Questions
              </h3>
              <dl className="space-y-2">
                <div>
                  <dt className="font-semibold text-slate-800">Are mock tests on Evalnium free?</dt>
                  <dd className="text-slate-600">Yes. All NTA-style CBT mock tests, PYQ practice sets, instant scorecards, All-India rankings, and practice certificates are completely free.</dd>
                </div>
                <div>
                  <dt className="font-semibold text-slate-800">Does Evalnium support bilingual English &amp; Hindi questions?</dt>
                  <dd className="text-slate-600">Yes. Candidates can switch between English and Hindi questions and options mid-exam with sectional timers and negative marking support.</dd>
                </div>
              </dl>
            </div>
          </div>
        </section>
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

      {/* Clean SEO / AEO / GEO Guide & Visible FAQ Section on Main Catalog (matches JSON-LD FAQPage 1:1) */}
      {!isInsideFolder && (
        <section
          id="evalnium-faq-section"
          aria-labelledby="lis-guide-heading"
          className="portal-card p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h2 id="lis-guide-heading" className="text-sm sm:text-base font-bold text-slate-900">
                What is Evalnium Library &amp; Information Science (LIS) CBT Portal?
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Dedicated NTA-style practice platform for UGC NET Paper-II (Code 59), KVS/NVS Librarian, and State SET aspirants.
              </p>
            </div>
            <time dateTime="2026-12-08" className="text-[11px] font-mono text-slate-400 shrink-0">
              Updated Dec 8, 2026
            </time>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-600 leading-relaxed">
            <div className="space-y-1.5">
              <h3 className="text-xs font-bold text-slate-800">
                Which Library Science exams are covered?
              </h3>
              <p>
                Evalnium is India&apos;s free Computer-Based Testing (CBT) portal for Library &amp; Information Science competitive exams including UGC NET/JRF (Code 59), KVS &amp; NVS Librarian, State SET, DSSSB, RPSC, and Central University Library Assistant recruitments.
              </p>
              <div className="flex flex-wrap gap-3 pt-1 font-semibold text-indigo-600">
                <a href="/resources?tab=syllabus" className="hover:underline">UGC NET LIS Syllabus (Units 1–10)</a>
                <a href="/resources?tab=book" className="hover:underline">Recommended LIS Books</a>
                <a href="/doubts" className="hover:underline">LIS Doubts &amp; Discussions</a>
              </div>
            </div>

            <div className="space-y-1.5">
              <h3 className="text-xs font-bold text-slate-800">
                Frequently Asked Questions
              </h3>
              <dl className="space-y-2">
                <div>
                  <dt className="font-semibold text-slate-800">Are mock tests on Evalnium free?</dt>
                  <dd className="text-slate-600">Yes. All NTA-style CBT mock tests, PYQ practice sets, instant scorecards, All-India rankings, and practice certificates are completely free.</dd>
                </div>
                <div>
                  <dt className="font-semibold text-slate-800">Does Evalnium support bilingual English &amp; Hindi questions?</dt>
                  <dd className="text-slate-600">Yes. Candidates can switch between English and Hindi questions and options mid-exam with sectional timers and negative marking support.</dd>
                </div>
              </dl>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
