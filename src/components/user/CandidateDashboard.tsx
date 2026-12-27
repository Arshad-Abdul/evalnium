import React, { useEffect, useState, lazy, Suspense } from 'react';
import { ScorecardSkeleton } from '../common/Skeletons';
import type { Quiz, Question, QuizAttemptResult } from '../../types/quiz';
import { useAuth } from '../../context/AuthContext';
import { fetchQuizReviewFromCloud } from '../../utils/storage';
import { parseISTDateMs } from '../../utils/countdown';
import { AiStudyPlanCard } from './AiHelpers';
import {
  Award,
  TrendingUp,
  Clock,
  ArrowRight,
  ArrowLeft,
  Play,
  Eye,
  X,
  Activity,
  Search,
  User,
  CheckCircle2,
  Circle,
} from 'lucide-react';
import { EditProfileModal } from '../auth/EditProfileModal';
import { MistakeNotebookSection } from './MistakeNotebookSection';
import { RevisionHubView } from './RevisionHubView';
import { AiCareerCounselorView } from './AiCareerCounselorView';
import { AiMockInterviewView } from './AiMockInterviewView';
import { StudyConsistencyHeatmap, SyllabusMasteryTracker } from './DashboardConsistencyAndSyllabus';
import { ExamCountdownWidget } from './ExamCountdownAndUpcomingBar';
import { MobileCollapsibleSection } from '../common/MobileCollapsibleSection';

const PDFCertificateModal = lazy(() => import('./PDFCertificateModal').then(m => ({ default: m.PDFCertificateModal })));
const ExamResultView = lazy(() => import('./ExamResultView').then(m => ({ default: m.ExamResultView })));

interface CandidateDashboardProps {
  quizzes: Quiz[];
  attemptsHistory: QuizAttemptResult[];
  onSelectQuiz: (quiz: Quiz) => void;
  onNavigateToCatalog: () => void;
  onRequireAuth?: () => void;
  onNavigateToDoubts?: () => void;
  onOpenJob?: (slug: string) => void;
  initialHubTab?: 'overview' | 'mistakes' | 'saved' | 'career' | 'interview';
  initialInterviewPost?: string | null;
}

export const CandidateDashboard: React.FC<CandidateDashboardProps> = ({
  quizzes,
  attemptsHistory,
  onSelectQuiz,
  onNavigateToCatalog,
  onRequireAuth,
  onNavigateToDoubts,
  onOpenJob,
  initialHubTab = 'overview',
  initialInterviewPost = null,
}) => {
  const { currentUser } = useAuth();
  const [hubTab, setHubTab] = useState<'overview' | 'mistakes' | 'saved' | 'career' | 'interview'>(initialHubTab);
  const [onboardingDismissed, setOnboardingDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('evalnium_dash_onboarding_dismissed_v1') === '1';
    } catch {
      return false;
    }
  });
  const [interviewPostOverride, setInterviewPostOverride] = useState<string | null>(initialInterviewPost);
  const [visitedHubTabs, setVisitedHubTabs] = useState<Set<'overview' | 'mistakes' | 'saved' | 'career' | 'interview'>>(
    () => new Set([initialHubTab])
  );

  useEffect(() => {
    if (initialInterviewPost) setInterviewPostOverride(initialInterviewPost);
  }, [initialInterviewPost]);

  useEffect(() => {
    setHubTab(initialHubTab);
    setVisitedHubTabs((prev) => {
      if (prev.has(initialHubTab)) return prev;
      const next = new Set(prev);
      next.add(initialHubTab);
      return next;
    });
  }, [initialHubTab]);

  const handleSelectHubTab = (tab: 'overview' | 'mistakes' | 'saved' | 'career' | 'interview') => {
    setHubTab(tab);
    setVisitedHubTabs((prev) => {
      if (prev.has(tab)) return prev;
      const next = new Set(prev);
      next.add(tab);
      return next;
    });
  };
  const [selectedCertAttempt, setSelectedCertAttempt] = useState<QuizAttemptResult | null>(null);
  const [reviewAttempt, setReviewAttempt] = useState<QuizAttemptResult | null>(null);
  const [reviewQuestions, setReviewQuestions] = useState<Question[] | null>(null);
  const [historyLimit, setHistoryLimit] = useState<10 | 25 | 'all'>(10);
  const [attemptSearch, setAttemptSearch] = useState<string>('');
  const [attemptTopicFilter, setAttemptTopicFilter] = useState<string>('All');
  const [attemptPage, setAttemptPage] = useState<number>(1);
  const [subtopicSearch, setSubtopicSearch] = useState<string>('');
  const [subtopicSort, setSubtopicSort] = useState<'weak' | 'strong' | 'mastered'>('weak');
  const [subtopicPage, setSubtopicPage] = useState<number>(1);
  const [timeSubPage, setTimeSubPage] = useState<number>(1);
  const [timeSubSearch, setTimeSubSearch] = useState<string>('');
  const [timeSpeedFilter, setTimeSpeedFilter] = useState<'all' | 'Slow' | 'Optimal' | 'Fast'>('all');
  const [slowQPage, setSlowQPage] = useState<number>(1);
  const [subjectCardTab, setSubjectCardTab] = useState<'subjects' | 'subtopics'>('subjects');
  const [subjectPage, setSubjectPage] = useState<number>(1);
  const [showEditProfileModal, setShowEditProfileModal] = useState<boolean>(false);
  const [subtopicAnalytics, setSubtopicAnalytics] = useState<Array<{
    tag: string;
    activeCount: number;
    masteredCount: number;
    totalWrongCount: number;
    recoveryPct: number;
  }>>([]);
  const [timeAnalytics, setTimeAnalytics] = useState<{
    subjectTimeStats: Array<{ subject: string; totalSeconds: number; questionCount: number; avgSeconds: number; accuracyPct: number }>;
    subtopicTimeStats: Array<{ subtopic: string; totalSeconds: number; questionCount: number; avgSeconds: number; correctCount: number; wrongCount: number; skippedCount: number; accuracyPct: number; speedTag: 'Fast' | 'Optimal' | 'Slow' }>;
    slowestQuestions: Array<{ questionId: string; questionText: string; quizTitle: string; subtopic: string; timeSpentSeconds: number; status: 'correct' | 'wrong' | 'skipped'; markedForReview: boolean }>;
    reviewPattern: { totalMarkedForReview: number; markedWrongCount: number; markedCorrectCount: number };
    bookmarkedSubtopics: Array<{ subtopic: string; count: number }>;
    bookmarkedCount: number;
    repeatExamStats: Array<{ quizTitle: string; attemptCount: number; firstPct: number; latestPct: number; deltaPct: number }>;
    dashboardSubtopicPreviewCount: number;
  } | null>(null);

  useEffect(() => {
    if (!currentUser?.email) return;
    let active = true;
    fetch('/api/dashboard/subtopic-analytics', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && Array.isArray(d?.subtopics)) {
          setSubtopicAnalytics(d.subtopics);
        }
      })
      .catch(() => {});
    fetch('/api/dashboard/time-analytics', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d && Array.isArray(d.subtopicTimeStats)) {
          setTimeAnalytics(d);
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, [currentUser?.email]);

  useEffect(() => { setAttemptPage(1); }, [attemptSearch, attemptTopicFilter]);
  useEffect(() => { setSubtopicPage(1); }, [subtopicSearch, subtopicSort]);
  useEffect(() => { setTimeSubPage(1); }, [timeSubSearch, timeSpeedFilter]);

  useEffect(() => {
    let active = true;
    if (!reviewAttempt) {
      setReviewQuestions(null);
      return;
    }
    const matched = quizzes.find(q => q.id === reviewAttempt.quizId);
    if (!matched || matched.hideResultQuestions || matched.questions.length > 0) {
      setReviewQuestions(null);
      return;
    }
    fetchQuizReviewFromCloud(reviewAttempt.quizId).then(({ questions }) => {
      if (active && questions) setReviewQuestions(questions);
    });
    return () => { active = false; };
  }, [reviewAttempt, quizzes]);

  const myAttempts = attemptsHistory.filter(attempt => {
    if (!currentUser) return false;
    if (currentUser.email && attempt.candidateEmail) {
      return attempt.candidateEmail.toLowerCase().trim() === currentUser.email.toLowerCase().trim();
    }
    return Boolean(currentUser.name && attempt.candidateName.trim().toLowerCase() === currentUser.name.trim().toLowerCase());
  });

  const chronologicalAttempts = [...myAttempts].sort(
    (a, b) => new Date(a.attemptedAt).getTime() - new Date(b.attemptedAt).getTime()
  );
  const visibleChartAttempts =
    historyLimit === 'all' ? chronologicalAttempts : chronologicalAttempts.slice(-historyLimit);
  const chartStartNumber = chronologicalAttempts.length - visibleChartAttempts.length;

  const totalAttemptsCount = myAttempts.length;
  const resolveAttemptPassMeta = (attempt: QuizAttemptResult) => {
    const normTitle = (attempt.quizTitle || '').trim().toLowerCase();
    const matchedQuiz = quizzes.find(
      (q) => q.id === attempt.quizId || (normTitle && q.title.trim().toLowerCase() === normTitle)
    );
    const isNoCutoff = matchedQuiz
      ? !matchedQuiz.passingPercentage || Number(matchedQuiz.passingPercentage) <= 0
      : Boolean(attempt.passed && Number(attempt.percentage) <= 0);
    const isPassed = isNoCutoff
      ? false
      : matchedQuiz
      ? attempt.percentage >= Number(matchedQuiz.passingPercentage)
      : Boolean(attempt.passed);
    return { isNoCutoff, isPassed };
  };
  const cutoffAttemptsCount = myAttempts.filter((a) => !resolveAttemptPassMeta(a).isNoCutoff).length;
  const practiceAttemptsCount = totalAttemptsCount - cutoffAttemptsCount;
  const totalPassedCount = myAttempts.filter((a) => resolveAttemptPassMeta(a).isPassed).length;

  const totalScorePercentageSum = myAttempts.reduce((acc, curr) => acc + curr.percentage, 0);
  const averagePercentage = totalAttemptsCount > 0 ? Math.round((totalScorePercentageSum / totalAttemptsCount) * 10) / 10 : 0;

  const totalCorrectCount = myAttempts.reduce((acc, curr) => acc + (curr.correctAnswers || 0), 0);
  const totalAttemptedQuestionsCount = myAttempts.reduce((acc, curr) => acc + ((curr.correctAnswers || 0) + (curr.wrongAnswers || 0)), 0);
  const totalQuestionsCount = myAttempts.reduce((acc, curr) => {
    const qCount = curr.totalQuestions || ((curr.correctAnswers || 0) + (curr.wrongAnswers || 0) + (curr.skippedQuestions || 0));
    return acc + qCount;
  }, 0);
  const accuracyRate = totalAttemptedQuestionsCount > 0 ? Math.round((totalCorrectCount / totalAttemptedQuestionsCount) * 100) : 0;

  const platformScoreSum = attemptsHistory.reduce((acc, curr) => acc + curr.percentage, 0);
  const platformAvgPercentage = attemptsHistory.length > 0 ? Math.round((platformScoreSum / attemptsHistory.length) * 10) / 10 : 0;

  const calculateStreak = (attempts: QuizAttemptResult[]) => {
    if (attempts.length === 0) return 0;

    const sorted = [...attempts].sort((a, b) => new Date(b.attemptedAt).getTime() - new Date(a.attemptedAt).getTime());
    const dates = Array.from(new Set(sorted.map(a => new Date(a.attemptedAt).toLocaleDateString('en-CA'))));
    if (dates.length === 0) return 0;

    const today = new Date().toLocaleDateString('en-CA');
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toLocaleDateString('en-CA');

    if (dates[0] !== today && dates[0] !== yesterday) return 0;

    let streak = 0;
    let currentDate = new Date(dates[0]);

    for (let i = 0; i < dates.length; i++) {
      const d = new Date(dates[i]);
      const diffTime = Math.abs(currentDate.getTime() - d.getTime());
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

      if (diffDays === 0 || diffDays === 1) {
        streak++;
        currentDate = d;
      } else {
        break;
      }
    }
    return streak;
  };

  const currentStreak = calculateStreak(myAttempts);

  const topicStatsMap: Record<string, { totalPct: number; count: number }> = {};
  myAttempts.forEach(attempt => {
    const matchedQuiz = quizzes.find(q => q.id === attempt.quizId || q.title === attempt.quizTitle);
    const t = (matchedQuiz?.topic || attempt.topic || 'General').replace(/\s+/g, ' ').trim();
    if (!topicStatsMap[t]) {
      topicStatsMap[t] = { totalPct: 0, count: 0 };
    }
    topicStatsMap[t].totalPct += attempt.percentage;
    topicStatsMap[t].count += 1;
  });

  const topicMasteryList = Object.entries(topicStatsMap).map(([topicName, data]) => {
    const avg = Math.round(data.totalPct / data.count);
    return {
      topicName,
      avgPercentage: avg,
      attemptCount: data.count,
      isWeak: avg < 60,
    };
  }).sort((a, b) => a.avgPercentage - b.avgPercentage);

  // Scroll cleanly to top when opening Full-Page Past Exam Analysis
  useEffect(() => {
    if (reviewAttempt) {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, [reviewAttempt]);

  // Full-Page Past Exam Analysis View (replaces cramped overlay modal)
  if (reviewAttempt) {
    const reviewQuiz = quizzes.find((q) => q.id === reviewAttempt.quizId);
    return (
      <div className="space-y-4">
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setReviewAttempt(null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Dashboard</span>
            </button>
            <div className="min-w-0">
              <h2 className="font-bold text-slate-900 text-sm sm:text-base truncate">{reviewAttempt.quizTitle}</h2>
              <p className="text-[11px] text-slate-500 font-mono truncate">
                Attempted on {new Date(reviewAttempt.attemptedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
              </p>
            </div>
          </div>
        </div>

        {reviewQuiz ? (
          <Suspense fallback={<ScorecardSkeleton />}>
            <ExamResultView
              result={reviewAttempt}
              quiz={reviewQuestions ? { ...reviewQuiz, questions: reviewQuestions } : reviewQuiz}
              onRetake={() => { setReviewAttempt(null); onSelectQuiz(reviewQuiz); }}
              onGoHome={() => setReviewAttempt(null)}
            />
          </Suspense>
        ) : (
          <div className="portal-card p-12 text-center space-y-2">
            <p className="font-bold text-slate-800">Exam Paper Not Found</p>
            <p className="text-xs text-slate-500">The examination paper for this attempt is no longer active.</p>
            <button
              type="button"
              onClick={() => setReviewAttempt(null)}
              className="mt-3 px-4 py-1.5 rounded-lg bg-slate-900 text-white font-semibold text-xs cursor-pointer"
            >
              Back to Dashboard
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Clean Workspace Greeting */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {currentUser?.avatarUrl ? (
            <img
              src={currentUser.avatarUrl}
              alt=""
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-full object-cover border border-slate-200 shrink-0"
            />
          ) : (
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-blue-700 text-white font-bold text-base sm:text-lg flex items-center justify-center shrink-0">
              {currentUser?.name ? currentUser.name.charAt(0).toUpperCase() : 'U'}
            </div>
          )}
          <div className="min-w-0">
            <h1 className="text-lg sm:text-2xl font-bold text-slate-900 tracking-tight truncate">
              {currentUser?.name || 'Candidate'}
            </h1>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12.5px] text-slate-500 mt-0.5">
              {currentUser?.targetExam ? (
                <span>Target: <strong className="font-semibold text-slate-700">{currentUser.targetExam}</strong></span>
              ) : (
                <span>Performance overview &amp; study hub</span>
              )}
              {currentStreak > 0 && (
                <>
                  <span className="text-slate-300">·</span>
                  <span className="font-semibold text-amber-700">{currentStreak}-day streak</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowEditProfileModal(true)}
            className="px-3 py-2 rounded-lg bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            title="Edit Profile, Photo & Target Exam"
          >
            <User className="w-3.5 h-3.5 text-slate-500" />
            <span>Edit Profile</span>
          </button>
          <button
            type="button"
            onClick={onNavigateToCatalog}
            className="hidden sm:flex px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-semibold text-xs items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-white" />
            <span>Browse Exams</span>
          </button>
        </div>
      </div>

      {/* Unified Study Hub Navigation Tabs — Clean X.com / LinkedIn Evalnium Blue underline bar */}
      <nav aria-label="Study Hub sections" className="flex items-center gap-1 sm:gap-6 overflow-x-auto no-scrollbar border-b border-slate-200 -mx-1 px-1 text-[13.5px] font-semibold">
        {([
          { id: 'overview', label: 'Performance & AI Plan', shortLabel: 'Overview' },
          { id: 'mistakes', label: 'Mistake Notebook', shortLabel: 'Mistakes' },
          { id: 'saved', label: 'Saved Questions', shortLabel: 'Saved' },
          { id: 'career', label: 'AI Career Advisor', shortLabel: 'Career AI' },
          { id: 'interview', label: 'Mock Interview', shortLabel: 'Interview' },
        ] as const).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => handleSelectHubTab(tab.id)}
            className={`px-3 py-2.5 sm:px-0 sm:pt-0 sm:pb-3 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              hubTab === tab.id
                ? 'text-blue-700 border-blue-700 font-semibold'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            <span className="sm:hidden">{tab.shortLabel}</span>
            <span className="hidden sm:inline">{tab.label}</span>
          </button>
        ))}
      </nav>

      {/* Keep Mistake Notebook, Saved Questions & visited AI Career tabs mounted with `hidden` for 0ms instant switching */}
      {visitedHubTabs.has('mistakes') && (
        <div className={hubTab === 'mistakes' ? '' : 'hidden'}>
          <MistakeNotebookSection onNavigateToDoubts={onNavigateToDoubts} />
        </div>
      )}

      {visitedHubTabs.has('saved') && (
        <div className={hubTab === 'saved' ? '' : 'hidden'}>
          <RevisionHubView
            quizzes={quizzes}
            onNavigateToCatalog={onNavigateToCatalog}
            onSelectQuiz={onSelectQuiz}
            onRequireAuth={onRequireAuth}
            onNavigateToDoubts={onNavigateToDoubts}
            embedded
          />
        </div>
      )}

      {visitedHubTabs.has('career') && (
        <div className={hubTab === 'career' ? '' : 'hidden'}>
          <AiCareerCounselorView
            onOpenJob={onOpenJob}
            onPracticeMockInterview={(postLabel) => {
              setInterviewPostOverride(postLabel);
              handleSelectHubTab('interview');
            }}
          />
        </div>
      )}

      {visitedHubTabs.has('interview') && (
        <div className={hubTab === 'interview' ? '' : 'hidden'}>
          <AiMockInterviewView initialTargetPost={interviewPostOverride || initialInterviewPost} />
        </div>
      )}

      <div className={hubTab === 'overview' ? 'space-y-4 sm:space-y-6' : 'hidden'}>
      {/* First-Time 3-Step Quick-Start Onboarding Checklist (shown until 2 mock tests completed) */}
      {!onboardingDismissed && totalAttemptsCount < 2 && (() => {
        const hasTarget = Boolean(currentUser?.targetExam && currentUser.targetExam.trim().length > 0);
        const hasFirstTest = totalAttemptsCount >= 1;
        const hasTwoTests = totalAttemptsCount >= 2;
        const doneCount = [hasTarget, hasFirstTest, hasTwoTests].filter(Boolean).length;
        const starterQuiz = quizzes.find((q) => q.isPublished !== false && q.quizType !== 'live_contest') || quizzes[0];
        return (
          <section className="bg-white border border-blue-200 rounded-xl p-4 sm:p-5 space-y-3.5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700">Quick-Start Checklist</span>
                  <span className="px-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-blue-800 text-[11px] font-mono font-bold">
                    {doneCount}/3 Done
                  </span>
                </div>
                <h2 className="text-base font-bold text-slate-900 mt-0.5">Get Your Personalized LIS Prep Running in 3 Steps</h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setOnboardingDismissed(true);
                  try { localStorage.setItem('evalnium_dash_onboarding_dismissed_v1', '1'); } catch { }
                }}
                aria-label="Dismiss quick-start checklist"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full bg-blue-700 rounded-full transition-all duration-300"
                style={{ width: `${Math.round((doneCount / 3) * 100)}%` }}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {/* Step 1 */}
              <div className={`p-3.5 rounded-xl border flex flex-col justify-between gap-2.5 ${hasTarget ? 'bg-emerald-50/50 border-emerald-200' : 'bg-slate-50/70 border-slate-200'}`}>
                <div className="flex items-start gap-2">
                  {hasTarget
                    ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    : <Circle className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />}
                  <div>
                    <div className="text-xs font-bold text-slate-900">1. Set Target LIS Exam</div>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      {hasTarget ? `Saved: ${currentUser?.targetExam}` : 'Tell Evalnium whether you target UGC NET, KVS/NVS, or IIT Librarian.'}
                    </p>
                  </div>
                </div>
                {!hasTarget && (
                  <button
                    type="button"
                    onClick={() => setShowEditProfileModal(true)}
                    className="self-start px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-xs font-semibold text-slate-800 cursor-pointer"
                  >
                    Set Target Exam
                  </button>
                )}
              </div>

              {/* Step 2 */}
              <div className={`p-3.5 rounded-xl border flex flex-col justify-between gap-2.5 ${hasFirstTest ? 'bg-emerald-50/50 border-emerald-200' : 'bg-blue-50/40 border-blue-200'}`}>
                <div className="flex items-start gap-2">
                  {hasFirstTest
                    ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    : <Circle className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />}
                  <div>
                    <div className="text-xs font-bold text-slate-900">2. Complete 1st Free Mock Test</div>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      {hasFirstTest ? 'Completed! Your Mistake Notebook & Heatmap are now active.' : 'Starts your 365-day Study Heatmap, Syllabus Tracker & Mistake Notebook.'}
                    </p>
                  </div>
                </div>
                {!hasFirstTest && (
                  <button
                    type="button"
                    onClick={() => (starterQuiz ? onSelectQuiz(starterQuiz) : onNavigateToCatalog())}
                    className="self-start px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Play className="w-3 h-3 fill-white" />
                    <span>Start 1st Mock Test</span>
                  </button>
                )}
              </div>

              {/* Step 3 */}
              <div className="p-3.5 rounded-xl border bg-slate-50/70 border-slate-200 flex flex-col justify-between gap-2.5">
                <div className="flex items-start gap-2">
                  <Circle className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-xs font-bold text-slate-900">3. Unlock AI Weakness Study Plan</div>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Complete 2 tests ({totalAttemptsCount}/2 done) so AI builds a real plan from your weak subtopics &amp; speed traps.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onNavigateToCatalog}
                  className="self-start px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-xs font-semibold text-slate-800 inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Browse All Mock Tests</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            </div>
          </section>
        );
      })()}

      {/* Unified 4-Cell Ledger Metric Strip (Clean 2x2 grid on mobile, 4-col bar on desktop) */}
      <div className="portal-card overflow-hidden grid grid-cols-2 lg:grid-cols-4 border-collapse">
        <div className="p-3.5 sm:p-5 space-y-1 border-b border-r lg:border-b-0 border-slate-200">
          <span className="text-[11px] sm:text-xs font-medium text-slate-500 block">Tests Completed</span>
          <div className="flex items-baseline gap-1.5 sm:gap-2">
            <span className="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">{totalAttemptsCount}</span>
            <span className="text-[11px] sm:text-xs text-slate-400">attempts</span>
          </div>
        </div>

        <div className="p-3.5 sm:p-5 space-y-1 border-b lg:border-b-0 lg:border-r border-slate-200">
          <span className="text-[11px] sm:text-xs font-medium text-slate-500 block">Average Score</span>
          <div className="flex items-baseline gap-1.5 sm:gap-2">
            <span className="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">{averagePercentage}%</span>
            <span className="text-[11px] sm:text-xs text-slate-400">overall</span>
          </div>
        </div>

        <div
          className="p-3.5 sm:p-5 space-y-1 border-r border-slate-200"
          title={
            totalAttemptedQuestionsCount > 0
              ? `${accuracyRate}% attempt precision: ${totalCorrectCount} correct out of ${totalAttemptedQuestionsCount} answered questions (${totalQuestionsCount > totalAttemptedQuestionsCount ? `${totalQuestionsCount - totalAttemptedQuestionsCount} skipped` : '0 skipped'})`
              : 'No questions answered yet'
          }
        >
          <span className="text-xs font-medium text-slate-500 block">Accuracy</span>
          <div className="flex items-baseline gap-2">
            <span
              className={`text-2xl sm:text-3xl font-bold tabular-nums ${
                totalAttemptedQuestionsCount === 0
                  ? 'text-slate-400'
                  : accuracyRate >= 70 && averagePercentage >= 35
                  ? 'text-emerald-700'
                  : accuracyRate >= 50
                  ? 'text-amber-700'
                  : 'text-rose-700'
              }`}
            >
              {accuracyRate}%
            </span>
            <span className="text-xs text-slate-400">
              {totalAttemptedQuestionsCount > 0 ? `${totalCorrectCount}/${totalAttemptedQuestionsCount} answered` : '0 answered'}
            </span>
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-1">
          <span className="text-xs font-medium text-slate-500 block">Exams Passed</span>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl sm:text-3xl font-bold text-blue-700 tabular-nums">{totalPassedCount}</span>
            <span className="text-xs text-slate-400">
              {cutoffAttemptsCount > 0
                ? `of ${cutoffAttemptsCount} cutoff${practiceAttemptsCount > 0 ? ` · ${practiceAttemptsCount} practice` : ''}`
                : practiceAttemptsCount > 0
                ? `${practiceAttemptsCount} practice (no cutoff)`
                : 'qualified'}
            </span>
          </div>
        </div>
      </div>

      {/* Benchmark Strip */}
      {totalAttemptsCount > 0 && (
        <div className="portal-card px-3.5 py-2.5 sm:px-4 sm:py-3 bg-slate-50/70 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-slate-700 min-w-0">
            <Activity className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-blue-600 shrink-0" />
            <p className="sm:hidden truncate text-[12px]">
              {averagePercentage >= platformAvgPercentage ? (
                <>
                  <strong className="font-semibold text-emerald-700">+{(averagePercentage - platformAvgPercentage).toFixed(1)}%</strong> vs platform avg
                </>
              ) : (
                <>
                  <strong className="font-semibold text-slate-900">-{(platformAvgPercentage - averagePercentage).toFixed(1)}%</strong> vs platform avg
                </>
              )}
            </p>
            <p className="hidden sm:block">
              {averagePercentage >= platformAvgPercentage ? (
                <>
                  Your average is <strong className="font-semibold text-slate-900">{(averagePercentage - platformAvgPercentage).toFixed(1)}% above</strong> the platform average ({platformAvgPercentage}%).
                </>
              ) : (
                <>
                  Your average is <strong className="font-semibold text-slate-900">{(platformAvgPercentage - averagePercentage).toFixed(1)}% below</strong> the platform average ({platformAvgPercentage}%).
                </>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2 sm:gap-3 font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
            <span>You: <strong className="text-slate-800">{averagePercentage}%</strong></span>
            <span>·</span>
            <span>Avg: <strong className="text-slate-800">{platformAvgPercentage}%</strong></span>
          </div>
        </div>
      )}

      {/* AI Weakness Diagnosis & Flexible-Day Study Plan */}
      <AiStudyPlanCard />

      {/* 365-Day Study Consistency Heatmap */}
      <ExamCountdownWidget />

      {/* Mobile Grouped Hairline Analytics Card (LinkedIn/iOS style: 1 crisp container with divide-y on mobile, separate cards on desktop) */}
      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden sm:bg-transparent sm:border-0 sm:rounded-none sm:divide-y-0 sm:overflow-visible sm:space-y-6">
      <MobileCollapsibleSection
        title="Study Consistency Heatmap"
        subtitle="365-day daily streak & activity calendar"
        badge="365d"
        grouped
      >
        <StudyConsistencyHeatmap />
      </MobileCollapsibleSection>

      {/* Multi-Exam Syllabus Mastery Tracker */}
      <MobileCollapsibleSection
        title="Syllabus Mastery Tracker"
        subtitle="Strongest & weakest official exam syllabus units"
        badge="Units"
        grouped
      >
        <SyllabusMasteryTracker
          subtopicTimeStats={timeAnalytics?.subtopicTimeStats || []}
          subtopicWeakStats={subtopicAnalytics}
        />
      </MobileCollapsibleSection>

      {/* Subtopic Strength, Weakness & Mastery Breakdown (100% Coverage + Search + 9/page Pagination) */}
      {(subtopicAnalytics.length > 0 || (timeAnalytics && timeAnalytics.subtopicTimeStats.length > 0)) && (() => {
        const q = subtopicSearch.trim().toLowerCase();
        const timeLookup = new Map((timeAnalytics?.subtopicTimeStats || []).map((t) => [t.subtopic.toLowerCase(), t]));
        const mergedMap = new Map<string, {
          tag: string;
          activeCount: number;
          masteredCount: number;
          totalWrongCount: number;
          recoveryPct: number;
          accuracyPct: number;
          questionCount: number;
          correctCount: number;
          avgSeconds: number;
        }>();

        for (const s of subtopicAnalytics) {
          const key = s.tag.toLowerCase();
          const tStat = timeLookup.get(key);
          mergedMap.set(key, {
            tag: s.tag,
            activeCount: s.activeCount,
            masteredCount: s.masteredCount,
            totalWrongCount: s.totalWrongCount,
            recoveryPct: s.recoveryPct,
            accuracyPct: tStat ? tStat.accuracyPct : s.recoveryPct,
            questionCount: tStat ? tStat.questionCount : (s.activeCount + s.masteredCount),
            correctCount: tStat ? tStat.correctCount : s.masteredCount,
            avgSeconds: tStat ? tStat.avgSeconds : 0,
          });
        }
        for (const t of (timeAnalytics?.subtopicTimeStats || [])) {
          const key = t.subtopic.toLowerCase();
          if (!mergedMap.has(key)) {
            mergedMap.set(key, {
              tag: t.subtopic,
              activeCount: 0,
              masteredCount: t.correctCount,
              totalWrongCount: t.wrongCount,
              recoveryPct: t.accuracyPct,
              accuracyPct: t.accuracyPct,
              questionCount: t.questionCount,
              correctCount: t.correctCount,
              avgSeconds: t.avgSeconds,
            });
          }
        }

        const allMergedSubs = Array.from(mergedMap.values());
        const filteredSubs = allMergedSubs
          .filter((s) => !q || s.tag.toLowerCase().includes(q))
          .filter((s) => (subtopicSort === 'strong' ? s.questionCount > 0 && s.accuracyPct >= 50 : true))
          .sort((a, b) => {
            if (subtopicSort === 'strong') {
              return b.accuracyPct - a.accuracyPct || b.correctCount - a.correctCount || b.questionCount - a.questionCount;
            }
            if (subtopicSort === 'mastered') {
              return b.recoveryPct - a.recoveryPct || b.masteredCount - a.masteredCount || b.accuracyPct - a.accuracyPct;
            }
            return b.activeCount - a.activeCount || b.totalWrongCount - a.totalWrongCount;
          });
        const SUB_PER_PAGE = 9;
        const totalSubPages = Math.max(1, Math.ceil(filteredSubs.length / SUB_PER_PAGE));
        const safeSubPage = Math.min(subtopicPage, totalSubPages);
        const pageSubs = filteredSubs.slice((safeSubPage - 1) * SUB_PER_PAGE, safeSubPage * SUB_PER_PAGE);

        return (
          <MobileCollapsibleSection
            title="Subtopic Mastery"
            subtitle="Search most weak, strong & mastered subtopics"
            badge={`${allMergedSubs.length} topics`}
            grouped
          >
          <div className="portal-card p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:border-b sm:border-slate-100 sm:pb-3">
              <div className="hidden sm:block">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold text-slate-900">LIS Subtopic Strength, Weakness &amp; Mastery</h2>
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-[10.5px] font-mono font-semibold text-slate-600">
                    {allMergedSubs.length} subtopics
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {subtopicSort === 'strong'
                    ? 'Your strongest LIS subtopics ranked by exam accuracy & correct answers'
                    : 'Complete subtopic breakdown across all your practiced LIS questions & mistakes (100% coverage)'}
                </p>
              </div>
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
                <div className="relative col-span-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={subtopicSearch}
                    onChange={(e) => setSubtopicSearch(e.target.value)}
                    placeholder="Search..."
                    className="pl-7 pr-2.5 py-1.5 sm:py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 w-full sm:w-40 focus:outline-none focus:bg-white focus:border-blue-600"
                  />
                </div>
                <select
                  value={subtopicSort}
                  onChange={(e) => setSubtopicSort(e.target.value as 'weak' | 'strong' | 'mastered')}
                  aria-label="Sort subtopics"
                  className="px-2.5 py-1.5 sm:py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700 cursor-pointer w-full sm:w-auto"
                >
                  <option value="weak">Most Weak</option>
                  <option value="strong">Most Strong</option>
                  <option value="mastered">Most Mastered</option>
                </select>
                <button
                  type="button"
                  onClick={() => handleSelectHubTab('mistakes')}
                  className="col-span-2 sm:col-span-1 text-xs font-semibold text-blue-600 hover:text-blue-800 inline-flex items-center justify-end sm:justify-start gap-1 cursor-pointer"
                >
                  <span>Mistake Notebook</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {pageSubs.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                {subtopicSearch ? `No subtopics match "${subtopicSearch}".` : 'No strong subtopics (>=50% accuracy) recorded yet — complete more mock tests!'}
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {pageSubs.map((st) => {
                  const isWeak = st.activeCount >= 3;
                  const showStrongView = subtopicSort === 'strong';
                  const pctBar = showStrongView ? st.accuracyPct : st.recoveryPct;
                  return (
                    <div key={st.tag} className="p-3 rounded-lg bg-slate-50 border border-slate-200/80 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-slate-900 truncate">{st.tag}</span>
                        {showStrongView ? (
                          <span className="font-mono text-[11px] font-bold shrink-0 text-emerald-700">
                            {st.accuracyPct}% strong
                          </span>
                        ) : (
                          <span className={`font-mono text-[11px] font-bold shrink-0 ${
                            st.activeCount === 0 ? 'text-emerald-700' : isWeak ? 'text-rose-700' : 'text-amber-700'
                          }`}>
                            {st.activeCount === 0 ? 'Mastered' : `${st.activeCount} weak`}
                          </span>
                        )}
                      </div>
                      <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            pctBar >= 70 ? 'bg-emerald-600' : pctBar >= 30 ? 'bg-amber-500' : 'bg-rose-500'
                          }`}
                          style={{ width: `${Math.max(8, pctBar)}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>
                          {showStrongView
                            ? `${st.correctCount}/${st.questionCount} correct${st.avgSeconds > 0 ? ` · ${st.avgSeconds}s/Q` : ''}`
                            : `${st.masteredCount} mastered · ${st.totalWrongCount}× missed${st.avgSeconds > 0 ? ` · ${st.avgSeconds}s/Q` : ''}`}
                        </span>
                        <span className="font-mono">{pctBar}%</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {totalSubPages > 1 && (
              <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                <span className="text-[11px] font-mono text-slate-500">
                  Showing {(safeSubPage - 1) * SUB_PER_PAGE + 1}–{Math.min(safeSubPage * SUB_PER_PAGE, filteredSubs.length)} of {filteredSubs.length}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeSubPage === 1}
                    onClick={() => setSubtopicPage((p) => Math.max(1, p - 1))}
                    className="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 font-semibold cursor-pointer"
                  >
                    Prev
                  </button>
                  <span className="font-mono text-[11px] text-slate-600 px-1.5">
                    {safeSubPage} / {totalSubPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeSubPage === totalSubPages}
                    onClick={() => setSubtopicPage((p) => Math.min(totalSubPages, p + 1))}
                    className="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 font-semibold cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
          </MobileCollapsibleSection>
        );
      })()}

      {/* Score History (Full-Width 100% Card) */}
      <MobileCollapsibleSection
        title="Score History"
        subtitle="Test-by-test score progression chart"
        badge={`${chronologicalAttempts.length} tests`}
        grouped
      >
      <div className="portal-card p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 sm:border-b sm:border-slate-100 sm:pb-3">
            <div className="hidden sm:block">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-blue-600" />
                <span>Score History</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {chronologicalAttempts.length === 0
                  ? 'Completed test progression'
                  : historyLimit === 'all'
                    ? `All ${chronologicalAttempts.length} completed tests (oldest → latest)`
                    : `Last ${visibleChartAttempts.length} of ${chronologicalAttempts.length} completed tests (oldest → latest)`}
              </p>
            </div>

            {chronologicalAttempts.length > 0 && (
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200/70" role="group" aria-label="Score history range">
                {([
                  { value: 10, label: 'Last 10' },
                  { value: 25, label: 'Last 25' },
                  { value: 'all', label: `All (${chronologicalAttempts.length})` },
                ] as const).map((option) => (
                  <button
                    key={String(option.value)}
                    type="button"
                    onClick={() => setHistoryLimit(option.value)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      historyLimit === option.value
                        ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {myAttempts.length === 0 ? (
            <div className="h-52 flex items-center justify-center text-slate-400 text-xs border border-dashed border-slate-200 rounded-lg">
              No attempts recorded yet. Take a test to track your progress here.
            </div>
          ) : (
            <div className="space-y-3">
              <div className="relative h-52 w-full border border-slate-200 bg-slate-50/70 rounded-lg overflow-hidden">
                <div className="absolute inset-x-3 top-6 bottom-8 flex flex-col justify-between pointer-events-none opacity-45 z-0">
                  <div className="border-b border-dashed border-slate-300 w-full flex justify-end">
                    <span className="text-[11px] font-mono text-slate-500 -mt-2 mr-1">100%</span>
                  </div>
                  <div className="border-b border-dashed border-slate-300 w-full flex justify-end">
                    <span className="text-[11px] font-mono text-slate-500 -mt-2 mr-1">60% Pass</span>
                  </div>
                  <div className="border-b border-dashed border-slate-300 w-full flex justify-end">
                    <span className="text-[11px] font-mono text-slate-500 -mt-2 mr-1">0%</span>
                  </div>
                </div>

                <div className="h-full w-full overflow-x-auto">
                  <div className="h-full min-w-full w-max flex items-end justify-between gap-2 pt-6 pb-2 px-3">
                    {visibleChartAttempts.map((attempt, idx) => {
                      const pct = Math.round(attempt.percentage);
                      const barHeight = Math.min(100, Math.max(8, pct));
                      const attemptNumber = chartStartNumber + idx + 1;
                      const shortDate = new Date(attempt.attemptedAt).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                      });
                      const { isNoCutoff, isPassed } = resolveAttemptPassMeta(attempt);

                      return (
                        <div key={attempt.id || idx} className="h-full flex-1 min-w-[44px] flex flex-col items-center justify-end group relative z-10">
                          <div className="absolute top-0 bg-slate-900 text-white text-[11px] font-mono px-2 py-0.5 rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-30 shadow">
                            <span>{attempt.quizTitle} ({shortDate}): <strong>{pct}%</strong>{isNoCutoff ? ' · Practice' : ''}</span>
                          </div>

                          <span className="text-[11px] font-mono font-semibold mb-1 text-slate-700 tabular-nums">
                            {pct}%
                          </span>

                          <div className="w-full max-w-[30px] h-32 bg-slate-200/80 rounded-sm relative flex items-end overflow-hidden">
                            <div
                              className={`w-full rounded-sm transition-all duration-500 ${
                                isNoCutoff ? 'bg-blue-500' : isPassed ? 'bg-emerald-600' : 'bg-rose-500'
                              }`}
                              style={{ height: `${barHeight}%` }}
                            />
                          </div>

                          <span className="text-[11px] font-mono text-slate-500 mt-1">
                            #{attemptNumber}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500">
                <span>Recent Attempts</span>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-xs bg-emerald-600" />
                    <span>Passed</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-xs bg-rose-500" />
                    <span>Needs Work</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-xs bg-blue-500" />
                    <span>Practice (No Cutoff)</span>
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      </MobileCollapsibleSection>

      {/* Subject & Top Subtopic Breakdown (Full-Width 100% Card) */}
      <MobileCollapsibleSection
        title="Subject Breakdown"
        subtitle="Average score by subject & top subtopics"
        badge={`${topicMasteryList.length} ${topicMasteryList.length === 1 ? 'subject' : 'subjects'}`}
        grouped
      >
      <div className="portal-card p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 sm:border-b sm:border-slate-100 sm:pb-3">
            <div className="hidden sm:block">
              <h2 className="text-sm font-bold text-slate-900">Subject Breakdown</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {subjectCardTab === 'subjects' ? 'Average score by subject' : 'Top 6 subtopics by time spent'}
              </p>
            </div>
            {timeAnalytics && timeAnalytics.subtopicTimeStats.length > 0 && (
              <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg border border-slate-200/70 shrink-0">
                <button
                  type="button"
                  onClick={() => setSubjectCardTab('subjects')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                    subjectCardTab === 'subjects' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Subjects
                </button>
                <button
                  type="button"
                  onClick={() => setSubjectCardTab('subtopics')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                    subjectCardTab === 'subtopics' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Subtopics
                </button>
              </div>
            )}
          </div>

          {subjectCardTab === 'subjects' ? (() => {
            const SUBJ_PER_PAGE = 6;
            const totalSubjPages = Math.max(1, Math.ceil(topicMasteryList.length / SUBJ_PER_PAGE));
            const safeSubjPage = Math.min(subjectPage, totalSubjPages);
            const pageSubjects = topicMasteryList.slice((safeSubjPage - 1) * SUBJ_PER_PAGE, safeSubjPage * SUBJ_PER_PAGE);

            return (
              <div className="space-y-3">
                {topicMasteryList.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-6">
                    Complete tests across subjects to view performance.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {pageSubjects.map(item => (
                      <div key={item.topicName} className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/80 space-y-2">
                        <div className="flex items-center justify-between text-xs gap-2">
                          <span className="font-semibold text-slate-900 truncate">{item.topicName}</span>
                          <span className={`font-mono font-semibold text-[11px] shrink-0 ${
                            item.isWeak ? 'text-rose-700' : 'text-emerald-700'
                          }`}>
                            {item.avgPercentage}%
                          </span>
                        </div>

                        <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${
                              item.isWeak ? 'bg-rose-500' : 'bg-emerald-600'
                            }`}
                            style={{ width: `${item.avgPercentage}%` }}
                          />
                        </div>

                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                          <span>{item.attemptCount} {item.attemptCount === 1 ? 'attempt' : 'attempts'}</span>
                          <span>{item.isWeak ? 'Review recommended' : 'On track'}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11.5px]">
                  {totalSubjPages > 1 ? (
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-slate-500">Page {safeSubjPage}/{totalSubjPages}</span>
                      <button
                        type="button"
                        disabled={safeSubjPage === 1}
                        onClick={() => setSubjectPage((p) => Math.max(1, p - 1))}
                        className="px-2 py-0.5 rounded border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 font-semibold text-slate-700 cursor-pointer"
                      >
                        Prev
                      </button>
                      <button
                        type="button"
                        disabled={safeSubjPage === totalSubjPages}
                        onClick={() => setSubjectPage((p) => Math.min(totalSubjPages, p + 1))}
                        className="px-2 py-0.5 rounded border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 font-semibold text-slate-700 cursor-pointer"
                      >
                        Next
                      </button>
                    </div>
                  ) : <span />}

                  {timeAnalytics && timeAnalytics.subtopicTimeStats.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        document.getElementById('time-analytics-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      className="font-semibold text-blue-600 hover:text-blue-800 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>Explore all {timeAnalytics.subtopicTimeStats.length} subtopics</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })() : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {(timeAnalytics?.subtopicTimeStats || []).slice(0, 6).map((st) => (
                  <div key={st.subtopic} className="px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200/80 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-900 truncate">{st.subtopic}</span>
                      <span className={`font-mono font-semibold text-[11px] shrink-0 ${st.accuracyPct < 50 ? 'text-rose-700' : 'text-emerald-700'}`}>
                        {st.accuracyPct}% · {st.avgSeconds}s/Q
                      </span>
                    </div>
                    <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${st.accuracyPct < 50 ? 'bg-rose-500' : 'bg-emerald-600'}`}
                        style={{ width: `${Math.max(6, st.accuracyPct)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
              {timeAnalytics && timeAnalytics.subtopicTimeStats.length > 6 && (
                <div className="flex justify-end pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      document.getElementById('time-analytics-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                    className="text-[11.5px] font-semibold text-blue-600 hover:text-blue-800 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>Explore all {timeAnalytics.subtopicTimeStats.length} subtopics</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}
      </div>
      </MobileCollapsibleSection>
      </div>

      {/* Sleek Horizontal Quick Practice Strip (Balanced Full-Width Row) */}
      {quizzes.length > 0 && (
        <div className="portal-card p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Quick Practice</span>
            <button
              type="button"
              onClick={onNavigateToCatalog}
              className="text-xs font-semibold text-blue-600 hover:text-blue-800 inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Browse All</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {quizzes.slice(0, 3).map(quiz => (
              <button
                key={quiz.id}
                type="button"
                onClick={() => onSelectQuiz(quiz)}
                className="p-3 rounded-lg bg-slate-50 hover:bg-white border border-slate-200 hover:border-slate-300 text-left transition-colors flex items-center justify-between gap-3 cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 truncate">{quiz.title}</p>
                  <p className="text-[11px] text-slate-500 font-mono mt-0.5">
                    {quiz.questionCount ?? quiz.questions.length} Qs · {Number(quiz.timeLimitMinutes) > 0 ? `${quiz.timeLimitMinutes}m` : 'Untimed'}
                  </p>
                </div>
                <Play className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Deep Time, Speed & Question-Level Analytics (100% MySQL, Zero AI Cost) */}
      {timeAnalytics && (timeAnalytics.subtopicTimeStats.length > 0 || timeAnalytics.slowestQuestions.length > 0) && (() => {
        const fmtTime = (secs: number) => {
          const s = Math.max(0, Math.round(secs));
          if (s < 60) return `${s}s`;
          const m = Math.floor(s / 60);
          const rem = s % 60;
          return rem > 0 ? `${m}m ${rem}s` : `${m}m`;
        };
        const TIME_PER_PAGE = 6;
        const tq = timeSubSearch.trim().toLowerCase();
        const filteredTimeSubs = timeAnalytics.subtopicTimeStats.filter((s) => {
          if (timeSpeedFilter !== 'all' && s.speedTag !== timeSpeedFilter) return false;
          if (tq && !s.subtopic.toLowerCase().includes(tq)) return false;
          return true;
        });
        const totalTimePages = Math.max(1, Math.ceil(filteredTimeSubs.length / TIME_PER_PAGE));
        const safeTimePage = Math.min(timeSubPage, totalTimePages);
        const pageTimeSubs = filteredTimeSubs.slice((safeTimePage - 1) * TIME_PER_PAGE, safeTimePage * TIME_PER_PAGE);

        const SLOW_PER_PAGE = 5;
        const totalSlowPages = Math.max(1, Math.ceil(timeAnalytics.slowestQuestions.length / SLOW_PER_PAGE));
        const safeSlowPage = Math.min(slowQPage, totalSlowPages);
        const pageSlowQs = timeAnalytics.slowestQuestions.slice((safeSlowPage - 1) * SLOW_PER_PAGE, safeSlowPage * SLOW_PER_PAGE);

        return (
          <MobileCollapsibleSection
            title="Time & Question Speed Analytics"
            subtitle="Seconds per question & slowest time-trap questions"
            badge="Speed"
          >
          <div id="time-analytics-section" className="portal-card p-5 sm:p-6 space-y-5 scroll-mt-20">
            <div className="flex flex-wrap items-center justify-between gap-2 sm:border-b sm:border-slate-100 sm:pb-3">
              <div className="hidden sm:block">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-blue-600" />
                  <span>Time &amp; Question Speed Analytics</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Exact time spent per LIS subtopic and slowest questions across your recorded exams
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-600">
                <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200">
                  Bookmarks: <strong className="text-slate-900">{timeAnalytics.bookmarkedCount}</strong>
                </span>
                {timeAnalytics.reviewPattern.totalMarkedForReview > 0 && (
                  <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200">
                    Marked for Review: <strong className="text-slate-900">{timeAnalytics.reviewPattern.totalMarkedForReview}</strong> ({timeAnalytics.reviewPattern.markedCorrectCount}C / {timeAnalytics.reviewPattern.markedWrongCount}W)
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Left: Time Spent by LIS Subtopic */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Time Spent by Subtopic ({filteredTimeSubs.length})
                  </h3>
                  <div className="flex items-center gap-1.5">
                    <div className="relative">
                      <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={timeSubSearch}
                        onChange={(e) => setTimeSubSearch(e.target.value)}
                        placeholder="Search..."
                        className="pl-6 pr-2 py-1 rounded-md bg-slate-50 border border-slate-200 text-[11px] text-slate-900 w-28 sm:w-36 focus:outline-none focus:bg-white focus:border-blue-600"
                      />
                    </div>
                    <select
                      value={timeSpeedFilter}
                      onChange={(e) => setTimeSpeedFilter(e.target.value as 'all' | 'Slow' | 'Optimal' | 'Fast')}
                      aria-label="Filter by speed"
                      className="px-2 py-1 rounded-md bg-slate-50 border border-slate-200 text-[11px] font-medium text-slate-700 cursor-pointer"
                    >
                      <option value="all">All Speeds</option>
                      <option value="Slow">Slow (&gt;65s)</option>
                      <option value="Optimal">Optimal</option>
                      <option value="Fast">Fast (&lt;25s)</option>
                    </select>
                  </div>
                </div>
                <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 overflow-hidden">
                  {pageTimeSubs.length === 0 ? (
                    <div className="p-5 text-center text-xs text-slate-500 bg-white">No matching subtopics.</div>
                  ) : pageTimeSubs.map((st) => (
                    <div key={st.subtopic} className="px-3.5 py-2.5 bg-white flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">{st.subtopic}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {st.questionCount} Qs · Total {fmtTime(st.totalSeconds)} · {st.accuracyPct}% acc
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono font-bold text-slate-800">{st.avgSeconds}s/Q</span>
                        <span className={`px-1.5 py-0.5 rounded text-[11px] font-bold uppercase ${
                          st.speedTag === 'Slow'
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : st.speedTag === 'Optimal'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-blue-50 text-blue-700 border border-blue-200'
                        }`}>
                          {st.speedTag}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
                {totalTimePages > 1 && (
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-mono text-slate-500">Page {safeTimePage} / {totalTimePages}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={safeTimePage === 1}
                        onClick={() => setTimeSubPage((p) => Math.max(1, p - 1))}
                        className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 font-semibold text-slate-700 cursor-pointer"
                      >
                        Prev
                      </button>
                      <button
                        type="button"
                        disabled={safeTimePage === totalTimePages}
                        onClick={() => setTimeSubPage((p) => Math.min(totalTimePages, p + 1))}
                        className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 font-semibold text-slate-700 cursor-pointer"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Right: Slowest / Time-Trap Questions */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Slowest Questions ({timeAnalytics.slowestQuestions.length})
                  </h3>
                  <span className="text-[11px] text-slate-400">Longest time spent</span>
                </div>
                {pageSlowQs.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
                    No slow questions (&ge;15s) recorded yet.
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 overflow-hidden">
                    {pageSlowQs.map((sq) => (
                      <div key={sq.questionId} className="px-3.5 py-2.5 bg-white space-y-1 text-xs">
                        <div className="flex items-start justify-between gap-2.5">
                          <p className="font-medium text-slate-800 line-clamp-2 leading-snug">{sq.questionText}</p>
                          <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 font-mono text-[11px] font-bold text-amber-800 shrink-0">
                            {fmtTime(sq.timeSpentSeconds)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-slate-500">
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 font-medium text-slate-700">{sq.subtopic}</span>
                          <span className={`font-semibold ${
                            sq.status === 'correct' ? 'text-emerald-700' : sq.status === 'wrong' ? 'text-rose-700' : 'text-slate-500'
                          }`}>
                            {sq.status === 'correct' ? 'Correct' : sq.status === 'wrong' ? 'Wrong' : 'Skipped'}
                          </span>
                          {sq.markedForReview && <span className="text-blue-700 font-semibold">· Marked</span>}
                          <span className="truncate max-w-[180px]">· {sq.quizTitle}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {totalSlowPages > 1 && (
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-mono text-slate-500">Page {safeSlowPage} / {totalSlowPages}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={safeSlowPage === 1}
                        onClick={() => setSlowQPage((p) => Math.max(1, p - 1))}
                        className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 font-semibold text-slate-700 cursor-pointer"
                      >
                        Prev
                      </button>
                      <button
                        type="button"
                        disabled={safeSlowPage === totalSlowPages}
                        onClick={() => setSlowQPage((p) => Math.min(totalSlowPages, p + 1))}
                        className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 font-semibold text-slate-700 cursor-pointer"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {timeAnalytics.repeatExamStats.length > 0 && (
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Repeat-Exam Progression</h3>
                <div className="flex flex-wrap gap-2">
                  {timeAnalytics.repeatExamStats.slice(0, 6).map((re) => (
                    <div key={re.quizTitle} className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs flex items-center gap-2">
                      <span className="font-semibold text-slate-800 truncate max-w-[200px]">{re.quizTitle}</span>
                      <span className="font-mono text-[11px] text-slate-500">{re.attemptCount}×</span>
                      <span className={`font-mono text-[11px] font-bold ${re.deltaPct >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {re.firstPct}% → {re.latestPct}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          </MobileCollapsibleSection>
        );
      })()}

      {/* Past Attempts Archive */}
      <MobileCollapsibleSection
        title="Attempt History"
        subtitle="All recorded scorecards & detailed review"
        badge={`${totalAttemptsCount} attempts`}
        defaultOpenMobile={true}
      >
      <div className="portal-card p-5 sm:p-6 space-y-4">
        <div className="hidden sm:flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Award className="w-4 h-4 text-blue-600" />
              <span>Attempt History</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">All recorded scorecards for {currentUser?.name} (newest first)</p>
          </div>

          <button
            type="button"
            onClick={onNavigateToCatalog}
            className="text-xs font-semibold text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer"
          >
            <span>All Papers</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {(() => {
          const resolveAttemptTopic = (attempt: QuizAttemptResult) => {
            const matchedQuiz = quizzes.find(q => q.id === attempt.quizId || q.title === attempt.quizTitle);
            return (matchedQuiz?.topic || attempt.topic || 'General').replace(/\s+/g, ' ').trim();
          };
          const attemptTopics = ['All', ...Array.from(new Set(myAttempts.map(resolveAttemptTopic)))];
          const newestFirstAttempts = [...myAttempts]
            .sort((a, b) => new Date(b.attemptedAt).getTime() - new Date(a.attemptedAt).getTime())
            .filter(attempt => {
              const resolvedTopic = resolveAttemptTopic(attempt);
              const matchesTopic = attemptTopicFilter === 'All' || resolvedTopic === attemptTopicFilter;
              const qLower = attemptSearch.trim().toLowerCase();
              const matchesSearch = !qLower || attempt.quizTitle.toLowerCase().includes(qLower) || resolvedTopic.toLowerCase().includes(qLower);
              return matchesTopic && matchesSearch;
            });

          return (
            <>
              {myAttempts.length > 3 && (
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                  <div className="relative flex-1 sm:max-w-xs">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                    <input
                      type="text"
                      value={attemptSearch}
                      onChange={(e) => setAttemptSearch(e.target.value)}
                      placeholder="Filter scorecards by paper..."
                      className="w-full pl-8 pr-8 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-blue-600 focus:bg-white"
                    />
                    {attemptSearch && (
                      <button
                        type="button"
                        onClick={() => setAttemptSearch('')}
                        aria-label="Clear search"
                        className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {attemptTopics.length > 2 && (
                    <select
                      value={attemptTopicFilter}
                      onChange={(e) => setAttemptTopicFilter(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none focus:border-blue-600 cursor-pointer"
                    >
                      {attemptTopics.map(t => (
                        <option key={t} value={t}>{t === 'All' ? 'All Subjects' : t}</option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              {(() => {
                const ATTEMPTS_PER_PAGE = 10;
                const totalAttemptPages = Math.max(1, Math.ceil(newestFirstAttempts.length / ATTEMPTS_PER_PAGE));
                const safeAttemptPage = Math.min(attemptPage, totalAttemptPages);
                const paginatedAttempts = newestFirstAttempts.slice(
                  (safeAttemptPage - 1) * ATTEMPTS_PER_PAGE,
                  safeAttemptPage * ATTEMPTS_PER_PAGE
                );

                return (
                  <>
              <div className="space-y-2">
                {myAttempts.length === 0 ? (
                  <div className="text-center py-8 text-slate-500 text-xs">
                    No attempts logged yet. Start a test from the catalog to see your results here.
                  </div>
                ) : newestFirstAttempts.length === 0 ? (
                  <div className="text-center py-6 text-slate-500 text-xs">
                    No attempts match your filter.
                  </div>
                ) : (
                  paginatedAttempts.map(attempt => {
                    const resolvedTopic = resolveAttemptTopic(attempt);
                    return (
                      <div
                        key={attempt.id}
                        className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/60 hover:bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-slate-200/70 text-slate-700">
                              {resolvedTopic}
                            </span>
                            <h4 className="text-xs sm:text-sm font-bold text-slate-900 truncate">{attempt.quizTitle}</h4>
                          </div>
                          <p className="text-[11px] text-slate-500 font-mono flex items-center gap-1.5">
                            <Clock className="w-3 h-3 text-slate-400" />
                            <span>{new Date(attempt.attemptedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 w-full sm:w-auto">
                          {(() => {
                            const { isNoCutoff, isPassed } = resolveAttemptPassMeta(attempt);
                            return (
                          <div className="sm:text-right">
                            <span
                              className={`px-2 py-0.5 rounded font-mono font-semibold text-[11px] ${
                                isNoCutoff ? 'bg-slate-100 text-slate-700' : isPassed ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {isNoCutoff ? `${attempt.percentage}% (Practice)` : `${attempt.percentage}% (${isPassed ? 'Passed' : 'Below Pass'})`}
                            </span>
                            <p className="text-[11px] font-mono text-slate-500 mt-0.5 tabular-nums">
                              Score: {attempt.score} / {attempt.maxScore}
                            </p>
                          </div>
                            );
                          })()}

                          <div className="flex items-center gap-1.5">
                            {(() => {
                              const certQuiz = quizzes.find(q => q.id === attempt.quizId);
                              return attempt.passed && certQuiz?.enableCertificate !== false && Number(certQuiz?.passingPercentage) > 0;
                            })() && (
                              <button
                                type="button"
                                onClick={() => setSelectedCertAttempt(attempt)}
                                className="px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 font-semibold text-xs flex items-center gap-1 transition-colors cursor-pointer"
                              >
                                <Award className="w-3.5 h-3.5 text-amber-700" />
                                <span>Certificate</span>
                              </button>
                            )}

                            {(() => {
                              const q = quizzes.find(q => q.id === attempt.quizId);
                              const announcementMs = q?.resultAnnouncementDateTime ? parseISTDateMs(q.resultAnnouncementDateTime) : NaN;
                              const announcementDate = !isNaN(announcementMs) ? new Date(announcementMs) : null;
                              const reviewAvailable = !announcementDate || Date.now() >= announcementDate.getTime();
                              if (reviewAvailable) {
                                return (
                                  <button
                                    type="button"
                                    onClick={() => setReviewAttempt(attempt)}
                                    className="px-2.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-semibold text-xs flex items-center gap-1 transition-colors cursor-pointer"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                    <span>Review</span>
                                  </button>
                                );
                              }
                              return (
                                <span className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-500 text-xs font-mono">
                                  Results: {announcementDate!.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                                </span>
                              );
                            })()}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
              {totalAttemptPages > 1 && (
                <div className="flex flex-col sm:flex-row items-center justify-between gap-2 pt-3 border-t border-slate-100 text-xs">
                  <span className="font-mono text-[11px] text-slate-500">
                    Showing {(safeAttemptPage - 1) * ATTEMPTS_PER_PAGE + 1}–{Math.min(safeAttemptPage * ATTEMPTS_PER_PAGE, newestFirstAttempts.length)} of {newestFirstAttempts.length} attempts
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={safeAttemptPage === 1}
                      onClick={() => setAttemptPage((p) => Math.max(1, p - 1))}
                      className="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 font-semibold cursor-pointer"
                    >
                      Prev
                    </button>
                    {Array.from({ length: totalAttemptPages }, (_, i) => i + 1)
                      .filter((p) => p === 1 || p === totalAttemptPages || Math.abs(p - safeAttemptPage) <= 1)
                      .map((p, idx, arr) => (
                        <React.Fragment key={p}>
                          {idx > 0 && arr[idx - 1] !== p - 1 && <span className="text-slate-400 px-0.5">…</span>}
                          <button
                            type="button"
                            onClick={() => setAttemptPage(p)}
                            className={`w-7 h-7 rounded-md font-mono text-xs font-semibold cursor-pointer ${
                              p === safeAttemptPage
                                ? 'bg-blue-700 text-white'
                                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            {p}
                          </button>
                        </React.Fragment>
                      ))}
                    <button
                      type="button"
                      disabled={safeAttemptPage === totalAttemptPages}
                      onClick={() => setAttemptPage((p) => Math.min(totalAttemptPages, p + 1))}
                      className="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 font-semibold cursor-pointer"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
                  </>
                );
              })()}
            </>
          );
        })()}
      </div>
      </MobileCollapsibleSection>

      {/* PDF Certificate Download Modal */}
      </div>

      {/* Official PDF Certificate Modal */}
      {selectedCertAttempt && (
        <Suspense fallback={null}>
          <PDFCertificateModal
            isOpen={Boolean(selectedCertAttempt)}
            onClose={() => setSelectedCertAttempt(null)}
            candidateName={selectedCertAttempt.candidateName}
            quizTitle={selectedCertAttempt.quizTitle}
            topic={selectedCertAttempt.topic || 'Assessment'}
            score={selectedCertAttempt.score}
            maxScore={selectedCertAttempt.maxScore}
            percentage={selectedCertAttempt.percentage}
            date={selectedCertAttempt.attemptedAt}
            attemptId={selectedCertAttempt.id}
          />
        </Suspense>
      )}

      <EditProfileModal
        isOpen={showEditProfileModal}
        onClose={() => setShowEditProfileModal(false)}
      />
    </div>
  );
};
