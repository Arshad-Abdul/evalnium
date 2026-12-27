import React, { useEffect, useMemo, useRef, useState, lazy, Suspense } from 'react';
import type { QuizAttemptResult, Quiz, Question, UserAnswer } from '../../types/quiz';
import { getStoredResults } from '../../utils/storage';
import { translateToHindi } from '../../utils/translator';
import { getItemPrefix, cleanItemText } from '../../utils/listFormat';
import { Trophy, AlertCircle, RotateCcw, Home, HelpCircle, BookOpen, Languages, Target, UserCheck, Clock, CheckCircle2, XCircle, Award, Bookmark, MessageSquare, Share2, Flag, ImageDown, Printer, LogIn } from 'lucide-react';
import { AudioPlayerButton } from '../common/AudioPlayerButton';
import { FormattedQuestionStem } from '../common/FormattedQuestionStem';
import { QuestionDiscussion } from '../exam/QuestionDiscussion';
import { ReportQuestionModal, type ReportQuestionTarget } from '../exam/ReportQuestionModal';
import { shareScorecardPng } from '../../utils/scorecardImage';
import { toast } from '../../utils/feedback';
import { AiExplainButton } from './AiHelpers';
import { useAuth } from '../../context/AuthContext';
import { getQuizTypeDescriptor } from '../../utils/badgeHelper';
import { parseISTDateMs } from '../../utils/countdown';
import { buildChallengeUrl, getActiveChallenge, formatChallengeTime } from '../../utils/challenge';
import { useAntiPiracyGuard, ForensicWatermark, ScreenshotBlurShield } from '../common/AntiPiracyGuard';
import {
  saveBookmarkedQuestion,
  removeBookmarkedQuestion,
  getStoredSavedEntries,
} from './RevisionHubModal';

const CertificateModal = lazy(() => import('./CertificateModal').then(m => ({ default: m.CertificateModal })));

type AutoHindiEntry = {
  questionText?: string;
  options: Record<string, string>;
  listI?: string[];
  listII?: string[];
  explanation?: string;
};

// Number of questions translated concurrently per batch (one setState per batch)
const TRANSLATE_CHUNK_SIZE = 6;

const isQuestionAnswered = (q: Question, uAns: UserAnswer | undefined): boolean => {
  if (!uAns) return false;
  if (q.questionType === 'multiple_select') return (uAns.selectedOptionIds?.length ?? 0) > 0;
  return uAns.selectedOptionId !== null;
};

const isQuestionCorrect = (q: Question, uAns: UserAnswer | undefined): boolean => {
  if (!uAns) return false;
  const cleanId = (v: any) => String(v || '').trim().toUpperCase();
  if (q.questionType === 'multiple_select') {
    const selected = (uAns.selectedOptionIds || []).map(cleanId);
    const rawCorrect = Array.isArray(q.correctOptionIds) && q.correctOptionIds.length > 0
      ? q.correctOptionIds
      : (q.correctOptionId ? [q.correctOptionId] : []);
    const correct = rawCorrect.map(cleanId);
    return selected.length === correct.length && selected.every((id: string) => correct.includes(id));
  }
  if (uAns.selectedOptionId === null || uAns.selectedOptionId === undefined) return false;
  return cleanId(uAns.selectedOptionId) === cleanId(q.correctOptionId);
};

/** Translate every missing Hindi string of one question; resolves to null when nothing was produced. */
const translateQuestion = async (q: Question): Promise<AutoHindiEntry | null> => {
  const entry: AutoHindiEntry = { options: {} };
  let any = false;
  const tasks: Promise<void>[] = [];

  const srcQ = q.questionEnglish || q.questionText;
  if (srcQ && !q.questionHindi) {
    tasks.push(translateToHindi(srcQ).then((t) => {
      if (t) { entry.questionText = t; any = true; }
    }));
  }
  (q.options || []).forEach((opt) => {
    if (opt.text && opt.text.trim()) {
      tasks.push(translateToHindi(opt.text).then((t) => {
        if (t) { entry.options[opt.id] = t; any = true; }
      }));
    }
  });
  if (q.listI && q.listI.length > 0) {
    const listI = q.listI;
    tasks.push(Promise.all(listI.map(item => item ? translateToHindi(item) : Promise.resolve(''))).then((resList) => {
      if (resList.some(Boolean)) { entry.listI = resList; any = true; }
    }));
  }
  if (q.listII && q.listII.length > 0) {
    const listII = q.listII;
    tasks.push(Promise.all(listII.map(item => item ? translateToHindi(item) : Promise.resolve(''))).then((resList) => {
      if (resList.some(Boolean)) { entry.listII = resList; any = true; }
    }));
  }
  if (q.explanation && !q.explanationHindi) {
    tasks.push(translateToHindi(q.explanation).then((t) => {
      if (t) { entry.explanation = t; any = true; }
    }));
  }

  // Individual failures must not sink the rest of the question
  await Promise.all(tasks.map(p => p.catch(() => {})));
  return any ? entry : null;
};

interface ExamResultViewProps {
  result: QuizAttemptResult;
  quiz: Quiz;
  onRetake: () => void;
  onGoHome: () => void;
  isPreview?: boolean;
  isGuestDemoResult?: boolean;
  onRequireAuth?: () => void;
}

export const ExamResultView: React.FC<ExamResultViewProps> = ({
  result,
  quiz,
  onRetake,
  onGoHome,
  isPreview = false,
  isGuestDemoResult = false,
  onRequireAuth,
}) => {
  const { currentUser } = useAuth();
  const { isWindowBlurred } = useAntiPiracyGuard({
    preventCopy: !isPreview && quiz.preventQuestionCopy !== false,
    preventScreenshot: !isPreview && quiz.preventScreenshot !== false,
  });
  const [filterType, setFilterType] = useState<'all' | 'correct' | 'wrong' | 'skipped'>('all');
  const [languageMode, setLanguageMode] = useState<'dual' | 'en' | 'hi'>('dual');
  const [allAttempts, setAllAttempts] = useState<QuizAttemptResult[]>([]);
  const [reportTarget, setReportTarget] = useState<ReportQuestionTarget | null>(null);
  const [reportedQIds, setReportedQIds] = useState<Set<string>>(() => new Set());
  const [showCertModal, setShowCertModal] = useState<boolean>(false);
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(() => {
    const existing = getStoredSavedEntries(currentUser?.uid);
    return new Set(existing.map((e) => e.id));
  });

  useEffect(() => {
    const existing = getStoredSavedEntries(currentUser?.uid);
    setBookmarkedIds(new Set(existing.map((e) => e.id)));

    if (!currentUser?.uid || isPreview) return;
    let isMounted = true;
    fetch(`/api/bookmarks?uid=${encodeURIComponent(currentUser.uid)}`, { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((remote) => {
        if (isMounted && Array.isArray(remote)) {
          setBookmarkedIds(new Set(remote.map((item: any) => item.question?.id || item.id).filter(Boolean)));
        }
      })
      .catch(() => {});
    return () => {
      isMounted = false;
    };
  }, [currentUser?.uid, isPreview]);
  const [autoHindiMap, setAutoHindiMap] = useState<Record<string, AutoHindiEntry>>({});
  // Question ids whose auto-translation was already attempted (survives dual <-> hi switches)
  const translatedIdsRef = useRef<Set<string>>(new Set());
  // Question ids whose discussion forum has been expanded (mounted lazily)
  const [openDiscussionIds, setOpenDiscussionIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    const history = getStoredResults();
    setAllAttempts(history);
  }, []);

  // Auto-translate questions to Hindi if not present.
  // Processed in small sequential chunks with one setState per chunk to avoid
  // flooding the network and re-rendering once per translated string.
  useEffect(() => {
    if (languageMode !== 'hi' && languageMode !== 'dual') return;
    let cancelled = false;
    const pending = quiz.questions.filter((q) => !translatedIdsRef.current.has(q.id));
    if (pending.length === 0) return;

    (async () => {
      for (let i = 0; i < pending.length; i += TRANSLATE_CHUNK_SIZE) {
        if (cancelled) return;
        const chunk = pending.slice(i, i + TRANSLATE_CHUNK_SIZE);
        const results = await Promise.all(chunk.map((q) => translateQuestion(q).catch(() => null)));
        if (cancelled) return;
        const batch: Record<string, AutoHindiEntry> = {};
        chunk.forEach((q, idx) => {
          translatedIdsRef.current.add(q.id);
          const entry = results[idx];
          if (entry) batch[q.id] = entry;
        });
        if (Object.keys(batch).length > 0) {
          setAutoHindiMap((prev) => {
            const next = { ...prev };
            Object.entries(batch).forEach(([qid, entry]) => {
              const current = prev[qid] || { options: {} };
              next[qid] = {
                ...current,
                ...entry,
                options: { ...current.options, ...entry.options },
              };
            });
            return next;
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [quiz.questions, languageMode]);

  // Calculate Percentile Rank & Benchmark
  const quizAttempts = useMemo(
    () => allAttempts.filter(a => a.quizId === quiz.id),
    [allAttempts, quiz.id]
  );
  const totalTakers = Math.max(1, quizAttempts.length);
  const lowerScoringTakers = quizAttempts.filter(a => a.percentage < result.percentage).length;
  const percentileRank = Math.min(99.9, Math.max(10, Math.round(((lowerScoringTakers + 1) / totalTakers) * 1000) / 10));

  // Rank #1 Topper Benchmark (copy before sorting — never mutate state during render)
  const topper = useMemo(
    () => [...quizAttempts].sort((a, b) => b.percentage - a.percentage)[0],
    [quizAttempts]
  ) || result;

  // Syllabus Breakdown for Weak-Topic Diagnosis
  const topicStats = useMemo(() => {
    const stats: Record<string, { total: number; correct: number }> = {};
    quiz.questions.forEach((q) => {
      const topicName = q.topic || quiz.topic || 'General Syllabus';
      if (!stats[topicName]) {
        stats[topicName] = { total: 0, correct: 0 };
      }
      stats[topicName].total++;
      const uAns = result.userAnswers?.[q.id];
      if (isQuestionCorrect(q, uAns)) {
        stats[topicName].correct++;
      }
    });
    return stats;
  }, [quiz.questions, quiz.topic, result.userAnswers]);

  const weakTopics = useMemo(
    () => Object.entries(topicStats).filter(
      ([, stat]) => Math.round((stat.correct / stat.total) * 100) < 60
    ),
    [topicStats]
  );

  const filteredQuestions = useMemo(() => quiz.questions.filter((q) => {
    const uAns = result.userAnswers?.[q.id];
    const answered = isQuestionAnswered(q, uAns);
    const correct = answered && isQuestionCorrect(q, uAns);

    if (filterType === 'correct') return correct;
    if (filterType === 'wrong') return answered && !correct;
    if (filterType === 'skipped') return !answered;
    return true;
  }), [quiz.questions, result.userAnswers, filterType]);

  // Gate results behind announcement date (parsed in IST to match backend)
  const announcementMs = quiz.resultAnnouncementDateTime ? parseISTDateMs(quiz.resultAnnouncementDateTime) : NaN;
  const announcementDate = !isNaN(announcementMs) ? new Date(announcementMs) : null;
  const resultsVisible = !announcementDate || Date.now() >= announcementDate.getTime();

  if (!resultsVisible && announcementDate) {
    return (
      <div className="max-w-md mx-auto text-center py-16 space-y-5">
        <div className="w-16 h-16 mx-auto rounded bg-amber-50 border border-amber-200 flex items-center justify-center">
          <Clock className="w-8 h-8 text-amber-700" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-xl font-bold text-slate-900">Examination Submitted Successfully</h2>
          <p className="text-xs text-slate-600">Your answer script has been securely encrypted and stored for evaluation.</p>
        </div>
        <div className="p-4 rounded bg-slate-50 border border-slate-200 space-y-1">
          <p className="text-[11px] font-mono text-slate-500 uppercase">Results Announcement</p>
          <p className="text-sm font-bold text-slate-900 font-mono">
            {announcementDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })} at {announcementDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </p>
        </div>
        <button
          onClick={onGoHome}
          className="px-6 py-2 rounded bg-blue-700 hover:bg-blue-800 text-white font-semibold text-xs transition-colors"
        >
          Return to Exam Catalog
        </button>
      </div>
    );
  }

  const renderQuestionText = (q: Question) => {
    const hindiQ = q.questionHindi || autoHindiMap[q.id]?.questionText;
    const englishQ = q.questionEnglish || q.questionText;

    if (languageMode === 'en') {
      return (
        <FormattedQuestionStem
          text={englishQ}
          className="text-sm sm:text-base font-semibold text-slate-900 leading-relaxed"
        />
      );
    }
    if (languageMode === 'hi') {
      return (
        <FormattedQuestionStem
          text={hindiQ || englishQ}
          className="text-sm sm:text-base font-semibold text-slate-900 leading-relaxed"
        />
      );
    }
    if (languageMode === 'dual') {
      return (
        <div className="space-y-3">
          <div className="text-sm sm:text-base font-semibold text-slate-900 leading-relaxed">
            <span className="text-[11px] font-mono font-bold text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded mr-2">EN</span>
            <FormattedQuestionStem text={englishQ} />
          </div>
          <div className="text-sm sm:text-base font-medium text-slate-800 leading-relaxed pt-2 border-t border-slate-100">
            <span className="text-[11px] font-mono font-bold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded mr-2">HI</span>
            <FormattedQuestionStem text={hindiQ || 'हिन्दी रूपान्तरण उपलब्ध हो रहा है...'} />
          </div>
        </div>
      );
    }

    return (
      <FormattedQuestionStem
        text={englishQ}
        className="text-sm sm:text-base font-semibold text-slate-900 leading-relaxed"
      />
    );
  };

  const timeMinutes = Math.floor(result.timeSpentSeconds / 60);
  const timeSeconds = result.timeSpentSeconds % 60;

  return (
    <div className="w-full space-y-6">

      {/* Official Scorecard Transcript Banner */}
      <div className="portal-card p-4 sm:p-7 bg-white border border-slate-200 space-y-5 sm:space-y-6">

        {/* Header Ribbon */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
          {(() => {
            const typeInfo = getQuizTypeDescriptor(quiz);
            return (
              <div>
                <span className="text-[11px] font-mono uppercase tracking-wider text-slate-500 block">
                  Assessment Scorecard
                </span>
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-0.5">
                  {result.quizTitle}
                </h1>
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 mt-1">
                  <span className={`inline-flex items-center font-mono font-bold tracking-wider uppercase border text-[11px] px-1.5 py-0.2 rounded shadow-2xs shrink-0 select-none ${typeInfo.badgeColorClass}`}>
                    {typeInfo.shortBadge}
                  </span>
                  <span className="font-semibold text-slate-700 text-[11px]">{typeInfo.label}</span>
                  <span className="text-slate-300">•</span>
                  <span className="text-xs text-slate-500 font-mono">
                    Candidate: <strong className="text-slate-900 font-semibold">{result.candidateName}</strong> • Paper: {result.topic}
                  </span>
                </div>
              </div>
            );
          })()}

          <div className="flex flex-wrap items-center gap-2">
            <span className={`px-2.5 py-1 rounded-md font-semibold text-xs border ${quiz.quizType === 'unranked_practice'
              ? 'bg-teal-50 text-teal-800 border-teal-300'
              : !quiz.passingPercentage || quiz.passingPercentage <= 0
                ? 'bg-blue-50 text-blue-800 border-blue-300'
                : result.passed
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                  : 'bg-rose-50 text-rose-800 border-rose-300'
              }`}>
              {quiz.quizType === 'unranked_practice'
                ? 'Practice Completed'
                : !quiz.passingPercentage || quiz.passingPercentage <= 0
                  ? 'Completed (No Cutoff)'
                  : result.passed
                    ? 'Qualified'
                    : 'Not Qualified'}
            </span>

            {quiz.quizType === 'unranked_practice' ? (
              <span className="px-2.5 py-1 rounded-md font-semibold text-xs bg-slate-100 text-slate-700 border border-slate-200">
                Unranked
              </span>
            ) : (
              <span className="px-2.5 py-1 rounded-md font-semibold text-xs bg-slate-100 text-slate-800 border border-slate-200 tabular-nums">
                {percentileRank}th Percentile
              </span>
            )}
          </div>
        </div>

        {/* Guest Demo CTA Banner */}
        {isGuestDemoResult && !currentUser && (
          <div className="p-3.5 sm:p-4 bg-blue-50 border border-blue-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-xs sm:text-sm font-bold text-blue-950">
                Guest Demo Completed — Your Score &amp; Full Answer Key Are Ready!
              </p>
              <p className="text-xs text-blue-800">
                Sign in free to save future scorecards, auto-save mistakes to your Mistake Notebook, track your 365-day streak, and unlock AI Study Plans.
              </p>
            </div>
            {onRequireAuth && (
              <button
                type="button"
                onClick={onRequireAuth}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold shrink-0 cursor-pointer transition-colors"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign In Free</span>
              </button>
            )}
          </div>
        )}

        {/* Unranked Practice Notice */}
        {quiz.quizType === 'unranked_practice' && (
          <div className="p-3 bg-teal-50 border border-teal-200/90 rounded-lg flex items-start space-x-2.5 text-teal-900">
            <span className="text-base shrink-0">🛡️</span>
            <div>
              <p className="text-xs font-bold text-teal-950">Self-Assessment Practice Paper</p>
              <p className="text-[11px] text-teal-700 mt-0.5">
                This paper was conducted in Practice Quiz mode. Your comprehensive scorecard and solutions are preserved in your personal candidate dashboard, and this attempt is not published on public rankings.
              </p>
            </div>
          </div>
        )}

        {/* 4-Column Structured Metric Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 text-center">
          <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
            <span className="text-[11px] font-medium text-slate-500 block">Score</span>
            <span className="text-2xl font-bold text-slate-900 tabular-nums">{result.percentage}%</span>
            <span className="text-[11px] text-slate-500 block mt-0.5 tabular-nums">{result.score} / {result.maxScore} Marks</span>
          </div>

          <div className="bg-emerald-50/70 p-3 rounded-lg border border-emerald-200">
            <span className="text-[11px] font-medium text-emerald-800 block">Correct</span>
            <span className="text-2xl font-bold text-emerald-800 tabular-nums">{result.correctAnswers}</span>
            <span className="text-[11px] text-emerald-700 block mt-0.5">Answered right</span>
          </div>

          <div className="bg-rose-50/70 p-3 rounded-lg border border-rose-200">
            <span className="text-[11px] font-medium text-rose-800 block">Incorrect</span>
            <span className="text-2xl font-bold text-rose-800 tabular-nums">{result.wrongAnswers}</span>
            <span className="text-[11px] text-rose-700 block mt-0.5">Negative mark</span>
          </div>

          <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
            <span className="text-[11px] font-medium text-slate-500 block">Time Used</span>
            <span className="text-2xl font-bold text-slate-900 tabular-nums">{timeMinutes}m {timeSeconds}s</span>
            <span className="text-[11px] text-slate-500 block mt-0.5">{result.skippedQuestions} Skipped</span>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3 pt-2 border-t border-slate-100">
          {(() => {
            const targetEmail = (currentUser?.email || result.candidateEmail || '').toLowerCase().trim();
            const targetName = (currentUser?.name || result.candidateName || '').toLowerCase().trim();
            const storedAttemptCount = getStoredResults().filter((r) => {
              if (r.quizId !== quiz.id) return false;
              if (targetEmail && r.candidateEmail) {
                return r.candidateEmail.toLowerCase().trim() === targetEmail;
              }
              return Boolean(targetName) && r.candidateName.toLowerCase().trim() === targetName;
            }).length;
            const attemptsUsed = Math.max(result.attemptsCount || 1, storedAttemptCount);
            const retakeLocked =
              quiz.quizType === 'live_contest' ||
              (quiz.maxAttempts && quiz.maxAttempts > 0 && attemptsUsed >= quiz.maxAttempts);
            if (retakeLocked) {
              return (
                <div className="px-3 py-1.5 rounded border border-slate-200 bg-slate-100 text-slate-500 text-xs font-mono cursor-not-allowed">
                  <span>
                    {quiz.quizType === 'live_contest'
                      ? 'Locked (1-Attempt Contest)'
                      : `Attempts Exhausted (${attemptsUsed}/${quiz.maxAttempts})`}
                  </span>
                </div>
              );
            }
            return (
              <button
                onClick={onRetake}
                className="px-4 py-2 rounded border border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold text-xs flex items-center space-x-1.5 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5 text-blue-600" />
                <span>Re-Attempt Examination</span>
              </button>
            );
          })()}

          {/* Official QR-Code Verifiable Certificate */}
          {quiz.enableCertificate !== false && Number(quiz.passingPercentage) > 0 && result.passed && (
            <button
              onClick={() => setShowCertModal(true)}
              className="px-4 py-2 rounded bg-blue-700 hover:bg-blue-800 text-white font-bold text-xs flex items-center space-x-1.5 transition-all shadow-md cursor-pointer"
            >
              <Award className="w-4 h-4 text-amber-300" />
              <span>Verified QR Certificate</span>
            </button>
          )}

          {/* 1-Click Share Score on WhatsApp & Telegram */}
          {!isPreview && (
            <>
              <button
                type="button"
                onClick={() => {
                  const examUrl = `${window.location.origin}/exam/${encodeURIComponent(quiz.slug || quiz.id)}`;
                  const text = `I just scored ${result.score}/${result.maxScore} (${result.percentage}%) on "${quiz.title}" at Evalnium!\n\nAttempt this free NTA-style CBT mock test:\n${examUrl}`;
                  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
                }}
                className="px-3.5 py-2 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold text-xs flex items-center space-x-1.5 transition-colors cursor-pointer"
                title="Share your scorecard on WhatsApp"
              >
                <Share2 className="w-3.5 h-3.5 text-emerald-600" />
                <span>Share on WhatsApp</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const examUrl = `${window.location.origin}/exam/${encodeURIComponent(quiz.slug || quiz.id)}`;
                  const text = `I scored ${result.score}/${result.maxScore} (${result.percentage}%) on "${quiz.title}" at Evalnium! Try this free CBT mock test:`;
                  window.open(`https://t.me/share/url?url=${encodeURIComponent(examUrl)}&text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
                }}
                className="px-3.5 py-2 rounded border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-800 font-semibold text-xs flex items-center space-x-1.5 transition-colors cursor-pointer"
                title="Share your scorecard on Telegram"
              >
                <Share2 className="w-3.5 h-3.5 text-sky-600" />
                <span>Telegram</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const outcome = await shareScorecardPng({
                      candidateName: result.candidateName || currentUser?.name || 'LIS Aspirant',
                      quizTitle: quiz.title,
                      topic: quiz.topic,
                      score: result.score,
                      maxScore: result.maxScore,
                      percentage: result.percentage,
                      correct: result.correctAnswers,
                      wrong: result.wrongAnswers,
                      skipped: result.skippedQuestions,
                      timeSpentSeconds: result.timeSpentSeconds,
                      passed: result.passed,
                      hasCutoff: Boolean(quiz.passingPercentage && quiz.passingPercentage > 0),
                      examSlugOrId: quiz.slug || quiz.id,
                      attemptedAt: result.attemptedAt,
                    });
                    if (outcome === 'downloaded') {
                      toast.success('Scorecard PNG downloaded & share text copied!');
                    }
                  } catch (err: any) {
                    if (err?.name !== 'AbortError') {
                      toast.error('Could not generate Scorecard PNG.');
                    }
                  }
                }}
                className="px-3.5 py-2 rounded border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 font-bold text-xs flex items-center space-x-1.5 transition-colors cursor-pointer"
                title="Download or share visual Scorecard PNG card"
              >
                <ImageDown className="w-3.5 h-3.5 text-blue-700" />
                <span>Scorecard PNG</span>
              </button>
              {!quiz.hideResultQuestions && (result.wrongAnswers > 0 || result.skippedQuestions > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    const wrongOrSkipped = quiz.questions.filter((q) => {
                      const uAns = result.userAnswers[q.id];
                      return !isQuestionCorrect(q, uAns);
                    });
                    if (wrongOrSkipped.length === 0) {
                      toast.info('Zero wrong or skipped questions — nothing to revise!');
                      return;
                    }
                    const esc = (s: string) =>
                      String(s || '')
                        .replace(/&/g, '&amp;')
                        .replace(/</g, '&lt;')
                        .replace(/>/g, '&gt;');
                    const rowsHtml = wrongOrSkipped
                      .map((q, idx) => {
                        const uAns = result.userAnswers[q.id];
                        const yourAns = uAns?.selectedOptionId || (uAns?.selectedOptionIds?.join(', ') || 'Skipped');
                        const correctLetter = (q.correctOptionId || '').toUpperCase();
                        const correctOpt = q.options.find((o) => o.id.toUpperCase() === correctLetter);
                        const exp = q.explanationEnglish || q.explanation || '';
                        return `<div style="border:1px solid #cbd5e1;border-radius:8px;padding:12px 14px;margin-bottom:12px;page-break-inside:avoid;">
                          <div style="font-size:11px;font-weight:700;color:#1d4ed8;margin-bottom:4px;">Q${idx + 1} · Your Answer: ${esc(yourAns)} · Correct: (${esc(correctLetter)})</div>
                          <div style="font-size:13.5px;font-weight:600;color:#0f172a;margin-bottom:6px;">${esc(q.questionEnglish || q.questionText)}</div>
                          <div style="font-size:12.5px;color:#065f46;font-weight:600;">Correct Answer: (${esc(correctLetter)}) ${esc(correctOpt?.text || '')}</div>
                          ${exp ? `<div style="font-size:12px;color:#334155;margin-top:6px;line-height:1.5;"><strong>Explanation:</strong> ${esc(exp)}</div>` : ''}
                        </div>`;
                      })
                      .join('');
                    const win = window.open('', '_blank', 'width=900,height=700');
                    if (!win) {
                      toast.warning('Please allow popups to print your revision sheet.');
                      return;
                    }
                    win.document.write(`<!doctype html><html><head><title>Revision Sheet — ${esc(quiz.title)} | Evalnium</title><style>body{font-family:Inter,system-ui,sans-serif;max-width:820px;margin:0 auto;padding:24px;color:#0f172a} @media print{.no-print{display:none}}</style></head><body><div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #1d4ed8;padding-bottom:10px;margin-bottom:16px;"><div><div style="font-size:11px;font-weight:700;color:#1d4ed8;text-transform:uppercase;">Evalnium Wrong &amp; Skipped Revision Sheet</div><h1 style="font-size:18px;margin:4px 0 0;">${esc(quiz.title)}</h1><div style="font-size:12px;color:#475569;margin-top:2px;">Score: ${result.score}/${result.maxScore} (${result.percentage}%) · ${wrongOrSkipped.length} Questions to Revise</div></div><button class="no-print" onclick="window.print()" style="background:#1d4ed8;color:#fff;border:none;border-radius:6px;padding:8px 14px;font-weight:600;cursor:pointer;">Print / Save PDF</button></div>${rowsHtml}<footer style="margin-top:24px;padding-top:10px;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;text-align:center;">Prepared on https://evalnium.com — Free Library &amp; Information Science (LIS) CBT Mock Tests &amp; Jobs Portal</footer></body></html>`);
                    win.document.close();
                  }}
                  className="px-3.5 py-2 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 font-semibold text-xs flex items-center space-x-1.5 transition-colors cursor-pointer"
                  title="Open clean printable sheet of your wrong and skipped questions"
                >
                  <Printer className="w-3.5 h-3.5 text-slate-600" />
                  <span>Print Wrong Qs</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const challengeUrl = buildChallengeUrl(quiz.slug || quiz.id, {
                    q: quiz.id,
                    n: result.candidateName || currentUser?.name || 'A friend',
                    s: result.score,
                    m: result.maxScore,
                    p: result.percentage,
                    t: result.timeSpentSeconds,
                  });
                  const text = `⚔️ Head-to-Head Challenge!\n\nI scored ${result.score}/${result.maxScore} (${result.percentage}%) in ${formatChallengeTime(result.timeSpentSeconds)} on "${quiz.title}" at Evalnium.\n\nCan you beat my score? Accept challenge:\n${challengeUrl}`;
                  if (navigator.clipboard) {
                    navigator.clipboard.writeText(challengeUrl).catch(() => {});
                  }
                  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
                }}
                className="px-3.5 py-2 rounded border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-bold text-xs flex items-center space-x-1.5 transition-colors cursor-pointer"
                title="Send a Head-to-Head Challenge link to a friend"
              >
                <Trophy className="w-3.5 h-3.5 text-amber-600" />
                <span>Challenge a Friend</span>
              </button>
            </>
          )}

          <button
            onClick={onGoHome}
            className="px-4 py-2 rounded bg-blue-700 hover:bg-blue-800 text-white font-semibold text-xs flex items-center space-x-1.5 transition-colors shadow-xs cursor-pointer"
          >
            <Home className="w-3.5 h-3.5" />
            <span>Return to Catalog</span>
          </button>
        </div>

      </div>

      {/* Head-to-Head Challenge Side-by-Side Comparison Card */}
      {(() => {
        const challenge = !isPreview ? getActiveChallenge(quiz.id) : null;
        if (!challenge) return null;
        const youWon = result.percentage > challenge.p || (result.percentage === challenge.p && result.timeSpentSeconds < challenge.t);
        const isTie = result.percentage === challenge.p && result.timeSpentSeconds === challenge.t;
        return (
          <div className="portal-card p-5 bg-white border border-amber-300 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Trophy className="w-4 h-4 text-amber-600" />
                <h3 className="text-sm font-bold text-slate-900">Head-to-Head Challenge Result</h3>
              </div>
              <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                isTie
                  ? 'bg-slate-100 text-slate-700'
                  : youWon
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border border-amber-200'
              }`}>
                {isTie ? 'Exact Tie!' : youWon ? 'You Beat the Challenge!' : `${challenge.n} Holds the Lead`}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className={`p-3.5 rounded-xl border ${youWon ? 'bg-emerald-50/60 border-emerald-300' : 'bg-slate-50 border-slate-200'}`}>
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">You</div>
                <div className="text-xl font-bold text-slate-900 mt-1 font-mono">
                  {result.score}/{result.maxScore} ({result.percentage}%)
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
                  Time: {formatChallengeTime(result.timeSpentSeconds)}
                </div>
              </div>
              <div className={`p-3.5 rounded-xl border ${!youWon && !isTie ? 'bg-amber-50/60 border-amber-300' : 'bg-slate-50 border-slate-200'}`}>
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 truncate">{challenge.n}</div>
                <div className="text-xl font-bold text-slate-900 mt-1 font-mono">
                  {challenge.s}/{challenge.m} ({challenge.p}%)
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
                  Time: {formatChallengeTime(challenge.t)}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Benchmark Topper Comparison & Syllabus Diagnosis Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

        {/* Topper Benchmark Table */}
        <div className="portal-card p-5 bg-white border border-slate-200 space-y-3">
          <div className="flex items-center space-x-2 text-slate-900 font-bold text-xs sm:text-sm">
            <UserCheck className="w-4 h-4 text-blue-600" />
            <span>Candidate vs Rank #1 Benchmark</span>
          </div>

          <div className="space-y-2 text-xs font-mono bg-slate-50 p-3 rounded border border-slate-200">
            <div className="flex justify-between items-center pb-1.5 border-b border-slate-200 text-slate-500 text-[11px]">
              <span>Parameter</span>
              <span className="font-semibold text-slate-900">Your Score</span>
              <span className="font-semibold text-slate-700">Rank #1 Topper</span>
            </div>

            <div className="flex justify-between items-center">
              <span className="text-slate-600">Percentage:</span>
              <span className="font-semibold text-blue-700">{result.percentage}%</span>
              <span className="font-semibold text-slate-800">{topper.percentage}%</span>
            </div>

            <div className="flex justify-between items-center">
              <span className="text-slate-600">Time Taken:</span>
              <span className="font-semibold text-blue-700">{Math.floor(result.timeSpentSeconds / 60)}m {result.timeSpentSeconds % 60}s</span>
              <span className="font-semibold text-slate-800">{Math.floor(topper.timeSpentSeconds / 60)}m {topper.timeSpentSeconds % 60}s</span>
            </div>

            <div className="flex justify-between items-center pt-1 border-t border-slate-200">
              <span className="text-slate-600">Percentile Rank:</span>
              <span className="font-semibold text-emerald-700">{percentileRank}th</span>
              <span className="font-semibold text-slate-800">99.9th</span>
            </div>
          </div>
        </div>

        {/* Syllabus Weak-Topic Radar */}
        <div className="portal-card p-5 bg-white border border-slate-200 space-y-3">
          <div className="flex items-center space-x-2 text-slate-900 font-bold text-xs sm:text-sm">
            <Target className="w-4 h-4 text-rose-600" />
            <span>Syllabus Weak-Topic Diagnostic</span>
          </div>

          {weakTopics.length === 0 ? (
            <div className="p-3.5 rounded bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium">
              Excellent mastery! All syllabus modules achieved over 60% accuracy.
            </div>
          ) : (
            <div className="space-y-1.5">
              {weakTopics.map(([tName, stat]) => {
                const acc = Math.round((stat.correct / stat.total) * 100);
                return (
                  <div key={tName} className="p-2.5 rounded bg-rose-50 border border-rose-200 flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-900 truncate max-w-[180px]">{tName}</span>
                    <span className="font-mono font-semibold text-rose-800 bg-white px-2 py-0.5 rounded border border-rose-300">
                      {acc}% ({stat.correct}/{stat.total})
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

      </div>

      {/* Question-by-Question Audit & Explanations */}
      {quiz.hideResultQuestions && !isPreview ? (
        <div className="portal-card p-6 bg-white border border-slate-200 text-center space-y-2">
          <AlertCircle className="w-7 h-7 text-indigo-600 mx-auto" />
          <h3 className="text-sm font-bold text-slate-900">Score-Only Result Mode</h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Question paper &amp; answer key review is restricted by the exam administrator to protect question bank integrity.
          </p>
        </div>
      ) : (
      <div className={`space-y-4 ${quiz.preventQuestionCopy !== false ? 'select-none' : ''}`}>
        <ScreenshotBlurShield visible={!isPreview && isWindowBlurred && quiz.preventScreenshot !== false} />

        {/* Filter Strip */}
        <div className="portal-card p-3.5 bg-white border border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center space-x-2">
              <BookOpen className="w-4 h-4 text-blue-600" />
              <span>Question-by-Question Audit & Explanations</span>
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Language Switcher */}
            <div className="flex items-center bg-slate-100 p-0.5 rounded border border-slate-200">
              <span className="text-xs text-slate-400 px-1 flex items-center">
                <Languages className="w-3.5 h-3.5 text-slate-500" />
              </span>
              <button
                onClick={() => setLanguageMode('dual')}
                className={`px-2 py-1 rounded text-xs font-medium transition-colors ${languageMode === 'dual'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
                  }`}
              >
                Dual Mode
              </button>
              <button
                onClick={() => setLanguageMode('en')}
                className={`px-2 py-1 rounded text-xs font-medium transition-colors ${languageMode === 'en'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
                  }`}
              >
                English
              </button>
              <button
                onClick={() => setLanguageMode('hi')}
                className={`px-2 py-1 rounded text-xs font-medium transition-colors ${languageMode === 'hi'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
                  }`}
              >
                हिन्दी
              </button>
            </div>

            {/* Filter Buttons */}
            <div className="flex items-center bg-slate-100 p-0.5 rounded border border-slate-200">
              {(['all', 'correct', 'wrong', 'skipped'] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilterType(f)}
                  className={`px-2.5 py-1 rounded text-xs font-medium capitalize transition-colors ${filterType === f
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Question Audit List */}
        <div className="space-y-3">
          {filteredQuestions.map((q, idx) => {
            const uAns = result.userAnswers[q.id];
            const isSkipped = !isQuestionAnswered(q, uAns);
            const isCorrect = !isSkipped && isQuestionCorrect(q, uAns);
            const selectedOptId = uAns ? uAns.selectedOptionId : null;
            const selectedOptIds = uAns?.selectedOptionIds || [];

            return (
              <div
                key={q.id}
                className="portal-card p-5 bg-white border border-slate-200 space-y-3.5 relative overflow-hidden"
              >
                {quiz.enableWatermark !== false && (
                  <ForensicWatermark
                    candidateName={result.candidateName}
                    candidateEmail={result.candidateEmail || currentUser?.email}
                    uid={currentUser?.uid}
                  />
                )}
                {/* Question Status Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2.5 pb-2 border-b border-slate-100">
                  <div className="flex items-center space-x-2">
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono font-bold text-xs border border-slate-200">
                      Q.{idx + 1}
                    </span>
                    <span className={`text-[11px] font-mono px-2 py-0.5 rounded font-semibold uppercase ${isSkipped
                      ? 'bg-amber-50 text-amber-800 border border-amber-300'
                      : isCorrect
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-300'
                        : 'bg-rose-50 text-rose-800 border border-rose-300'
                      }`}>
                      {isSkipped ? 'Unattempted' : isCorrect ? 'Correct Response' : 'Incorrect Response'}
                    </span>
                  </div>

                  <div className="flex items-center space-x-2">
                    <AudioPlayerButton textToRead={q.questionEnglish || q.questionText} />
                    <button
                      type="button"
                      onClick={() => {
                        if (bookmarkedIds.has(q.id)) {
                          if (!isPreview) removeBookmarkedQuestion(q.id, currentUser?.uid);
                          setBookmarkedIds((prev) => {
                            const next = new Set(prev);
                            next.delete(q.id);
                            return next;
                          });
                        } else {
                          if (!isPreview) saveBookmarkedQuestion(q, currentUser?.uid, result.quizId, result.quizTitle);
                          setBookmarkedIds((prev) => new Set([...prev, q.id]));
                        }
                      }}
                      className={`px-2.5 py-1 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${bookmarkedIds.has(q.id)
                        ? 'bg-amber-100 border-amber-300 text-amber-900 shadow-2xs'
                        : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-600'
                        }`}
                      title={bookmarkedIds.has(q.id) ? 'Saved in Revision Bank' : 'Save for Revision'}
                    >
                      <Bookmark className={`w-3.5 h-3.5 ${bookmarkedIds.has(q.id) ? 'fill-amber-500 text-amber-600' : 'text-slate-400'}`} />
                      <span className="text-[11px] font-bold hidden sm:inline">
                        {bookmarkedIds.has(q.id) ? 'Saved' : 'Save'}
                      </span>
                    </button>
                    {!isPreview && (
                      <button
                        type="button"
                        disabled={reportedQIds.has(q.id)}
                        onClick={() => setReportTarget({
                          quizId: quiz.id,
                          quizTitle: quiz.title,
                          questionId: q.id,
                          questionNumber: idx + 1,
                          questionTextPreview: (q.questionEnglish || q.questionText || '').slice(0, 400),
                        })}
                        className={`px-2 py-1 rounded-lg border text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
                          reportedQIds.has(q.id)
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-700 cursor-default'
                            : 'bg-white hover:bg-amber-50 border-slate-200 text-slate-500 hover:text-amber-700 hover:border-amber-200'
                        }`}
                        title={reportedQIds.has(q.id) ? 'Reported for Admin review' : 'Report wrong answer key or typo'}
                      >
                        <Flag className="w-3.5 h-3.5" />
                        <span className="text-[11px] font-semibold hidden sm:inline">
                          {reportedQIds.has(q.id) ? 'Reported' : 'Report'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Reading Comprehension Passage */}
                {q.passage && (
                  <div className="my-2.5 rounded-xl border border-blue-200/90 bg-gradient-to-br from-blue-50/70 via-indigo-50/30 to-white p-3.5 space-y-1.5 shadow-2xs">
                    <div className="flex items-center space-x-2 text-xs font-bold text-blue-950 uppercase">
                      <BookOpen className="w-3.5 h-3.5 text-blue-600" />
                      <span>Reading Comprehension Passage</span>
                    </div>
                    <div className="text-xs sm:text-sm text-slate-800 leading-relaxed font-serif max-h-56 overflow-y-auto pr-2 custom-scrollbar whitespace-pre-line border border-blue-100/60 rounded-lg p-2.5 bg-white/80">
                      {q.passage}
                    </div>
                  </div>
                )}

                {/* Question Content */}
                <div>{renderQuestionText(q)}</div>

                {/* Question Image */}
                {q.imageUrl && (
                  <div className="my-2 rounded border border-slate-200 bg-slate-50 p-2 max-w-lg">
                    <img src={q.imageUrl} alt={`Question ${idx + 1} Diagram`} className="w-full object-contain max-h-72 rounded" />
                  </div>
                )}

                {/* Match the Following List I vs List II Box */}
                {q.questionType === 'match_following' && (q.listI || q.listII) && (
                  <div className="my-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-xs">
                      {q.listI && q.listI.some(Boolean) && (
                        <div className="space-y-2">
                          <span className="text-slate-900 font-extrabold block border-b border-slate-200 pb-1.5 font-mono uppercase">
                            {q.listITitle || 'List I'}
                          </span>
                          {q.listI.map((item, itemIdx) => {
                            if (!item) return null;
                            const hindiItem = autoHindiMap[q.id]?.listI?.[itemIdx];
                            const prefix = getItemPrefix(itemIdx, q.listIOrder || 'alpha_upper');
                            const displayText = cleanItemText(item);
                            const displayHindi = hindiItem ? cleanItemText(hindiItem) : '';

                            return (
                              <div key={itemIdx} className="p-2.5 rounded-lg bg-white border border-slate-200 font-medium text-slate-800 flex items-start gap-2 shadow-2xs">
                                {prefix && (
                                  <span className="w-6 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-900 font-mono font-bold text-xs text-center shrink-0 select-none">
                                    {prefix}
                                  </span>
                                )}
                                <div className="flex-1 min-w-0">
                                  {languageMode === 'en' && displayText}
                                  {languageMode === 'hi' && (displayHindi || displayText)}
                                  {languageMode === 'dual' && (
                                    <div className="space-y-0.5">
                                      <div>{displayText}</div>
                                      {displayHindi && displayHindi !== displayText && (
                                        <div className="text-[11px] text-slate-500 font-normal">{displayHindi}</div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {q.listII && q.listII.some(Boolean) && (
                        <div className="space-y-2">
                          <span className="text-slate-900 font-extrabold block border-b border-slate-200 pb-1.5 font-mono uppercase">
                            {q.listIITitle || 'List II'}
                          </span>
                          {q.listII.map((item, itemIdx) => {
                            if (!item) return null;
                            const hindiItem = autoHindiMap[q.id]?.listII?.[itemIdx];
                            const prefix = getItemPrefix(itemIdx, q.listIIOrder || 'roman_upper');
                            const displayText = cleanItemText(item);
                            const displayHindi = hindiItem ? cleanItemText(hindiItem) : '';

                            return (
                              <div key={itemIdx} className="p-2.5 rounded-lg bg-white border border-slate-200 font-medium text-slate-800 flex items-start gap-2 shadow-2xs">
                                {prefix && (
                                  <span className="w-6 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-900 font-mono font-bold text-xs text-center shrink-0 select-none">
                                    {prefix}
                                  </span>
                                )}
                                <div className="flex-1 min-w-0">
                                  {languageMode === 'en' && displayText}
                                  {languageMode === 'hi' && (displayHindi || displayText)}
                                  {languageMode === 'dual' && (
                                    <div className="space-y-0.5">
                                      <div>{displayText}</div>
                                      {displayHindi && displayHindi !== displayText && (
                                        <div className="text-[11px] text-slate-500 font-normal">{displayHindi}</div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Option Choices Status Grid */}
                {(() => {
                  const orderedOptions = [...(q.options || [])].sort((a, b) => String(a.id).localeCompare(String(b.id)));
                  return (
                    <div className="grid grid-cols-1 gap-2.5 pt-1">
                      {orderedOptions.map((opt) => {
                        const optCleanId = String(opt.id || '').trim().toUpperCase();
                        const isMSQq = q.questionType === 'multiple_select';
                        const isCandidateChoice = isMSQq
                          ? selectedOptIds.some((sid) => String(sid || '').trim().toUpperCase() === optCleanId)
                          : String(selectedOptId || '').trim().toUpperCase() === optCleanId;
                        const correctIds = (Array.isArray(q.correctOptionIds) && q.correctOptionIds.length > 0)
                          ? q.correctOptionIds
                          : (q.correctOptionId ? [q.correctOptionId] : []);
                        const isRightAnswer = correctIds.some((cid) => String(cid || '').trim().toUpperCase() === optCleanId);
                        const hindiOptText = autoHindiMap[q.id]?.options?.[opt.id];

                        let optStyle = 'bg-slate-50 border-slate-200 text-slate-700';

                        if (isRightAnswer) {
                          optStyle = 'bg-emerald-50 border-emerald-400 text-emerald-950 font-medium';
                        } else if (isCandidateChoice && !isRightAnswer) {
                          optStyle = 'bg-rose-50 border-rose-300 text-rose-950';
                        }

                        return (
                          <div
                            key={opt.id}
                            className={`p-2.5 rounded border flex items-center justify-between text-xs transition-colors ${optStyle}`}
                          >
                            <div className="flex items-center space-x-2.5">
                              <span className={`w-5 h-5 rounded font-mono font-bold text-xs flex items-center justify-center flex-shrink-0 ${isRightAnswer
                                ? 'bg-emerald-600 text-white'
                                : isCandidateChoice
                                  ? 'bg-rose-600 text-white'
                                  : 'bg-slate-200 text-slate-700'
                                }`}>
                                {opt.id}
                              </span>
                              <div className="flex flex-col text-left">
                                <span className="font-medium">
                                  {languageMode === 'hi' && hindiOptText ? hindiOptText : opt.text}
                                </span>
                                {languageMode === 'dual' && hindiOptText && hindiOptText !== opt.text && (
                                  <span className="text-[11px] text-slate-500 pt-0.5">
                                    {hindiOptText}
                                  </span>
                                )}
                              </div>
                            </div>

                            {isCandidateChoice && (
                              <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-white border border-slate-300 text-slate-700 flex-shrink-0">
                                Candidate Choice
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}

                {/* Explanation Box */}
                <div className="p-3 rounded bg-slate-50 border border-slate-200 text-xs space-y-1">
                  <span className="font-semibold text-slate-900 flex items-center space-x-1.5">
                    <HelpCircle className="w-3.5 h-3.5 text-blue-600" />
                    <span>Standard Answer Key & Explanation:</span>
                  </span>
                  <div className="text-slate-700 leading-relaxed space-y-1">
                    {(() => {
                      const effectiveCorrectId = q.correctOptionId || q.correctOptionIds?.[0] || '';
                      const matchedOpt = effectiveCorrectId ? (q.options || []).find(o => o.id === effectiveCorrectId) : null;
                      const defaultExp = matchedOpt
                        ? `Option (${effectiveCorrectId}): "${matchedOpt.text}" is the correct answer according to standard key.`
                        : effectiveCorrectId
                          ? `Option (${effectiveCorrectId}) is the correct answer according to standard key.`
                          : 'Official answer key recorded in examination database.';
                      const rawExp = q.explanation || defaultExp;
                      const hindiExp = q.explanationHindi || autoHindiMap[q.id]?.explanation;

                      if (languageMode === 'en') {
                        return <p>{rawExp}</p>;
                      }
                      if (languageMode === 'hi') {
                        return <p>{hindiExp || rawExp}</p>;
                      }
                      return (
                        <div className="space-y-1">
                          <p>{rawExp}</p>
                          {hindiExp && hindiExp !== rawExp && (
                            <p className="text-slate-600 pt-1 border-t border-slate-200">
                              <span className="text-[11px] font-mono font-bold text-amber-800 bg-amber-50 border border-amber-200 px-1 py-0.2 rounded mr-1">HI</span>
                              {hindiExp}
                            </p>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </div>

                {/* 4.5 AI Question Tutor ("Explain My Mistake") */}
                {!isPreview && currentUser && (
                  <AiExplainButton
                    questionId={q.id}
                    questionText={q.questionEnglish || q.questionText || ''}
                    options={q.options || []}
                    correctOptionId={q.correctOptionId}
                    selectedOptionId={uAns?.selectedOptionId || (uAns?.selectedOptionIds?.join(',') || '')}
                  />
                )}

                {/* 5. Question Discussion & Doubts Forum (mounted lazily on demand) */}
                {openDiscussionIds.has(q.id) ? (
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => setOpenDiscussionIds((prev) => {
                        const next = new Set(prev);
                        next.delete(q.id);
                        return next;
                      })}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-blue-600" />
                      <span>Hide Discussion</span>
                    </button>
                    <QuestionDiscussion
                      quizId={quiz.id}
                      questionId={q.id}
                      questionNumber={idx + 1}
                    />
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setOpenDiscussionIds((prev) => new Set([...prev, q.id]))}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5 text-blue-600" />
                    <span>Show Discussion & Doubts</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
      )}

      {/* Official Verifiable Certificate Modal */}
      {showCertModal && (
        <Suspense fallback={null}>
          <CertificateModal
            result={result}
            onClose={() => setShowCertModal(false)}
          />
        </Suspense>
      )}

      <ReportQuestionModal
        target={reportTarget}
        onClose={() => setReportTarget(null)}
        onReported={(qId) => setReportedQIds((prev) => new Set([...prev, qId]))}
      />
    </div>
  );
};
