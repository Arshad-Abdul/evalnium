import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  Clock,
  Eye,
  Filter,
  History,
  MessageSquare,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
  ChevronRight,
  ChevronLeft,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { FormattedQuestionStem } from '../common/FormattedQuestionStem';
import { isCorrectOptionId, formatCorrectOptionIds, hasAnswerKey } from '../../utils/listFormat';
import { confirmDialog, toast } from '../../utils/feedback';
import { CardListSkeleton } from '../common/Skeletons';
import { useAntiPiracyGuard, ForensicWatermark, ScreenshotBlurShield } from '../common/AntiPiracyGuard';
import { AiExplainButton, AiMistakeFlashcardsCard } from './AiHelpers';
import {
  DEFAULT_MISTAKE_SETTINGS,
  type MistakeEntry,
  type MistakeNotebookSettings,
  type MistakeRetestSession,
  type StudentMistakesPayload,
} from '../../types/mistakes';

interface MistakeNotebookSectionProps {
  onNavigateToDoubts?: (quizId?: string, questionId?: string) => void;
  onBookmarkAdded?: () => void;
}

const getApiBase = () => (typeof window !== 'undefined' ? '/api' : 'http://localhost:5050/api');

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m > 0 ? `${m}m ${rem}s` : `${rem}s`;
}

export const MistakeNotebookSection: React.FC<MistakeNotebookSectionProps> = ({
  onNavigateToDoubts,
  onBookmarkAdded,
}) => {
  const { currentUser } = useAuth();
  const [data, setData] = useState<StudentMistakesPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<'active' | 'mastered' | 'all'>('active');
  const [quizFilter, setQuizFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<'most_missed' | 'recent'>('most_missed');
  const [visibleLimit, setVisibleLimit] = useState<number>(15);
  const [showHistory, setShowHistory] = useState<boolean>(false);
  const [bookmarkedIds, setBookmarkedIds] = useState<Record<string, boolean>>({});
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  // Re-Test Runner State
  const [retestOpen, setRetestOpen] = useState<boolean>(false);
  const [retestItems, setRetestItems] = useState<Array<MistakeEntry & { shuffledOptions: { id: string; text: string }[] }>>([]);
  const [retestLabel, setRetestLabel] = useState<string>('all');
  const [retestIndex, setRetestIndex] = useState<number>(0);
  const [retestAnswers, setRetestAnswers] = useState<Record<string, { selectedOptionId?: string; selectedOptionIds?: string[] }>>({});
  const [retestRevealed, setRetestRevealed] = useState<Record<string, boolean>>({});
  const [retestStartedAt, setRetestStartedAt] = useState<string>('');
  const [retestElapsedSec, setRetestElapsedSec] = useState<number>(0);
  const [retestTimeLeftSec, setRetestTimeLeftSec] = useState<number | null>(null);
  const [retestSubmitting, setRetestSubmitting] = useState<boolean>(false);
  const [retestResult, setRetestResult] = useState<{
    session: MistakeRetestSession;
    evaluatedDetails: Array<{ questionId: string; selected: string | null; isCorrect: boolean; nextStatus: string; consecutiveCorrect: number }>;
  } | null>(null);
  const timerRef = useRef<number | null>(null);

  const settings: MistakeNotebookSettings = data?.settings || DEFAULT_MISTAKE_SETTINGS;

  const { isWindowBlurred } = useAntiPiracyGuard({
    preventCopy: settings.preventCopy,
    preventScreenshot: settings.preventScreenshot,
    allowInputs: true,
  });

  const fetchMistakes = async () => {
    if (!currentUser?.email) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${getApiBase()}/mistakes`, { credentials: 'include' });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || `Failed to load Mistake Notebook (${res.status})`);
      }
      const json: StudentMistakesPayload = await res.json();
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load Mistake Notebook.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (currentUser?.email) {
      fetchMistakes();
    }
  }, [currentUser?.email]);

  // Quiz filter options
  const quizOptions = useMemo(() => {
    const map = new Map<string, { title: string; activeCount: number; totalCount: number }>();
    for (const item of data?.items || []) {
      const title = item.quizTitle || 'Practice Assessment';
      const cur = map.get(title) || { title, activeCount: 0, totalCount: 0 };
      cur.totalCount++;
      if (item.status === 'active') cur.activeCount++;
      map.set(title, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.activeCount - a.activeCount);
  }, [data?.items]);

  const filteredItems = useMemo(() => {
    const list = (data?.items || []).filter((item) => {
      if (statusFilter === 'active' && item.status !== 'active') return false;
      if (statusFilter === 'mastered' && item.status !== 'mastered') return false;
      if (statusFilter === 'all' && item.status === 'dismissed') return false;
      if (quizFilter !== 'all' && (item.quizTitle || 'Practice Assessment') !== quizFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${item.question.questionEnglish || item.question.questionText || ''} ${item.question.questionHindi || ''} ${item.quizTitle} ${item.question.topic || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'most_missed') {
        if (b.wrongCount !== a.wrongCount) return b.wrongCount - a.wrongCount;
      }
      return (b.lastMissedAt || '').localeCompare(a.lastMissedAt || '');
    });
  }, [data?.items, statusFilter, quizFilter, searchQuery, sortBy]);

  const activeItems = useMemo(
    () => (data?.items || []).filter((it) => it.status === 'active'),
    [data?.items]
  );

  // Actions
  const handleStatusChange = async (questionId: string, nextStatus: 'active' | 'mastered' | 'dismissed') => {
    setActionBusyId(questionId);
    try {
      const res = await fetch(`${getApiBase()}/mistakes/${encodeURIComponent(questionId)}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.ok) {
        await fetchMistakes();
      }
    } finally {
      setActionBusyId(null);
    }
  };

  const handleDeleteMistake = async (questionId: string) => {
    const ok = await confirmDialog({
      title: 'Remove Mistake Entry',
      message: 'Remove this question from your Mistake Notebook?',
      confirmText: 'Remove',
      variant: 'danger',
    });
    if (!ok) return;
    setActionBusyId(questionId);
    try {
      const res = await fetch(`${getApiBase()}/mistakes/${encodeURIComponent(questionId)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        toast.success('Removed from Mistake Notebook.');
        await fetchMistakes();
      }
    } finally {
      setActionBusyId(null);
    }
  };

  const handleSaveToBookmarks = async (entry: MistakeEntry) => {
    if (!currentUser?.uid) return;
    setActionBusyId(`bm_${entry.questionId}`);
    try {
      const res = await fetch(`${getApiBase()}/bookmarks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          uid: currentUser.uid,
          questionId: entry.questionId,
          quizId: entry.quizId,
          quizTitle: entry.quizTitle,
          question: entry.question,
        }),
      });
      if (res.ok) {
        setBookmarkedIds((prev) => ({ ...prev, [entry.questionId]: true }));
        onBookmarkAdded?.();
      }
    } finally {
      setActionBusyId(null);
    }
  };

  // Start Re-Test
  const startRetest = (mode: 'all_active' | 'top_10' | 'filtered') => {
    let pool = activeItems;
    let label = 'All Active Mistakes';
    if (mode === 'filtered') {
      pool = filteredItems.filter((it) => it.status === 'active');
      if (pool.length === 0) pool = filteredItems;
      label = quizFilter !== 'all' ? quizFilter : 'Filtered Mistakes';
    } else if (mode === 'top_10') {
      pool = [...activeItems].sort((a, b) => b.wrongCount - a.wrongCount).slice(0, 10);
      label = 'Top 10 Most Missed';
    }

    if (pool.length === 0) return;

    const limited = (settings.shuffleQuestions && mode !== 'top_10' ? shuffleArray(pool) : [...pool]).slice(
      0,
      settings.maxQuestionsPerRetest
    );

    const prepared = limited.map((entry) => ({
      ...entry,
      shuffledOptions: settings.shuffleOptions ? shuffleArray(entry.question.options || []) : [...(entry.question.options || [])],
    }));

    setRetestItems(prepared);
    setRetestLabel(label);
    setRetestIndex(0);
    setRetestAnswers({});
    setRetestRevealed({});
    setRetestResult(null);
    setRetestStartedAt(new Date().toISOString());
    setRetestElapsedSec(0);
    if (settings.timerMode === 'total') {
      setRetestTimeLeftSec(prepared.length * settings.secondsPerQuestion);
    } else if (settings.timerMode === 'per_question') {
      setRetestTimeLeftSec(settings.secondsPerQuestion);
    } else {
      setRetestTimeLeftSec(null);
    }
    setRetestOpen(true);
  };

  // Timer tick during re-test
  useEffect(() => {
    if (!retestOpen || retestResult) {
      if (timerRef.current) window.clearInterval(timerRef.current);
      return;
    }
    timerRef.current = window.setInterval(() => {
      setRetestElapsedSec((s) => s + 1);
      if (settings.timerMode !== 'off') {
        setRetestTimeLeftSec((prev) => {
          if (prev === null) return null;
          if (prev <= 1) {
            if (settings.timerMode === 'per_question') {
              // Move to next question or finish
              setRetestIndex((idx) => (idx < retestItems.length - 1 ? idx + 1 : idx));
              return settings.secondsPerQuestion;
            }
            return 0;
          }
          return prev - 1;
        });
      }
    }, 1000);
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [retestOpen, retestResult, settings.timerMode, settings.secondsPerQuestion, retestItems.length]);

  // Reset per-question timer when question changes
  useEffect(() => {
    if (retestOpen && !retestResult && settings.timerMode === 'per_question') {
      setRetestTimeLeftSec(settings.secondsPerQuestion);
    }
  }, [retestIndex, retestOpen, retestResult, settings.timerMode, settings.secondsPerQuestion]);

  const handleSelectRetestOption = (entry: MistakeEntry, optId: string) => {
    const qId = entry.questionId;
    if (settings.lockOptionOnSelect && retestAnswers[qId]?.selectedOptionId) return;
    if (settings.revealMode === 'instant' && retestRevealed[qId]) return;

    const isMsq = entry.question.questionType === 'multiple_select' || (Array.isArray(entry.question.correctOptionIds) && entry.question.correctOptionIds.length > 1);
    if (isMsq) {
      setRetestAnswers((prev) => {
        const cur = prev[qId]?.selectedOptionIds || [];
        const exists = cur.includes(optId);
        const next = exists ? cur.filter((x) => x !== optId) : [...cur, optId];
        return { ...prev, [qId]: { selectedOptionIds: next } };
      });
    } else {
      setRetestAnswers((prev) => ({ ...prev, [qId]: { selectedOptionId: optId } }));
      if (settings.revealMode === 'instant') {
        setRetestRevealed((prev) => ({ ...prev, [qId]: true }));
      }
    }
  };

  const handleRevealMsqAnswer = (qId: string) => {
    setRetestRevealed((prev) => ({ ...prev, [qId]: true }));
  };

  const handleSubmitRetest = async () => {
    if (retestSubmitting || retestItems.length === 0) return;
    setRetestSubmitting(true);
    try {
      const answersPayload = retestItems.map((it) => ({
        questionId: it.questionId,
        selectedOptionId: retestAnswers[it.questionId]?.selectedOptionId || null,
        selectedOptionIds: retestAnswers[it.questionId]?.selectedOptionIds || [],
      }));
      const res = await fetch(`${getApiBase()}/mistakes/retest/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          quizFilter: retestLabel,
          timeSpentSeconds: retestElapsedSec,
          startedAt: retestStartedAt,
          answers: answersPayload,
        }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || 'Failed to submit Re-Test.');
      }
      const json = await res.json();
      setRetestResult({ session: json.session, evaluatedDetails: json.evaluatedDetails || [] });
      await fetchMistakes();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unable to submit Mistake Re-Test.');
    } finally {
      setRetestSubmitting(false);
    }
  };

  // Auto-submit if total timer hits 0
  useEffect(() => {
    if (retestOpen && !retestResult && !retestSubmitting && settings.timerMode === 'total' && retestTimeLeftSec === 0) {
      handleSubmitRetest();
    }
  }, [retestTimeLeftSec, retestOpen, retestResult, retestSubmitting, settings.timerMode]);

  if (loading && !data) {
    return <CardListSkeleton count={3} />;
  }

  if (error) {
    return (
      <div className="bg-rose-50 border border-rose-200 rounded-xl p-6 text-center">
        <AlertTriangle className="w-6 h-6 text-rose-600 mx-auto mb-2" />
        <p className="text-sm font-semibold text-rose-800">{error}</p>
        <button
          onClick={fetchMistakes}
          className="mt-3 px-4 py-2 text-xs font-semibold bg-white border border-rose-200 text-rose-700 rounded-lg hover:bg-rose-100"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!settings.enabled) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-10 text-center">
        <ShieldCheck className="w-8 h-8 text-slate-400 mx-auto mb-3" />
        <h3 className="text-base font-bold text-slate-800">Mistake Notebook is Currently Paused</h3>
        <p className="text-sm text-slate-500 mt-1">The administrator has temporarily paused Mistake Notebook practice.</p>
      </div>
    );
  }

  const stats = data?.stats || {
    activeCount: 0,
    masteredCount: 0,
    dismissedCount: 0,
    totalCount: 0,
    recoveryRate: 0,
    retestCount: 0,
    avgRetestAccuracy: 0,
  };

  return (
    <div className={`space-y-5 relative ${settings.preventCopy ? 'select-none' : ''}`}>
      {settings.forensicWatermark && currentUser && (
        <ForensicWatermark
          candidateName={currentUser.name || 'Student'}
          candidateEmail={currentUser.email || ''}
        />
      )}
      {settings.preventScreenshot && <ScreenshotBlurShield visible={isWindowBlurred} />}

      {/* Unified 4-Cell Ledger KPI Strip (Matches Dashboard KPI Strip 1:1) */}
      <div className="portal-card overflow-hidden grid grid-cols-2 lg:grid-cols-4 border-collapse">
        <div className="p-3.5 sm:p-5 space-y-1 border-b border-r lg:border-b-0 border-slate-200">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500">Needs Practice</div>
          <div className="text-2xl sm:text-3xl font-bold text-rose-600 tabular-nums">{stats.activeCount}</div>
          <div className="hidden sm:block text-[11px] text-slate-400">Active wrong questions</div>
        </div>
        <div className="p-3.5 sm:p-5 space-y-1 border-b lg:border-b-0 lg:border-r border-slate-200">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500">Mastered</div>
          <div className="text-2xl sm:text-3xl font-bold text-emerald-600 tabular-nums">{stats.masteredCount}</div>
          <div className="hidden sm:block text-[11px] text-slate-400">
            {settings.masteryThreshold}× correct in re-test
          </div>
        </div>
        <div className="p-3.5 sm:p-5 space-y-1 border-r border-slate-200">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500">Recovery Rate</div>
          <div className="text-2xl sm:text-3xl font-bold text-blue-700 tabular-nums">{stats.recoveryRate}%</div>
          <div className="hidden sm:block text-[11px] text-slate-400">Converted to mastery</div>
        </div>
        <div className="p-3.5 sm:p-5 space-y-1">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500">Re-Tests Done</div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">{stats.retestCount}</span>
            <span className="text-[11px] text-slate-500">Avg {stats.avgRetestAccuracy}%</span>
          </div>
        </div>
      </div>

      {/* 1-Click Re-Test Launch Bar — Unified Evalnium White Surface + Blue Accent */}
      <div className="portal-card border-l-4 border-l-blue-700 p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3.5 sm:gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700">Auto Mistake Re-Practice</span>
            {settings.timerMode !== 'off' && (
              <span className="text-[11px] bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md text-slate-600 font-medium">
                Timed ({settings.secondsPerQuestion}s/Q)
              </span>
            )}
          </div>
          <h3 className="text-[15px] sm:text-base font-bold mt-1 text-slate-900">
            {stats.activeCount > 0
              ? `Turn your ${stats.activeCount} past mistake${stats.activeCount > 1 ? 's' : ''} into exam-day strengths`
              : 'All caught up — zero pending mistakes!'}
          </h3>
          <p className="hidden sm:block text-xs text-slate-500 mt-0.5">
            Answer a question right {settings.masteryThreshold} time{settings.masteryThreshold > 1 ? 's' : ''} in a row to mark it Mastered. Does not affect official rankings.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 shrink-0">
          <button
            onClick={() => startRetest('all_active')}
            disabled={activeItems.length === 0}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-40 disabled:cursor-not-allowed text-white text-[13px] font-semibold transition-colors cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current shrink-0" />
            Start Re-Test ({Math.min(activeItems.length, settings.maxQuestionsPerRetest)} Qs)
          </button>
          <div className="flex items-center gap-2">
            {activeItems.length > 10 && (
              <button
                onClick={() => startRetest('top_10')}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 text-xs font-semibold transition-colors cursor-pointer"
              >
                Top 10 Missed
              </button>
            )}
            {(data?.recentSessions?.length || 0) > 0 && (
              <button
                onClick={() => setShowHistory((v) => !v)}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
              >
                <History className="w-3.5 h-3.5 shrink-0 text-slate-500" />
                History ({data?.recentSessions.length})
              </button>
            )}
          </div>
        </div>
      </div>

      {/* AI Exam-Night Revision Flashcards */}
      <AiMistakeFlashcardsCard activeMistakeCount={stats.activeCount} />

      {/* Collapsible Re-Test History */}
      {showHistory && (data?.recentSessions?.length || 0) > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600">Recent Mistake Re-Test Sessions</span>
            <button onClick={() => setShowHistory(false)} className="text-slate-400 hover:text-slate-600">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-100">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Scope</th>
                  <th className="px-4 py-2.5 font-semibold">Score</th>
                  <th className="px-4 py-2.5 font-semibold">Accuracy</th>
                  <th className="px-4 py-2.5 font-semibold">Mastered</th>
                  <th className="px-4 py-2.5 font-semibold">Time</th>
                  <th className="px-4 py-2.5 font-semibold">Completed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data?.recentSessions.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-medium text-slate-800">{s.quizFilter}</td>
                    <td className="px-4 py-2.5 font-semibold text-slate-900">{s.correctCount}/{s.totalQuestions}</td>
                    <td className="px-4 py-2.5">
                      <span className={`px-2 py-0.5 rounded-full font-bold ${s.accuracy >= 70 ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                        {s.accuracy}%
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-emerald-600">+{s.masteredCount}</td>
                    <td className="px-4 py-2.5 text-slate-500">{formatDuration(s.timeSpentSeconds)}</td>
                    <td className="px-4 py-2.5 text-slate-500">
                      {s.completedAt ? new Date(s.completedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="bg-white rounded-xl sm:rounded-xl border border-slate-200 p-3 sm:p-3.5 flex flex-col lg:flex-row gap-2.5 sm:gap-3 items-stretch lg:items-center justify-between">
        <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-1.5">
          {([
            { id: 'active', label: `Needs Practice (${stats.activeCount})`, shortLabel: `Active (${stats.activeCount})` },
            { id: 'mastered', label: `Mastered (${stats.masteredCount})`, shortLabel: `Mastered (${stats.masteredCount})` },
            { id: 'all', label: `All (${stats.activeCount + stats.masteredCount})`, shortLabel: `All (${stats.activeCount + stats.masteredCount})` },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setStatusFilter(tab.id)}
              className={`px-2 sm:px-3 py-2 sm:py-1.5 rounded-lg text-[12px] font-semibold transition-colors text-center truncate cursor-pointer ${
                statusFilter === tab.id
                  ? 'bg-blue-700 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <span className="sm:hidden">{tab.shortLabel}</span>
              <span className="hidden sm:inline">{tab.label}</span>
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 min-w-0">
          <div className="relative flex-1 min-w-0 sm:min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search wrong questions..."
              className="w-full pl-8 pr-3 py-2 sm:py-1.5 text-[13px] sm:text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-indigo-400"
            />
          </div>

          <div className="grid grid-cols-2 sm:flex items-center gap-2 min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0 hidden sm:block" />
              <select
                value={quizFilter}
                onChange={(e) => setQuizFilter(e.target.value)}
                className="w-full sm:w-auto text-[13px] sm:text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2 sm:py-1.5 text-slate-700 sm:max-w-[200px] min-w-0"
              >
                <option value="all">All Exams</option>
                {quizOptions.map((q) => (
                  <option key={q.title} value={q.title}>
                    {q.title} ({q.activeCount})
                  </option>
                ))}
              </select>
            </div>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'most_missed' | 'recent')}
              className="w-full sm:w-auto text-[13px] sm:text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2 sm:py-1.5 text-slate-700 min-w-0"
            >
              <option value="most_missed">Most Missed First</option>
              <option value="recent">Recent First</option>
            </select>
          </div>

          {quizFilter !== 'all' && filteredItems.length > 0 && (
            <button
              onClick={() => startRetest('filtered')}
              className="inline-flex items-center justify-center gap-1 px-3 py-2 sm:py-1.5 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-semibold hover:bg-indigo-100"
            >
              <Play className="w-3 h-3 fill-current" /> Re-Test Exam
            </button>
          )}
        </div>
      </div>

      {/* Empty State */}
      {filteredItems.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center">
          <CheckCircle2 className="w-9 h-9 text-emerald-500 mx-auto mb-3" />
          <h3 className="text-base font-bold text-slate-900">
            {statusFilter === 'active'
              ? 'No Pending Mistakes Here'
              : 'No Matching Questions Found'}
          </h3>
          <p className="text-xs sm:text-sm text-slate-500 mt-1 max-w-md mx-auto">
            {statusFilter === 'active'
              ? 'Any questions you get wrong in upcoming exams will automatically appear here for 1-click re-practice.'
              : 'Try clearing your search or switching status filters.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredItems.slice(0, visibleLimit).map((entry, idx) => {
            const q = entry.question;
            const wrongSelectedSet = new Set(
              (entry.lastSelectedOption || '')
                .split(',')
                .map((x) => x.trim().toUpperCase())
                .filter((x) => x && x !== 'SKIPPED')
            );

            return (
              <div
                key={entry.id}
                className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3.5"
              >
                {/* Card Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                      #{idx + 1}
                    </span>
                    <span className="text-xs font-semibold text-indigo-700 bg-indigo-50 px-2.5 py-0.5 rounded-md">
                      {entry.quizTitle}
                    </span>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200">
                      Missed {entry.wrongCount}×
                    </span>
                    {entry.status === 'mastered' ? (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Mastered
                      </span>
                    ) : entry.consecutiveCorrect > 0 ? (
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200">
                        Streak {entry.consecutiveCorrect}/{settings.masteryThreshold}
                      </span>
                    ) : null}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Last missed: {entry.lastMissedAt ? new Date(entry.lastMissedAt).toLocaleDateString('en-IN') : '—'}
                  </div>
                </div>

                {/* Question Stem */}
                <div className="text-sm sm:text-[15px] font-semibold text-slate-900 leading-relaxed">
                  <FormattedQuestionStem text={q.questionEnglish || q.questionText || ''} />
                  {q.questionHindi && (
                    <div className="mt-2 pt-2 border-t border-slate-100 text-slate-700 font-medium text-sm">
                      <FormattedQuestionStem text={q.questionHindi} />
                    </div>
                  )}
                </div>

                {/* Options */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(q.options || []).map((opt) => {
                    const isRight = isCorrectOptionId(q, opt.id);
                    const wasWrongChoice = !isRight && wrongSelectedSet.has(String(opt.id).trim().toUpperCase());
                    return (
                      <div
                        key={opt.id}
                        className={`px-3 py-2.5 rounded-xl border text-xs sm:text-sm flex items-start gap-2.5 ${
                          isRight
                            ? 'bg-emerald-50/70 border-emerald-300 text-emerald-950 font-semibold'
                            : wasWrongChoice
                            ? 'bg-rose-50/70 border-rose-300 text-rose-950'
                            : 'bg-slate-50/60 border-slate-200 text-slate-700'
                        }`}
                      >
                        <span
                          className={`w-6 h-6 rounded-md flex items-center justify-center text-xs font-bold shrink-0 ${
                            isRight
                              ? 'bg-emerald-600 text-white'
                              : wasWrongChoice
                              ? 'bg-rose-600 text-white'
                              : 'bg-white border border-slate-300 text-slate-600'
                          }`}
                        >
                          {opt.id}
                        </span>
                        <div className="flex-1 min-w-0">
                          <span>{opt.text}</span>
                          {isRight && (
                            <span className="ml-2 text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                              Correct
                            </span>
                          )}
                          {wasWrongChoice && (
                            <span className="ml-2 text-[11px] font-bold uppercase tracking-wider text-rose-700">
                              Your Choice
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Answer & Explanation */}
                {(q.explanationEnglish || q.explanation) && (
                  <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 text-xs text-slate-700 leading-relaxed">
                    <span className="font-bold text-slate-900 mr-1.5">
                      Explanation{hasAnswerKey(q) ? ` (Answer: ${formatCorrectOptionIds(q)})` : ''}:
                    </span>
                    {q.explanationEnglish || q.explanation}
                  </div>
                )}

                {/* AI Question Tutor ("Explain My Mistake") */}
                <AiExplainButton
                  questionId={entry.questionId}
                  questionText={q.questionEnglish || q.questionText || ''}
                  options={q.options || []}
                  correctOptionId={formatCorrectOptionIds(q) || q.correctOptionId}
                  selectedOptionId={entry.lastSelectedOption}
                />

                {/* Action Footer */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => handleSaveToBookmarks(entry)}
                      disabled={bookmarkedIds[entry.questionId] || actionBusyId === `bm_${entry.questionId}`}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                        bookmarkedIds[entry.questionId]
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {bookmarkedIds[entry.questionId] ? (
                        <>
                          <BookmarkCheck className="w-3.5 h-3.5" /> Saved to Revision
                        </>
                      ) : (
                        <>
                          <Bookmark className="w-3.5 h-3.5" /> Save to Bookmarks
                        </>
                      )}
                    </button>

                    {onNavigateToDoubts && (
                      <button
                        onClick={() => onNavigateToDoubts(entry.quizId, entry.questionId)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
                      >
                        <MessageSquare className="w-3.5 h-3.5" /> Ask Doubt
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {entry.status !== 'mastered' ? (
                      <button
                        onClick={() => handleStatusChange(entry.questionId, 'mastered')}
                        disabled={actionBusyId === entry.questionId}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Mark Mastered
                      </button>
                    ) : (
                      <button
                        onClick={() => handleStatusChange(entry.questionId, 'active')}
                        disabled={actionBusyId === entry.questionId}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-50 border border-amber-200 text-amber-700 hover:bg-amber-100"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Practice Again
                      </button>
                    )}

                    {settings.allowStudentDismiss && (
                      <button
                        onClick={() => handleDeleteMistake(entry.questionId)}
                        disabled={actionBusyId === entry.questionId}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-500 hover:text-rose-600 hover:bg-rose-50"
                        title="Remove from Mistake Notebook"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {filteredItems.length > visibleLimit && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={() => setVisibleLimit((n) => n + 15)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Load More Mistakes ({filteredItems.length - visibleLimit} remaining)
              </button>
            </div>
          )}
        </div>
      )}

      {/* 1-Click Mistake Re-Test Modal */}
      {retestOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-2 sm:p-4">
          <div className="bg-white w-full max-w-3xl max-h-[92dvh] rounded-xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50">
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-600">
                  Mistake Re-Practice Session
                </div>
                <div className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                  {retestLabel} {!retestResult && `• Q ${retestIndex + 1}/${retestItems.length}`}
                </div>
              </div>
              <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                {!retestResult && (
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs font-bold text-slate-700">
                    <Clock className="w-3.5 h-3.5 text-indigo-600" />
                    {retestTimeLeftSec !== null ? formatDuration(retestTimeLeftSec) : formatDuration(retestElapsedSec)}
                  </div>
                )}
                <button
                  onClick={() => setRetestOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
                  title="Close Re-Test"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              {retestResult ? (
                <div className="space-y-5">
                  <div className="bg-slate-900 text-white rounded-xl p-5 grid grid-cols-2 sm:grid-cols-4 gap-4 text-center">
                    <div>
                      <div className="text-[11px] uppercase tracking-wider text-slate-400">Score</div>
                      <div className="text-2xl font-bold mt-1">
                        {retestResult.session.correctCount}/{retestResult.session.totalQuestions}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] uppercase tracking-wider text-slate-400">Accuracy</div>
                      <div className="text-2xl font-bold text-indigo-300 mt-1">{retestResult.session.accuracy}%</div>
                    </div>
                    <div>
                      <div className="text-[11px] uppercase tracking-wider text-slate-400">Mastered</div>
                      <div className="text-2xl font-bold text-emerald-400 mt-1">+{retestResult.session.masteredCount}</div>
                    </div>
                    <div>
                      <div className="text-[11px] uppercase tracking-wider text-slate-400">Time</div>
                      <div className="text-2xl font-bold mt-1">{formatDuration(retestResult.session.timeSpentSeconds)}</div>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Question-by-Question Review</h4>
                    {retestItems.map((item, i) => {
                      const detail = retestResult.evaluatedDetails.find((d) => d.questionId === item.questionId);
                      const isOk = detail?.isCorrect;
                      return (
                        <div key={item.questionId} className="rounded-xl border border-slate-200 p-3.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-700">Q{i + 1} • {item.quizTitle}</span>
                            {isOk ? (
                              <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                {detail?.nextStatus === 'mastered' ? 'Correct • Mastered' : `Correct (${detail?.consecutiveCorrect}/${settings.masteryThreshold})`}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full">
                                <XCircle className="w-3.5 h-3.5" /> Still Needs Practice
                              </span>
                            )}
                          </div>
                          <div className="text-xs sm:text-sm font-medium text-slate-900">
                            <FormattedQuestionStem text={item.question.questionEnglish || item.question.questionText || ''} />
                          </div>
                          <div className="text-xs text-slate-600 flex flex-wrap gap-3">
                            <span>Your Answer: <strong>{detail?.selected || 'Skipped'}</strong></span>
                            <span className="text-emerald-700">Correct: <strong>{formatCorrectOptionIds(item.question)}</strong></span>
                          </div>
                          {(item.question.explanationEnglish || item.question.explanation) && (
                            <p className="text-xs text-slate-600 bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                              {item.question.explanationEnglish || item.question.explanation}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (() => {
                const current = retestItems[retestIndex];
                if (!current) return null;
                const q = current.question;
                const isMsq = q.questionType === 'multiple_select' || (Array.isArray(q.correctOptionIds) && q.correctOptionIds.length > 1);
                const ans = retestAnswers[current.questionId];
                const isRevealed = settings.revealMode === 'instant' && Boolean(retestRevealed[current.questionId]);

                return (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="px-2.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold">{current.quizTitle}</span>
                      <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 font-semibold">Previously Missed {current.wrongCount}×</span>
                      {isMsq && (
                        <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 font-semibold">Multiple Select (MSQ)</span>
                      )}
                    </div>

                    <div className="text-sm sm:text-base font-semibold text-slate-900 leading-relaxed">
                      <FormattedQuestionStem text={q.questionEnglish || q.questionText || ''} />
                      {q.questionHindi && (
                        <div className="mt-2 pt-2 border-t border-slate-100 text-sm text-slate-700 font-medium">
                          <FormattedQuestionStem text={q.questionHindi} />
                        </div>
                      )}
                    </div>

                    <div className="space-y-2.5">
                      {current.shuffledOptions.map((opt) => {
                        const isSelected = isMsq
                          ? (ans?.selectedOptionIds || []).includes(opt.id)
                          : ans?.selectedOptionId === opt.id;
                        const isRight = isCorrectOptionId(q, opt.id);

                        let cls = 'bg-white border-slate-200 hover:border-indigo-300 text-slate-800';
                        if (isRevealed) {
                          if (isRight) cls = 'bg-emerald-50 border-emerald-400 text-emerald-950 font-semibold';
                          else if (isSelected) cls = 'bg-rose-50 border-rose-400 text-rose-950';
                          else cls = 'bg-slate-50 border-slate-200 text-slate-500';
                        } else if (isSelected) {
                          cls = 'bg-indigo-50 border-indigo-500 text-indigo-950 font-semibold';
                        }

                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => handleSelectRetestOption(current, opt.id)}
                            className={`w-full text-left px-3.5 py-3 rounded-xl border transition-all flex items-start gap-3 text-xs sm:text-sm ${cls}`}
                          >
                            <span className={`w-6 h-6 rounded-md flex items-center justify-center text-xs font-bold shrink-0 ${
                              isRevealed && isRight
                                ? 'bg-emerald-600 text-white'
                                : isRevealed && isSelected && !isRight
                                ? 'bg-rose-600 text-white'
                                : isSelected
                                ? 'bg-blue-700 text-white'
                                : 'bg-slate-100 text-slate-700'
                            }`}>
                              {opt.id}
                            </span>
                            <span className="flex-1">{opt.text}</span>
                          </button>
                        );
                      })}
                    </div>

                    {isMsq && settings.revealMode === 'instant' && !isRevealed && (ans?.selectedOptionIds?.length || 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => handleRevealMsqAnswer(current.questionId)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                      >
                        <Eye className="w-3.5 h-3.5" /> Check Answer
                      </button>
                    )}

                    {isRevealed && (
                      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-xs text-slate-700 space-y-1">
                        <div className="font-bold text-slate-900">
                          Correct Answer: {formatCorrectOptionIds(q)}
                        </div>
                        {(q.explanationEnglish || q.explanation) && (
                          <p className="leading-relaxed">{q.explanationEnglish || q.explanation}</p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Modal Footer */}
            <div className="px-4 sm:px-6 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2 sm:gap-3">
              {retestResult ? (
                <button
                  onClick={() => setRetestOpen(false)}
                  className="w-full sm:w-auto sm:ml-auto px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs sm:text-sm font-bold hover:bg-slate-800"
                >
                  Back to Mistake Notebook
                </button>
              ) : (
                <>
                  <button
                    onClick={() => setRetestIndex((i) => Math.max(0, i - 1))}
                    disabled={retestIndex === 0}
                    className="inline-flex items-center gap-1 px-3 sm:px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 disabled:opacity-40 shrink-0"
                  >
                    <ChevronLeft className="w-4 h-4" /> <span className="hidden sm:inline">Previous</span><span className="sm:hidden">Prev</span>
                  </button>

                  <div className="text-[11px] sm:text-xs text-slate-500 font-medium text-center truncate">
                    {Object.keys(retestAnswers).length} / {retestItems.length} answered
                  </div>

                  {retestIndex < retestItems.length - 1 ? (
                    <button
                      onClick={() => setRetestIndex((i) => Math.min(retestItems.length - 1, i + 1))}
                      className="inline-flex items-center gap-1 px-3.5 sm:px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 shrink-0"
                    >
                      Next <ChevronRight className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      onClick={handleSubmitRetest}
                      disabled={retestSubmitting}
                      className="inline-flex items-center gap-1.5 px-3.5 sm:px-5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-50 shrink-0"
                    >
                      {retestSubmitting ? 'Saving...' : 'Finish & Save'}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
