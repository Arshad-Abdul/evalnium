import React, { useCallback, useEffect, useState } from 'react';
import {
  Flame,
  Shield,
  CheckCircle2,
  XCircle,
  ChevronLeft,
  ChevronRight,
  Bookmark,
  Share2,
  Check,
  Calendar,
  LogIn,
  Languages,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { QotdItem, QotdSettings, QotdTodayPayload, UserStreakSummary } from '../../types/qotd';

interface DailyQuestionCardProps {
  placement: 'top' | 'above_folders';
  onRequireAuth?: () => void;
}

const GUEST_STORAGE_KEY = 'evalnium_qotd_guest_v1';
const DISMISSED_DATE_KEY = 'evalnium_qotd_dismissed_date_v1';

interface GuestSavedAnswer {
  selectedOptionId: string;
  isCorrect: boolean;
  correctOptionId: string;
  explanationEnglish?: string | null;
  explanationHindi?: string | null;
}

function readGuestAnswers(): Record<string, GuestSavedAnswer> {
  try {
    const raw = localStorage.getItem(GUEST_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveGuestAnswer(qotdId: string, ans: GuestSavedAnswer) {
  try {
    const all = readGuestAnswers();
    all[qotdId] = ans;
    // Keep only last 40 entries so localStorage stays tiny
    const keys = Object.keys(all);
    if (keys.length > 40) {
      for (const k of keys.slice(0, keys.length - 40)) delete all[k];
    }
    localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(all));
  } catch { }
}

function formatDisplayDate(dateStr: string, todayDate: string): string {
  if (!dateStr) return '';
  if (dateStr === todayDate) return 'Today';
  const d = new Date(`${dateStr}T00:00:00Z`);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

export const DailyQuestionCard: React.FC<DailyQuestionCardProps> = ({ placement, onRequireAuth }) => {
  const { currentUser } = useAuth();
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<QotdSettings | null>(null);
  const [todayDate, setTodayDate] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [archiveDates, setArchiveDates] = useState<string[]>([]);
  const [items, setItems] = useState<QotdItem[]>([]);
  const [streak, setStreak] = useState<UserStreakSummary | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [lang, setLang] = useState<'en' | 'hi'>('en');
  const [copiedShare, setCopiedShare] = useState(false);
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(new Set());
  const [savingBookmarkId, setSavingBookmarkId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dismissedForToday, setDismissedForToday] = useState<boolean>(false);
  const [isCollapsedCompleted, setIsCollapsedCompleted] = useState<boolean>(false);

  const handleDismissToday = () => {
    setDismissedForToday(true);
    try {
      if (todayDate) localStorage.setItem(DISMISSED_DATE_KEY, todayDate);
    } catch { }
  };

  const loadDay = useCallback(async (targetDate?: string) => {
    try {
      const qs = targetDate ? `?date=${encodeURIComponent(targetDate)}` : '';
      const res = await fetch(`/api/qotd/today${qs}`, { credentials: 'include', cache: 'no-store' });
      if (!res.ok) return;
      const data: QotdTodayPayload = await res.json();
      setSettings(data.settings);
      setTodayDate(data.todayDate);
      setSelectedDate(data.selectedDate);
      setArchiveDates(Array.isArray(data.archiveDates) ? data.archiveDates : []);
      setStreak(data.streak || null);

      try {
        if (localStorage.getItem(DISMISSED_DATE_KEY) === data.todayDate) {
          setDismissedForToday(true);
        }
      } catch { }

      const guestMap = !currentUser ? readGuestAnswers() : {};
      const hydrated = (Array.isArray(data.items) ? data.items : []).map((item) => {
        if (item.userAnswer) return item;
        const g = guestMap[item.id];
        if (!g) return item;
        return {
          ...item,
          correctOptionId: g.correctOptionId,
          explanationEnglish: g.explanationEnglish ?? item.explanationEnglish,
          explanationHindi: g.explanationHindi ?? item.explanationHindi,
          userAnswer: {
            selectedOptionId: g.selectedOptionId,
            isCorrect: g.isCorrect,
            answeredAt: new Date().toISOString(),
          },
        };
      });
      setItems(hydrated);
      // Start on first unanswered question; if all today's questions are already answered on load, collapse cleanly
      const firstUnansweredIdx = hydrated.findIndex((it) => !it.userAnswer);
      if (!targetDate && hydrated.length > 0 && firstUnansweredIdx === -1) {
        setIsCollapsedCompleted(true);
        setActiveIndex(0);
      } else {
        setIsCollapsedCompleted(false);
        setActiveIndex(firstUnansweredIdx >= 0 ? firstUnansweredIdx : 0);
      }
      setErrorMsg(null);
    } catch {
      // Silent fail so Home Catalog is never disrupted
    } finally {
      setLoading(false);
    }
  }, [currentUser]);

  useEffect(() => {
    loadDay();
  }, [loadDay]);

  if (loading || dismissedForToday || !settings || !settings.enabled || settings.placement !== placement || items.length === 0) {
    return null;
  }

  const answeredCount = items.filter((it) => Boolean(it.userAnswer)).length;
  const correctTotal = items.filter((it) => it.userAnswer?.isCorrect).length;

  // Ultra-compact 1-line bar when all today's questions are already completed (user can Review or Close for today)
  if (isCollapsedCompleted && selectedDate === todayDate) {
    return (
      <div className="portal-card border-l-4 border-l-emerald-600 bg-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span className="font-bold text-slate-900">
            {settings.heading} Completed ({correctTotal}/{items.length})
          </span>
          {currentUser && streak && streak.currentStreak > 0 && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 font-mono text-[10.5px] font-bold">
              <Flame className="w-3 h-3 text-amber-600 fill-amber-500" />
              {streak.currentStreak}d Streak
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setIsCollapsedCompleted(false)}
            className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 cursor-pointer"
          >
            Review Answers
          </button>
          <button
            type="button"
            onClick={handleDismissToday}
            className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            title="Hide for today"
            aria-label="Hide daily questions for today"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  const currentItem = items[Math.min(activeIndex, items.length - 1)];
  if (!currentItem) return null;

  const isAnswered = Boolean(currentItem.userAnswer);
  const hasHindi = Boolean(currentItem.questionHindi && currentItem.questionHindi.trim());

  const handleSelectOption = async (optionId: string) => {
    if (isAnswered || submittingId) return;
    if (!currentUser && !settings.allowGuests) {
      onRequireAuth?.();
      return;
    }

    setSubmittingId(currentItem.id);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/qotd/answer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ qotdId: currentItem.id, selectedOptionId: optionId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401) {
          onRequireAuth?.();
          return;
        }
        setErrorMsg(data.error || 'Could not record your answer. Please try again.');
        return;
      }

      if (!currentUser) {
        saveGuestAnswer(currentItem.id, {
          selectedOptionId: data.selectedOptionId,
          isCorrect: Boolean(data.isCorrect),
          correctOptionId: data.correctOptionId,
          explanationEnglish: data.explanationEnglish,
          explanationHindi: data.explanationHindi,
        });
      }

      setItems((prev) =>
        prev.map((it) =>
          it.id === currentItem.id
            ? {
                ...it,
                correctOptionId: data.correctOptionId,
                explanationEnglish: data.explanationEnglish,
                explanationHindi: data.explanationHindi,
                stats: data.stats || it.stats,
                userAnswer: {
                  selectedOptionId: data.selectedOptionId,
                  isCorrect: Boolean(data.isCorrect),
                  answeredAt: new Date().toISOString(),
                },
              }
            : it
        )
      );
      if (data.streak) {
        setStreak(data.streak);
      }
    } catch {
      setErrorMsg('Network error. Please try again.');
    } finally {
      setSubmittingId(null);
    }
  };

  const handleSaveToRevision = async () => {
    if (!currentUser) {
      onRequireAuth?.();
      return;
    }
    if (bookmarkedIds.has(currentItem.id) || savingBookmarkId) return;
    setSavingBookmarkId(currentItem.id);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/bookmarks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          uid: currentUser.uid,
          quizId: `qotd_${currentItem.scheduledDate}`,
          quizTitle: `Daily Question (${currentItem.scheduledDate})`,
          questionId: currentItem.sourceQuestionId || currentItem.id,
          question: {
            id: currentItem.sourceQuestionId || currentItem.id,
            questionText: currentItem.questionEnglish,
            questionEnglish: currentItem.questionEnglish,
            questionHindi: currentItem.questionHindi || undefined,
            options: currentItem.options,
            correctOptionId: currentItem.correctOptionId || '',
            correctOptionIds: currentItem.correctOptionId ? [currentItem.correctOptionId] : undefined,
            explanation: currentItem.explanationEnglish || undefined,
            explanationEnglish: currentItem.explanationEnglish || undefined,
            explanationHindi: currentItem.explanationHindi || undefined,
            topic: currentItem.topic,
          },
        }),
      });
      if (res.ok) {
        setBookmarkedIds((prev) => new Set(prev).add(currentItem.id));
      } else {
        const d = await res.json().catch(() => ({}));
        setErrorMsg(d.error || 'Could not save to Revision Hub. Please try again.');
      }
    } catch {
      setErrorMsg('Network error while saving to Revision Hub.');
    } finally {
      setSavingBookmarkId(null);
    }
  };

  const buildShareText = () => {
    const streakNote = currentUser && streak && streak.currentStreak > 1 ? ` (${streak.currentStreak}-day streak)` : '';
    if (answeredCount === items.length && items.length > 0) {
      return `I scored ${correctTotal}/${items.length} on today's Evalnium LIS Daily Challenge${streakNote}!\n\nTry today's free UGC NET LIS & Librarian questions on Evalnium:\nhttps://evalnium.com/`;
    }
    const optsText = currentItem.options.map((o) => `(${o.id}) ${o.text}`).join('\n');
    return `LIS Question of the Day (${currentItem.scheduledDate})\n\nQ. ${currentItem.questionEnglish}\n\n${optsText}\n\nSolve & check explanation on Evalnium: https://evalnium.com/`;
  };

  const handleShare = async () => {
    const text = buildShareText();
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Evalnium LIS Question of the Day', text, url: 'https://evalnium.com/' });
        return;
      }
    } catch { }
    try {
      await navigator.clipboard.writeText(text);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2200);
    } catch { }
  };

  const handleWhatsAppShare = () => {
    const text = buildShareText();
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  const questionDisplay = lang === 'hi' && hasHindi ? currentItem.questionHindi! : currentItem.questionEnglish;
  const explanationDisplay =
    lang === 'hi' && currentItem.explanationHindi
      ? currentItem.explanationHindi
      : (currentItem.explanationEnglish || currentItem.explanationHindi || null);

  return (
    <section aria-label={settings.heading} className="portal-card border-l-4 border-l-indigo-600 bg-white p-4 sm:p-5 space-y-3.5">
      {/* Top Bar: Heading + Date/Archive + Streak Pill */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">
            {settings.heading}
          </span>
          <span className="text-slate-300">·</span>
          <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-500">
            <Calendar className="w-3 h-3 text-slate-400" />
            <span>{formatDisplayDate(selectedDate, todayDate)}</span>
          </span>
          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200/80 text-[10.5px] font-medium truncate max-w-[180px] sm:max-w-xs">
            {currentItem.topic}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {hasHindi && (
            <button
              type="button"
              onClick={() => setLang((l) => (l === 'en' ? 'hi' : 'en'))}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[10.5px] font-semibold text-slate-700 cursor-pointer"
              title="Switch language"
            >
              <Languages className="w-3 h-3 text-indigo-600" />
              <span>{lang === 'en' ? 'हिन्दी' : 'EN'}</span>
            </button>
          )}

          {currentUser && streak ? (
            <div
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold"
              title={`Best Streak: ${streak.longestStreak} days · Total QOTD solved: ${streak.totalQotdSolved}`}
            >
              <Flame className={`w-3.5 h-3.5 ${streak.currentStreak > 0 ? 'text-amber-600 fill-amber-500' : 'text-slate-400'}`} />
              <span className="font-mono font-bold tabular-nums">{streak.currentStreak}d</span>
              <span className="hidden sm:inline text-[10.5px] text-amber-700">Streak</span>
              {streak.shieldAvailable && (
                <span title="Weekly Streak Shield active (protects 1 missed day)">
                  <Shield className="w-3 h-3 text-indigo-600" />
                </span>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onRequireAuth?.()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-50 hover:bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-600 cursor-pointer transition-colors"
            >
              <LogIn className="w-3 h-3 text-indigo-600" />
              <span>Sign in for Streak</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleDismissToday}
            className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            title="Hide for today"
            aria-label="Close daily questions for today"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Optional Past 7-Day Archive Switcher & Multi-Question Step Indicator */}
      {(items.length > 1 || (settings.showArchive && archiveDates.length > 1)) && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          {items.length > 1 ? (
            <div className="flex items-center gap-1.5">
              <span className="font-mono font-semibold text-slate-500 mr-1">
                Q.{activeIndex + 1}/{items.length}
              </span>
              {items.map((it, idx) => {
                const isCur = idx === activeIndex;
                const ans = it.userAnswer;
                return (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    className={`w-6 h-6 rounded-md font-mono text-[10.5px] font-bold border transition-colors cursor-pointer ${
                      isCur
                        ? 'bg-slate-900 text-white border-slate-900'
                        : ans
                          ? ans.isCorrect
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          ) : (
            <div />
          )}

          {settings.showArchive && archiveDates.length > 1 && (
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {archiveDates.slice(0, 5).map((dt) => (
                <button
                  key={dt}
                  type="button"
                  onClick={() => loadDay(dt)}
                  className={`px-2 py-0.5 rounded text-[10.5px] font-medium border whitespace-nowrap cursor-pointer transition-colors ${
                    dt === selectedDate
                      ? 'bg-indigo-50 text-indigo-700 border-indigo-200 font-semibold'
                      : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {formatDisplayDate(dt, todayDate)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Question Text */}
      <p className="text-sm sm:text-[15px] font-semibold text-slate-900 leading-relaxed whitespace-pre-line">
        {questionDisplay}
      </p>

      {/* Options Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {currentItem.options.map((opt) => {
          const isSelected = currentItem.userAnswer?.selectedOptionId === opt.id;
          const isCorrectOpt = isAnswered && currentItem.correctOptionId === opt.id;
          const isWrongSelected = isAnswered && isSelected && !isCorrectOpt;
          const optTotal = currentItem.stats?.totalResponses || 0;
          const optCount = currentItem.stats?.optionCounts?.[opt.id] || 0;
          const optPct = isAnswered && settings.showCommunityStats && optTotal > 0 ? Math.round((optCount / optTotal) * 100) : null;

          return (
            <button
              key={opt.id}
              type="button"
              disabled={isAnswered || submittingId === currentItem.id}
              onClick={() => handleSelectOption(opt.id)}
              className={`text-left px-3 py-2.5 rounded-lg border text-xs sm:text-[13px] transition-all flex items-center justify-between gap-2.5 ${
                isCorrectOpt
                  ? 'bg-emerald-50 border-emerald-400 text-emerald-950 font-semibold'
                  : isWrongSelected
                    ? 'bg-rose-50 border-rose-400 text-rose-950 font-semibold'
                    : isAnswered
                      ? 'bg-slate-50/70 border-slate-200 text-slate-500'
                      : 'bg-white border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/30 text-slate-800 cursor-pointer'
              }`}
            >
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <span
                  className={`w-5 h-5 rounded font-mono text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5 ${
                    isCorrectOpt
                      ? 'bg-emerald-600 text-white'
                      : isWrongSelected
                        ? 'bg-rose-600 text-white'
                        : 'bg-slate-100 text-slate-700 border border-slate-200'
                  }`}
                >
                  {opt.id}
                </span>
                <span className="leading-snug break-words">
                  {lang === 'hi' && opt.textHindi ? opt.textHindi : opt.text}
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {optPct !== null && (
                  <span className="font-mono text-[10px] text-slate-500">{optPct}%</span>
                )}
                {isCorrectOpt && <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
                {isWrongSelected && <XCircle className="w-4 h-4 text-rose-600" />}
              </div>
            </button>
          );
        })}
      </div>

      {errorMsg && (
        <p className="text-xs font-semibold text-rose-600">{errorMsg}</p>
      )}

      {/* Instant Feedback & Explanation */}
      {isAnswered && (
        <div
          className={`p-3 rounded-lg border text-xs space-y-1.5 ${
            currentItem.userAnswer?.isCorrect
              ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
              : 'bg-slate-50 border-slate-200 text-slate-800'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
            <span>
              {currentItem.userAnswer?.isCorrect
                ? 'Correct Answer'
                : `Incorrect — Correct Option is (${currentItem.correctOptionId})`}
            </span>
            {answeredCount === items.length && (
              <div className="flex items-center gap-2">
                {items.length > 1 && (
                  <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-800">
                    Score: {correctTotal}/{items.length}
                  </span>
                )}
                {selectedDate === todayDate && (
                  <button
                    type="button"
                    onClick={handleDismissToday}
                    className="px-2.5 py-0.5 rounded bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold cursor-pointer"
                  >
                    Done &amp; Hide
                  </button>
                )}
              </div>
            )}
          </div>
          {explanationDisplay && (
            <p className="text-slate-700 leading-relaxed whitespace-pre-line">{explanationDisplay}</p>
          )}
          {!currentUser && onRequireAuth && (
            <div className="mt-2.5 pt-2.5 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-slate-600">
                Sign in free to save your Daily Streak, Mistake Notebook &amp; full CBT scorecards.
              </span>
              <button
                type="button"
                onClick={onRequireAuth}
                className="px-2.5 py-1 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold transition-colors cursor-pointer shrink-0"
              >
                Sign In Free
              </button>
            </div>
          )}
        </div>
      )}

      {/* Footer Strip: Community Stats + Actions + Multi-Q Navigation */}
      <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="text-slate-500 font-medium">
          {settings.showCommunityStats && currentItem.stats && currentItem.stats.totalResponses > 0 ? (
            <span>
              <strong className="text-slate-700 font-mono">{currentItem.stats.totalResponses}</strong>{' '}
              {currentItem.stats.totalResponses === 1 ? 'learner' : 'learners'} answered
              {isAnswered ? ` · ${currentItem.stats.accuracyPct}% accurate` : ''}
            </span>
          ) : (
            <span>Quick daily LIS practice · Instant explanation</span>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {isAnswered && (
            <button
              type="button"
              onClick={handleSaveToRevision}
              disabled={bookmarkedIds.has(currentItem.id) || savingBookmarkId === currentItem.id}
              className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                bookmarkedIds.has(currentItem.id)
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
              }`}
            >
              <Bookmark className={`w-3 h-3 ${bookmarkedIds.has(currentItem.id) ? 'fill-amber-600 text-amber-600' : ''}`} />
              <span>{bookmarkedIds.has(currentItem.id) ? 'Saved' : 'Save to Revision'}</span>
            </button>
          )}

          {settings.showShareButton && (
            <>
              <button
                type="button"
                onClick={handleWhatsAppShare}
                className="px-2.5 py-1 rounded-md border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                title="Share challenge on WhatsApp"
              >
                <Share2 className="w-3 h-3 text-emerald-600" />
                <span>WhatsApp</span>
              </button>
              <button
                type="button"
                onClick={handleShare}
                className="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
              >
                {copiedShare ? <Check className="w-3 h-3 text-emerald-600" /> : <Share2 className="w-3 h-3 text-indigo-600" />}
                <span>{copiedShare ? 'Copied' : 'Share'}</span>
              </button>
            </>
          )}

          {items.length > 1 && (
            <div className="inline-flex items-center gap-1 ml-1">
              <button
                type="button"
                disabled={activeIndex === 0}
                onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
                className="p-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 cursor-pointer"
                aria-label="Previous daily question"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={activeIndex >= items.length - 1}
                onClick={() => setActiveIndex((i) => Math.min(items.length - 1, i + 1))}
                className="px-2 py-1 rounded-md bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white font-semibold inline-flex items-center gap-0.5 cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
