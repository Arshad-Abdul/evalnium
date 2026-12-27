import React, { useState, useEffect, useCallback } from 'react';
import type { Quiz, UserAnswer, QuizAttemptResult } from '../../types/quiz';
import { ChevronLeft, ChevronRight, AlertTriangle, Send, Clock, X, ShieldAlert, Loader2 } from 'lucide-react';
import { ExamHeader } from '../exam/ExamHeader';
import { QuestionPalette } from '../exam/QuestionPalette';
import { QuestionCard } from '../exam/QuestionCard';
import { ProctoringMonitor } from '../exam/ProctoringMonitor';
import { useAuth } from '../../context/AuthContext';
import { ForensicWatermark } from '../common/AntiPiracyGuard';
import { parseISTDateMs } from '../../utils/countdown';
import { toast } from '../../utils/feedback';
import { ReportQuestionModal, type ReportQuestionTarget } from '../exam/ReportQuestionModal';

interface ExamRunnerProps {
  quiz: Quiz;
  candidateName: string;
  onFinishExam: (result: QuizAttemptResult) => void | boolean | Promise<boolean | void>;
  onExitExam?: () => void;
  isPreview?: boolean;
}

export const ExamRunner: React.FC<ExamRunnerProps> = ({
  quiz,
  candidateName,
  onFinishExam,
  onExitExam,
  isPreview = false,
}) => {
  const { currentUser } = useAuth();
  const sessionKey = `evalnium_live_exam_${currentUser?.email || candidateName || 'guest'}_${quiz.id}`;
  const isSubmittingRef = React.useRef(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [examStartTime] = useState<number>(() => {
    if (!isPreview) {
      try {
        const saved = localStorage.getItem(sessionKey);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed.startTime) return parsed.startTime;
        }
      } catch { }
    }
    const now = Date.now();
    if (!isPreview) {
      try {
        localStorage.setItem(sessionKey, JSON.stringify({ startTime: now, userAnswers: {} }));
      } catch { }
    }
    return now;
  });

  const isUntimed = !quiz.timeLimitMinutes || quiz.timeLimitMinutes <= 0;
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [timeRemainingSeconds, setTimeRemainingSeconds] = useState<number>(() => {
    if (isUntimed) return 0;
    const totalSeconds = quiz.timeLimitMinutes * 60;
    if (!isPreview) {
      try {
        const saved = localStorage.getItem(sessionKey);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed.startTime) {
            const elapsed = Math.floor((Date.now() - parsed.startTime) / 1000);
            return Math.max(0, totalSeconds - elapsed);
          }
        }
      } catch { }
    }
    return totalSeconds;
  });
  const [questionTimeRemainingSeconds, setQuestionTimeRemainingSeconds] = useState(
    quiz.timingMode === 'question' ? (quiz.questionTimeLimitSeconds || 60) : 0
  );
  const [userAnswers, setUserAnswers] = useState<Record<string, UserAnswer>>(() => {
    if (!isPreview) {
      try {
        const saved = localStorage.getItem(sessionKey);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed.userAnswers) return parsed.userAnswers;
        }
      } catch { }
    }
    return {};
  });
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [showExitPromptModal, setShowExitPromptModal] = useState(false);
  const [showMobilePalette, setShowMobilePalette] = useState(false);
  const [reportTarget, setReportTarget] = useState<ReportQuestionTarget | null>(null);
  const [reportedQIds, setReportedQIds] = useState<Set<string>>(() => new Set());
  const touchStartRef = React.useRef<{ x: number; y: number; time: number } | null>(null);
  const [languageMode, setLanguageMode] = useState<'dual' | 'en' | 'hi'>(quiz.defaultLanguageMode || 'en');
  const [examViewMode, setExamViewMode] = useState<'single' | 'all'>(quiz.questionViewMode === 'all_only' ? 'all' : 'single');
  const [sectionTimeRemainingSeconds, setSectionTimeRemainingSeconds] = useState<number>(0);
  const [sectionTransitionMsg, setSectionTransitionMsg] = useState<string | null>(null);

  const activeQuestions = React.useMemo(() => {
    let prepared = quiz.questions.map(q => {
      let orderedOpts = [...(q.options || [])];
      // When shuffleOptions is explicitly enabled on this exam, randomize option choices
      if (quiz.shuffleOptions && orderedOpts.length > 1) {
        // Options that must remain at the bottom (e.g. "All of the above", "None of the above", "Both A and B")
        const isBottomAnchor = (text: string) => {
          const t = (text || '').trim().toLowerCase();
          return /^(all\s+(of\s+)?the\s+above|none\s+(of\s+)?(the\s+above|these)|both\s+(\(?[a-d]\)?|[a-d])\s+and\s+(\(?[a-d]\)?|[a-d]))/i.test(t);
        };

        const normalOpts = orderedOpts.filter(o => !isBottomAnchor(o.text));
        const bottomOpts = orderedOpts.filter(o => isBottomAnchor(o.text));

        // Randomize normal options safely
        for (let i = normalOpts.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [normalOpts[i], normalOpts[j]] = [normalOpts[j], normalOpts[i]];
        }
        orderedOpts = [...normalOpts, ...bottomOpts];
      } else {
        orderedOpts.sort((a, b) => String(a.id).localeCompare(String(b.id)));
      }
      return { ...q, options: orderedOpts };
    });

    if (quiz.shuffleQuestions && prepared.length > 0) {
      const shuffledQs = [...prepared];
      for (let i = shuffledQs.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffledQs[i], shuffledQs[j]] = [shuffledQs[j], shuffledQs[i]];
      }
      prepared = shuffledQs;
    }

    return prepared;
  }, [quiz.id, quiz.questions, quiz.shuffleQuestions, quiz.shuffleOptions]);

  // Section boundary computation — drives per-section timer and navigation locking
  const sectionBoundaries = React.useMemo(() => {
    if (!quiz.sectionalConfig?.length || quiz.timingMode !== 'sectional') return [];
    let cursor = 0;
    const equalSize = Math.max(1, Math.floor(activeQuestions.length / quiz.sectionalConfig.length));
    return quiz.sectionalConfig.map((sec) => {
      const start = cursor;
      const count = (sec.questionIds && sec.questionIds.length > 0 ? sec.questionIds.length : sec.questionCount) || equalSize;
      cursor += count;
      return { start, end: Math.min(cursor, activeQuestions.length), section: sec };
    });
  }, [quiz.sectionalConfig, quiz.timingMode, activeQuestions.length]);

  const currentSectionIdx = React.useMemo(() =>
    !sectionBoundaries.length ? 0
      : sectionBoundaries.reduce((best, { start }, i) => currentQuestionIndex >= start ? i : best, 0)
    , [sectionBoundaries, currentQuestionIndex]);

  const currentSectionBoundary = sectionBoundaries[currentSectionIdx] ?? null;
  const isLastQuestionOfSection = !!currentSectionBoundary && currentQuestionIndex >= currentSectionBoundary.end - 1;
  const isLastSection = currentSectionIdx >= sectionBoundaries.length - 1;
  // Blocked if: sectional mode + prevent early next + no manual early move + on last Q of section + not last section + timer > 0
  const isBlockedBySectionLock =
    quiz.timingMode === 'sectional' &&
    quiz.preventEarlyNextSection === true &&
    !quiz.allowManualEarlyMove &&
    isLastQuestionOfSection &&
    !isLastSection &&
    sectionTimeRemainingSeconds > 0;

  const [tabSwitchCount, setTabSwitchCount] = useState<number>(() => {
    if (!isPreview) {
      try {
        const saved = localStorage.getItem(sessionKey);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (typeof parsed.tabSwitchCount === 'number') return parsed.tabSwitchCount;
        }
      } catch { }
    }
    return 0;
  });
  const [lastViolationEvent, setLastViolationEvent] = useState<{ id: number; type: string; details: string } | null>(null);
  const [showAntiCheatWarning, setShowAntiCheatWarning] = useState(false);
  const [isWindowBlurred, setIsWindowBlurred] = useState(false);
  const graceUntilRef = React.useRef<number>(Date.now() + 8000);
  const isCameraPromptPendingRef = React.useRef<boolean>(false);
  // Persistent violation counter: survives anti-cheat effect re-runs and is seeded from the
  // restored tabSwitchCount (localStorage / server) so increments continue from that value.
  const violationCountRef = React.useRef<number>(tabSwitchCount);
  useEffect(() => {
    violationCountRef.current = Math.max(violationCountRef.current, tabSwitchCount);
  }, [tabSwitchCount]);
  // Latest answers for keyboard handler (avoids stale closure without rebinding every second)
  const userAnswersRef = React.useRef(userAnswers);
  userAnswersRef.current = userAnswers;

  const currentQuestion = activeQuestions[currentQuestionIndex] || activeQuestions[0];
  const currentAnswer = userAnswers[currentQuestion?.id] || {
    questionId: currentQuestion?.id,
    selectedOptionId: null,
    isMarkedForReview: false,
    timeSpentSeconds: 0,
  };

  const clearSession = useCallback(() => {
    if (isPreview) return;
    try {
      localStorage.removeItem(sessionKey);
    } catch { }
  }, [sessionKey, isPreview]);

  // Stable ref so force-submit always calls the latest calculateResults
  const calculateResultsRef = React.useRef<(() => QuizAttemptResult) | null>(null);

  // Stable ref so question-timer effect can call latest handleForceSubmit without adding it to deps
  const handleForceSubmitRef = React.useRef<(() => void) | null>(null);
  // Stable ref for activeQuestions.length so question-timer doesn't restart on quiz data changes
  const activeQuestionsCountRef = React.useRef(activeQuestions.length);
  activeQuestionsCountRef.current = activeQuestions.length;

  const endServerSession = useCallback(() => {
    if (isPreview) return;
    fetch('/api/sessions/end', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      keepalive: true,
      body: JSON.stringify({
        quizId: quiz.id,
        candidateName: candidateName || currentUser?.name || 'Candidate',
        candidateEmail: currentUser?.email || null,
      }),
    }).catch(() => {});
  }, [isPreview, quiz.id, candidateName, currentUser?.name, currentUser?.email]);

  const handleForceSubmit = useCallback(() => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setSubmitError(null);
    const result = calculateResultsRef.current?.();
    if (result) {
      Promise.resolve(onFinishExam(result))
        .then((ok) => {
          if (ok !== false) {
            endServerSession();
            clearSession();
          } else {
            isSubmittingRef.current = false;
            setIsSubmitting(false);
            setSubmitError('Unable to submit your exam to the server. Your answers are safely saved — please click Retry Submit.');
          }
        })
        .catch(() => {
          isSubmittingRef.current = false;
          setIsSubmitting(false);
          setSubmitError('Network error while submitting your exam. Your answers are safely saved — please click Retry Submit.');
        });
    } else {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  }, [clearSession, endServerSession, onFinishExam]);

  // Keep handleForceSubmitRef in sync after it's defined
  handleForceSubmitRef.current = handleForceSubmit;

  // Section advance refs — must be after sectionBoundaries memo so they capture current values
  const handleSectionAdvanceRef = React.useRef<(() => void) | null>(null);
  const sectionBoundariesRef = React.useRef(sectionBoundaries);
  sectionBoundariesRef.current = sectionBoundaries;
  const currentSectionIdxRef = React.useRef(currentSectionIdx);
  currentSectionIdxRef.current = currentSectionIdx;

  const handleSectionAdvance = useCallback(() => {
    const boundaries = sectionBoundariesRef.current;
    const curIdx = currentSectionIdxRef.current;
    if (curIdx < boundaries.length - 1) {
      const next = boundaries[curIdx + 1];
      setSectionTransitionMsg(`⏰ Section ${curIdx + 1} time over! Auto-moving to "${next.section.sectionName}"...`);
      setTimeout(() => setSectionTransitionMsg(null), 4000);
      setCurrentQuestionIndex(next.start);
    } else {
      setSectionTransitionMsg('⏰ All sections completed. Auto-submitting your exam...');
      setTimeout(() => handleForceSubmitRef.current?.(), 2000);
    }
  }, []);
  handleSectionAdvanceRef.current = handleSectionAdvance;

  useEffect(() => {
    if (!quiz.enableAntiCheating || isPreview) return;
    const maxViolations = quiz.maxTabSwitches || 3;
    const originalWidth = window.innerWidth;
    const originalHeight = window.innerHeight;

    const triggerViolation = (type: string, details: string) => {
      if (type === 'WINDOW_BLUR' && (Date.now() < graceUntilRef.current || isCameraPromptPendingRef.current)) {
        return;
      }
      violationCountRef.current += 1;
      const violationCount = violationCountRef.current;
      setTabSwitchCount((prev) => Math.max(prev, violationCount));
      setShowAntiCheatWarning(true);
      setLastViolationEvent({ id: Date.now() + Math.random(), type, details });
      if (violationCount >= maxViolations) {
        toast.error(`Anti-cheating limit reached (${maxViolations} violation${maxViolations > 1 ? 's' : ''}). Submitting exam automatically.`);
        handleForceSubmit();
      }
    };

    // Tab switch / window minimize
    const handleVisibilityChange = () => {
      if (document.hidden) {
        triggerViolation('TAB_SWITCH', 'Candidate switched away from the active examination browser tab.');
      }
    };
    // Alt+Tab / clicking another app — only count if tab is still visible to avoid double-counting
    const handleWindowBlur = () => {
      if (!document.hidden) {
        triggerViolation('WINDOW_BLUR', 'Candidate navigated outside the examination window.');
      }
    };
    // Significant resize = probable split-screen on desktop; ignore mobile/tablet orientation flips
    let resizeFired = false;
    const handleWindowResize = () => {
      const isOrientationSwap = Math.abs(window.innerWidth - originalHeight) < 80 && Math.abs(window.innerHeight - originalWidth) < 80;
      if (originalWidth >= 900 && !isOrientationSwap && !resizeFired && window.innerWidth < originalWidth * 0.70) {
        resizeFired = true;
        triggerViolation('WINDOW_RESIZE', 'Significant window resize / split-screen detected during examination.');
        setTimeout(() => { resizeFired = false; }, 10000);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('resize', handleWindowResize);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('resize', handleWindowResize);
    };
  }, [quiz.enableAntiCheating, quiz.maxTabSwitches, handleForceSubmit, isPreview]);

  // Anti-Piracy Content Protection Guard: block text copying, right-click, cut, PrintScreen, and screen snip
  useEffect(() => {
    const isCopyGuardEnabled = quiz.preventQuestionCopy !== false;
    const isScreenshotGuardEnabled = quiz.preventScreenshot !== false;

    if (isPreview || (!isCopyGuardEnabled && !isScreenshotGuardEnabled)) return;

    const handleContextMenu = (e: MouseEvent) => {
      if (isCopyGuardEnabled) {
        e.preventDefault();
        return false;
      }
    };

    const handleCopyCut = (e: ClipboardEvent) => {
      if (isCopyGuardEnabled) {
        e.preventDefault();
        return false;
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      // 1. Intercept PrintScreen key and wipe clipboard if screenshot guard is active
      if (isScreenshotGuardEnabled && e.key === 'PrintScreen') {
        e.preventDefault();
        try {
          navigator.clipboard.writeText('⚠️ Screen capture and question copying are strictly prohibited on Evalnium CBT.');
        } catch { }
        setShowAntiCheatWarning(true);
        return false;
      }

      // 2. Block DevTools (F12), Print, View Source, Select All, Copy, Cut if copy guard is active
      if (isCopyGuardEnabled) {
        const isModifier = e.ctrlKey || e.metaKey;
        if (
          (isModifier && ['c', 'x', 'u', 's', 'p', 'a'].includes(e.key.toLowerCase())) ||
          e.key === 'F12'
        ) {
          const target = e.target as HTMLElement;
          const isInputField = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');
          if (!isInputField || ['u', 's', 'p'].includes(e.key.toLowerCase()) || e.key === 'F12') {
            e.preventDefault();
            return false;
          }
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (isScreenshotGuardEnabled && e.key === 'PrintScreen') {
        try {
          navigator.clipboard.writeText('⚠️ Screen capture and question copying are strictly prohibited on Evalnium CBT.');
        } catch { }
      }
    };

    const handleWindowBlur = () => {
      if (isScreenshotGuardEnabled) {
        setIsWindowBlurred(true);
      }
    };

    const handleWindowFocus = () => {
      setIsWindowBlurred(false);
    };

    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('copy', handleCopyCut);
    document.addEventListener('cut', handleCopyCut);
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);

    return () => {
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('copy', handleCopyCut);
      document.removeEventListener('cut', handleCopyCut);
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('focus', handleWindowFocus);
    };
  }, [quiz.preventQuestionCopy, quiz.preventScreenshot, isPreview]);

  // Save progress, userAnswers & tabSwitchCount to LocalStorage.
  // Material changes (answers, marks, violations, navigation) persist immediately; time-only
  // ticks from the per-question timer persist at most every PERSIST_TIME_ONLY_INTERVAL_MS.
  // Always flushed on beforeunload / pagehide / visibility hidden / unmount.
  const persistSnapshotRef = React.useRef({ startTime: examStartTime, userAnswers, tabSwitchCount });
  persistSnapshotRef.current = { startTime: examStartTime, userAnswers, tabSwitchCount };
  const lastPersistRef = React.useRef<{ at: number; sig: string }>({ at: 0, sig: '' });

  const persistSession = useCallback(() => {
    // Skip while submitting / after submit so a flush never resurrects a cleared session
    if (isPreview || isSubmittingRef.current) return;
    try {
      localStorage.setItem(sessionKey, JSON.stringify(persistSnapshotRef.current));
      lastPersistRef.current.at = Date.now();
    } catch { }
  }, [sessionKey, isPreview]);

  useEffect(() => {
    if (isPreview) return;
    const PERSIST_TIME_ONLY_INTERVAL_MS = 10000;
    const answersSig = JSON.stringify(userAnswers, (k, v) => (k === 'timeSpentSeconds' ? undefined : v));
    const sig = `${examStartTime}|${tabSwitchCount}|${currentQuestionIndex}|${answersSig}`;
    const last = lastPersistRef.current;
    if (sig !== last.sig || Date.now() - last.at >= PERSIST_TIME_ONLY_INTERVAL_MS) {
      last.sig = sig;
      persistSession();
    }
  }, [userAnswers, tabSwitchCount, examStartTime, currentQuestionIndex, isPreview, persistSession]);

  useEffect(() => {
    if (isPreview) return;
    const flush = () => persistSession();
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('beforeunload', flush);
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('beforeunload', flush);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', handleVisibility);
      flush();
    };
  }, [isPreview, persistSession]);

  // 1. Prevent accidental window / tab close or refresh
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isPreview || isSubmittingRef.current) return;
      e.preventDefault();
      e.returnValue = '';
      return '';
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isPreview]);

  // 2. Intercept browser and mobile device Back button (popstate)
  useEffect(() => {
    window.history.pushState({ inExam: true }, '', window.location.href);

    const handlePopState = () => {
      if (isSubmittingRef.current) return;
      window.history.pushState({ inExam: true }, '', window.location.href);
      setShowExitPromptModal(true);
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  // 3. Real-world timer (supports countdown and untimed practice mode)
  useEffect(() => {
    if (isUntimed) {
      const updateElapsed = () => {
        const elapsedSeconds = Math.floor((Date.now() - examStartTime) / 1000);
        setTimeRemainingSeconds(elapsedSeconds);
      };
      updateElapsed();
      const timer = setInterval(updateElapsed, 1000);
      return () => clearInterval(timer);
    }

    let timer: ReturnType<typeof setInterval> | null = null;
    const contestCutoffMs =
      quiz.quizType === 'live_contest' &&
      quiz.contestEndBehavior === 'strict_cutoff' &&
      quiz.scheduledEndDateTime
        ? parseISTDateMs(quiz.scheduledEndDateTime)
        : 0;

    const updateTimer = () => {
      const nowMs = Date.now();
      const totalLimitMs = quiz.timeLimitMinutes * 60 * 1000;
      const personalDeadlineMs = examStartTime + totalLimitMs;
      const effectiveDeadlineMs =
        contestCutoffMs > 0 && !isNaN(contestCutoffMs)
          ? Math.min(personalDeadlineMs, contestCutoffMs)
          : personalDeadlineMs;
      const remaining = Math.max(0, Math.ceil((effectiveDeadlineMs - nowMs) / 1000));
      setTimeRemainingSeconds(remaining);

      if (remaining <= 0) {
        if (timer) {
          clearInterval(timer);
          timer = null;
        }
        handleForceSubmit();
      }
    };

    updateTimer();
    timer = setInterval(updateTimer, 1000);

    return () => {
      if (timer) clearInterval(timer);
    };
  }, [examStartTime, quiz.timeLimitMinutes, quiz.quizType, quiz.contestEndBehavior, quiz.scheduledEndDateTime, isUntimed, handleForceSubmit]);

  // Keep latest live exam state in a ref so the 10s heartbeat interval is never torn down on 1s ticks
  const heartbeatStateRef = React.useRef({ timeRemainingSeconds, userAnswers, tabSwitchCount });
  heartbeatStateRef.current = { timeRemainingSeconds, userAnswers, tabSwitchCount };

  // 4. Live session heartbeat & live answer sync to server (every 10s for both timed and untimed)
  useEffect(() => {
    if (isPreview) return;
    const getApiBaseUrl = () => {
      if (typeof window !== 'undefined') {
        return '/api';
      }
      return 'http://localhost:5050/api';
    };

    const pingHeartbeat = () => {
      if (isSubmittingRef.current) return;
      const latest = heartbeatStateRef.current;
      fetch(`${getApiBaseUrl()}/sessions/heartbeat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          quizId: quiz.id,
          quizTitle: quiz.title,
          candidateName,
          candidateEmail: currentUser?.email,
          timeRemaining: latest.timeRemainingSeconds,
          timeLimitMinutes: quiz.timeLimitMinutes || 0,
          isUntimed,
          topic: quiz.topic,
          percentageComplete: Math.round((Object.keys(latest.userAnswers).length / Math.max(1, activeQuestions.length)) * 100),
          userAnswers: latest.userAnswers,
          questionsCount: activeQuestions.length,
          tabSwitchCount: latest.tabSwitchCount
        })
      }).catch(() => { });
    };

    pingHeartbeat();
    const heartbeatInterval = setInterval(pingHeartbeat, 10000); // every 10s

    return () => {
      clearInterval(heartbeatInterval);
    };
  }, [isPreview, quiz.id, quiz.title, quiz.topic, quiz.timeLimitMinutes, isUntimed, candidateName, currentUser?.email, activeQuestions.length]);

  // Restore server-side tabSwitchCount on refresh so violations cannot be cleared by reloading
  useEffect(() => {
    if (isPreview || !quiz.enableAntiCheating) return;
    fetch(`/api/sessions/active-exam/${encodeURIComponent(quiz.id)}`, { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.active && typeof data.tabSwitchCount === 'number' && data.tabSwitchCount > 0) {
          setTabSwitchCount((prev) => Math.max(prev, data.tabSwitchCount));
        }
      })
      .catch(() => { });
  }, [quiz.id, quiz.enableAntiCheating, isPreview]);

  // Per-question timer
  useEffect(() => {
    const qId = currentQuestion?.id;
    if (!qId) return;
    const qTimer = setInterval(() => {
      setUserAnswers((prev) => {
        const existing = prev[qId] || {
          questionId: qId,
          selectedOptionId: null,
          isMarkedForReview: false,
          timeSpentSeconds: 0,
        };
        return {
          ...prev,
          [qId]: {
            ...existing,
            timeSpentSeconds: existing.timeSpentSeconds + 1,
          },
        };
      });
    }, 1000);

    return () => clearInterval(qTimer);
  }, [currentQuestion?.id]);

  // Per-question countdown: only re-runs when the question index or timing settings change
  useEffect(() => {
    if (quiz.timingMode !== 'question') return;
    const limit = quiz.questionTimeLimitSeconds || 60;
    setQuestionTimeRemainingSeconds(limit);
    let timeLeft = limit;
    const interval = setInterval(() => {
      timeLeft -= 1;
      setQuestionTimeRemainingSeconds(timeLeft);
      if (timeLeft <= 0) {
        clearInterval(interval);
        // Use refs so this callback is never stale even if parent re-renders
        if (currentQuestionIndex < activeQuestionsCountRef.current - 1) {
          setCurrentQuestionIndex(currentQuestionIndex + 1);
        } else {
          handleForceSubmitRef.current?.();
        }
      }
    }, 1000);
    return () => clearInterval(interval);
    // handleForceSubmit and activeQuestions.length are intentionally accessed via refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentQuestionIndex, quiz.timingMode, quiz.questionTimeLimitSeconds]);

  // Per-section countdown (sectional timing mode only) — resets automatically when section changes
  useEffect(() => {
    if (quiz.timingMode !== 'sectional') return;
    const secConfig = quiz.sectionalConfig?.[currentSectionIdx];
    if (!secConfig?.timeLimitMinutes) return;

    const limit = secConfig.timeLimitMinutes * 60;
    setSectionTimeRemainingSeconds(limit);
    let timeLeft = limit;

    const interval = setInterval(() => {
      timeLeft -= 1;
      setSectionTimeRemainingSeconds(timeLeft);
      if (timeLeft <= 0) {
        clearInterval(interval);
        handleSectionAdvanceRef.current?.();
      }
    }, 1000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSectionIdx, quiz.timingMode]);

  const handleSelectOption = useCallback((optionId: string) => {
    const qId = currentQuestion.id;
    const isMSQ = currentQuestion.questionType === 'multiple_select';

    setUserAnswers((prev) => {
      const existing = prev[qId] || {
        questionId: qId,
        selectedOptionId: null,
        selectedOptionIds: [],
        isMarkedForReview: false,
        timeSpentSeconds: 0,
      };
      if (isMSQ) {
        const current = existing.selectedOptionIds || [];
        const next = current.includes(optionId)
          ? current.filter(id => id !== optionId)
          : [...current, optionId].sort();
        return { ...prev, [qId]: { ...existing, selectedOptionId: null, selectedOptionIds: next } };
      }
      return { ...prev, [qId]: { ...existing, selectedOptionId: optionId, selectedOptionIds: [] } };
    });
  }, [currentQuestion?.id, currentQuestion?.questionType]);

  const handleClearChoice = useCallback((qId: string) => {
    setUserAnswers((prev) => {
      const existing = prev[qId];
      if (!existing) return prev;
      return { ...prev, [qId]: { ...existing, selectedOptionId: null, selectedOptionIds: [] } };
    });
  }, []);

  const handleToggleMarkForReview = useCallback((qId: string) => {
    setUserAnswers((prev) => {
      const existing = prev[qId] || {
        questionId: qId,
        selectedOptionId: null,
        isMarkedForReview: false,
        timeSpentSeconds: 0,
      };
      // Keep "Mark for Review" strictly scoped to the live exam session
      // (prevents mid-exam answer leaks in Revision Bank and avoids saving shuffled options).
      return { ...prev, [qId]: { ...existing, isMarkedForReview: !existing.isMarkedForReview } };
    });
  }, []);

  const isAtLockedSectionStart =
    quiz.timingMode === 'sectional' &&
    quiz.preventPreviousSectionReturn === true &&
    currentSectionIdx > 0 &&
    currentQuestionIndex === sectionBoundaries[currentSectionIdx]?.start;

  const canGoPrev =
    currentQuestionIndex > 0 &&
    quiz.preventPreviousQuestionReturn !== true &&
    !isAtLockedSectionStart;

  const handlePrevQuestion = useCallback(() => {
    if (!canGoPrev) return;
    setCurrentQuestionIndex((prev) => Math.max(0, prev - 1));
  }, [canGoPrev]);

  const canGoNext = !(
    (quiz.timingMode === 'question' && quiz.preventEarlyNextQuestion === true && questionTimeRemainingSeconds > 0) ||
    isBlockedBySectionLock
  );

  const handleNextQuestion = useCallback(() => {
    if (!canGoNext) return;
    if (currentQuestionIndex < activeQuestions.length - 1) {
      if (isLastQuestionOfSection && !isLastSection && quiz.timingMode === 'sectional') {
        const nextBoundary = sectionBoundaries[currentSectionIdx + 1];
        if (nextBoundary) setCurrentQuestionIndex(nextBoundary.start);
      } else {
        setCurrentQuestionIndex((prev) => Math.min(activeQuestions.length - 1, prev + 1));
      }
    }
  }, [canGoNext, currentQuestionIndex, activeQuestions.length, isLastQuestionOfSection, isLastSection, quiz.timingMode, sectionBoundaries, currentSectionIdx]);

  // Global CBT Examination Keyboard Navigation Listener
  useEffect(() => {
    const handleExamKeyDown = (e: KeyboardEvent) => {
      // 1. Never intercept when typing inside text inputs, textareas, or contentEditable elements
      const target = e.target as HTMLElement;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }

      // 2. If a modal is open, let Escape close it and ignore question shortcuts
      if (showSubmitModal || showMobilePalette) {
        if (e.key === 'Escape') {
          setShowSubmitModal(false);
          setShowMobilePalette(false);
        }
        return;
      }

      // 3. Ignore if system modifier keys are held (Ctrl, Alt, Meta)
      if (e.ctrlKey || e.altKey || e.metaKey) return;

      const key = e.key;

      // 4. Navigation: Next (ArrowRight)
      if (key === 'ArrowRight') {
        e.preventDefault();
        handleNextQuestion();
        return;
      }

      // 5. Navigation: Previous (ArrowLeft)
      if (key === 'ArrowLeft') {
        e.preventDefault();
        handlePrevQuestion();
        return;
      }

      // 6. Review Toggle: 'M' or 'm'
      if (key === 'm' || key === 'M') {
        e.preventDefault();
        if (currentQuestion?.id) {
          handleToggleMarkForReview(currentQuestion.id);
        }
        return;
      }

      // 7. Clear Response: 'Backspace' or 'Delete'
      const latestAnswers = userAnswersRef.current;
      const isCurrentOptionLocked = Boolean(
        quiz.lockOptionOnSelect &&
        currentQuestion?.id &&
        (
          latestAnswers[currentQuestion.id]?.selectedOptionId ||
          (latestAnswers[currentQuestion.id]?.selectedOptionIds && latestAnswers[currentQuestion.id].selectedOptionIds!.length > 0)
        )
      );

      if (key === 'Backspace' || key === 'Delete') {
        e.preventDefault();
        if (currentQuestion?.id && !isCurrentOptionLocked) {
          handleClearChoice(currentQuestion.id);
        }
        return;
      }

      // 8. Option Choices: [1-5] or [A-E / a-e]
      // Works for Single Choice (select) AND Multiple Select (MSQ toggle on/off)
      let optIdx = -1;
      if (['1', '2', '3', '4', '5'].includes(key)) {
        optIdx = parseInt(key, 10) - 1;
      } else {
        const lower = key.toLowerCase();
        if (['a', 'b', 'c', 'd', 'e'].includes(lower)) {
          optIdx = lower.charCodeAt(0) - 97; // 'a' -> 0, 'b' -> 1, 'c' -> 2...
        }
      }

      if (optIdx >= 0 && !isCurrentOptionLocked && currentQuestion?.options && optIdx < currentQuestion.options.length) {
        e.preventDefault();
        const selectedOpt = currentQuestion.options[optIdx];
        if (selectedOpt && selectedOpt.id) {
          handleSelectOption(selectedOpt.id);
        }
      }
    };

    window.addEventListener('keydown', handleExamKeyDown);
    return () => window.removeEventListener('keydown', handleExamKeyDown);
  }, [
    showSubmitModal,
    showMobilePalette,
    handleNextQuestion,
    handlePrevQuestion,
    handleToggleMarkForReview,
    handleClearChoice,
    handleSelectOption,
    currentQuestion,
    quiz.lockOptionOnSelect
  ]);

  const calculateResults = useCallback((): QuizAttemptResult => {
    let score = 0;
    let correctAnswers = 0;
    let wrongAnswers = 0;
    let skippedQuestions = 0;

    activeQuestions.forEach((q) => {
      const uAns = userAnswers[q.id];
      const isMSQ = q.questionType === 'multiple_select';

      let isCorrect = false;
      let isSkipped = false;

      if (isMSQ) {
        const selected = uAns?.selectedOptionIds || [];
        const correct = q.correctOptionIds || [q.correctOptionId];
        isSkipped = selected.length === 0;

        // Exact match of arrays
        if (!isSkipped) {
          isCorrect = selected.length === correct.length && selected.every(val => correct.includes(val!));
        }
      } else {
        const selected = uAns?.selectedOptionId || null;
        isSkipped = selected === null;
        if (!isSkipped) {
          isCorrect = selected === q.correctOptionId;
        }
      }

      if (isSkipped) {
        skippedQuestions++;
      } else if (isCorrect) {
        score += q.marks || 1;
        correctAnswers++;
      } else {
        wrongAnswers++;
        if (quiz.negativeMarks) {
          score -= quiz.negativeMarks;
        }
      }
    });

    const finalScore = Math.max(0, Math.round(score * 100) / 100);
    const maxScore = activeQuestions.reduce((acc, q) => acc + (q.marks || 1), 0);
    const percentage = Math.round((finalScore / maxScore) * 100);
    const hasPassingCutoff = Boolean(quiz.passingPercentage && quiz.passingPercentage > 0);
    const passed = hasPassingCutoff ? percentage >= quiz.passingPercentage : true;
    const timeSpentSeconds = isUntimed
      ? Math.floor((Date.now() - examStartTime) / 1000)
      : Math.max(0, quiz.timeLimitMinutes * 60 - timeRemainingSeconds);

    // Server strips the answer key during non-practice exams, so the browser cannot grade them.
    const clientScoreUnavailable = activeQuestions.length > 0 && activeQuestions.every((q) =>
      !q.correctOptionId && !(Array.isArray(q.correctOptionIds) && q.correctOptionIds.length > 0)
    );

    return {
      id: `res_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      clientScoreUnavailable,
      quizId: quiz.id,
      quizTitle: quiz.title,
      candidateName: candidateName || currentUser?.name || 'Candidate',
      candidateEmail: currentUser?.email,
      topic: quiz.topic,
      score: finalScore,
      maxScore,
      percentage,
      passed,
      timeSpentSeconds,
      attemptedAt: new Date().toISOString(),
      userAnswers,
      correctAnswers,
      wrongAnswers,
      skippedQuestions,
      totalQuestions: activeQuestions.length,
      attemptedQuestions: correctAnswers + wrongAnswers,
    };
  }, [activeQuestions, candidateName, currentUser?.name, currentUser?.email, isUntimed, examStartTime, quiz.negativeMarks, quiz.passingPercentage, quiz.timeLimitMinutes, quiz.title, quiz.topic, quiz.id, timeRemainingSeconds, userAnswers]);

  // Keep ref in sync so handleForceSubmit always uses the latest calculateResults
  calculateResultsRef.current = calculateResults;

  const handleConfirmSubmit = useCallback(() => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setSubmitError(null);
    setShowSubmitModal(false);
    setShowExitPromptModal(false);
    const result = calculateResults();
    Promise.resolve(onFinishExam(result))
      .then((ok) => {
        if (ok !== false) {
          endServerSession();
          clearSession();
        } else {
          isSubmittingRef.current = false;
          setIsSubmitting(false);
          setSubmitError('Unable to submit your exam to the server. Your answers are safely saved — please check your connection or click Retry Submit.');
        }
      })
      .catch(() => {
        isSubmittingRef.current = false;
        setIsSubmitting(false);
        setSubmitError('Network error while submitting your exam. Your answers are safely saved — please click Retry Submit.');
      });
  }, [calculateResults, clearSession, endServerSession, onFinishExam]);

  const answeredCount = Object.values(userAnswers).filter((a) => {
    if (a.selectedOptionIds && a.selectedOptionIds.length > 0) return true;
    return a.selectedOptionId !== null;
  }).length;
  const reviewCount = Object.values(userAnswers).filter(a => a.isMarkedForReview).length;

  return (
    <div className={`space-y-4 sm:space-y-6 ${quiz.preventQuestionCopy !== false ? 'select-none' : ''}`}>

      {/* Exam Header */}
      <ExamHeader
        quiz={quiz}
        quizType={quiz.quizType}
        maxAttempts={quiz.maxAttempts}
        topic={quiz.topic}
        title={quiz.title}
        languageMode={languageMode}
        setLanguageMode={setLanguageMode}
        examViewMode={examViewMode}
        setExamViewMode={setExamViewMode}
        questionViewMode={quiz.questionViewMode}
        timingMode={quiz.timingMode}
        isUntimed={isUntimed}
        timeRemainingSeconds={timeRemainingSeconds}
        questionTimeRemainingSeconds={quiz.timingMode === 'question' ? questionTimeRemainingSeconds : undefined}
        sectionTimeRemainingSeconds={quiz.timingMode === 'sectional' ? sectionTimeRemainingSeconds : undefined}
        currentSectionName={quiz.timingMode === 'sectional' && quiz.sectionalConfig?.[currentSectionIdx] ? quiz.sectionalConfig[currentSectionIdx].sectionName : undefined}
        answeredCount={answeredCount}
        totalQuestions={activeQuestions.length}
        onToggleMobilePalette={() => setShowMobilePalette(true)}
        onOpenSubmitModal={() => {
          if (isSubmitting) return;
          void import('./ExamResultView').catch(() => {});
          setShowSubmitModal(true);
        }}
        onOpenExitModal={() => {
          if (isSubmitting) return;
          if (isPreview && onExitExam) onExitExam();
          else {
            void import('./ExamResultView').catch(() => {});
            setShowExitPromptModal(true);
          }
        }}
      />

      {/* Visible Submission Error Alert inside ExamRunner (never hidden behind sticky header) */}
      {submitError && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-semibold flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-sm">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{submitError}</span>
          </div>
          <button
            type="button"
            onClick={handleConfirmSubmit}
            disabled={isSubmitting}
            className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shrink-0 cursor-pointer disabled:opacity-50"
          >
            Retry Submit
          </button>
        </div>
      )}

      {/* Live AI Proctoring Radar & Anti-Cheating Monitor */}
      {!isPreview && Boolean(quiz.enableAntiCheating) && (
        <div className="flex justify-end">
          <ProctoringMonitor
            quizId={quiz.id}
            candidateName={candidateName}
            candidateEmail={currentUser?.email}
            enabled={Boolean(quiz.enableAntiCheating)}
            enableCameraProctoring={Boolean(quiz.enableCameraProctoring)}
            violationCount={tabSwitchCount}
            lastViolation={lastViolationEvent}
            onCameraPromptPendingChange={(pending) => {
              isCameraPromptPendingRef.current = pending;
              if (!pending) {
                graceUntilRef.current = Math.max(graceUntilRef.current, Date.now() + 1500);
              }
            }}
          />
        </div>
      )}

      {/* Anti-Cheating Tab Switch Warning Banner */}
      {showAntiCheatWarning && (
        <div className="bg-rose-600 text-white p-3 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 text-xs font-bold shadow-lg animate-bounce">
          <div className="flex items-center space-x-2 min-w-0 flex-1">
            <AlertTriangle className="w-5 h-5 text-yellow-300 flex-shrink-0" />
            <span className="break-words">
              ⚠️ ANTI-CHEATING WARNING ({tabSwitchCount}/{quiz.maxTabSwitches || 3}): Tab/Window switch or resize detected! Exam auto-submits after {quiz.maxTabSwitches || 3} violation{(quiz.maxTabSwitches || 3) > 1 ? 's' : ''}.
            </span>
          </div>
          <button
            onClick={() => setShowAntiCheatWarning(false)}
            className="px-2.5 py-1 rounded bg-white text-rose-800 text-[11px] font-extrabold uppercase cursor-pointer shrink-0"
          >
            I Understand
          </button>
        </div>
      )}

      {/* Section Transition Toast — shown when a section auto-expires and moves to next */}
      {sectionTransitionMsg && (
        <div className="bg-blue-800 text-white p-3 rounded-xl flex items-center space-x-2 text-xs font-bold shadow-xl border border-indigo-500 animate-pulse">
          <Clock className="w-4 h-4 text-yellow-300 flex-shrink-0" />
          <span>{sectionTransitionMsg}</span>
        </div>
      )}

      {/* Section Tabs Bar */}
      {quiz.timingMode === 'sectional' && quiz.sectionalConfig && quiz.sectionalConfig.length > 0 && (
        <div className="flex items-center space-x-2 bg-slate-900 text-white p-2.5 rounded-xl border border-slate-800 overflow-x-auto">
          <span className="text-xs font-bold text-slate-400 px-2 uppercase font-mono flex-shrink-0">Paper Sections:</span>
          {quiz.sectionalConfig!.map((sec, idx) => {
            const boundary = sectionBoundaries[idx];
            const firstQIndex = boundary ? Math.min(boundary.start, activeQuestions.length - 1) : 0;
            const isBackLocked = quiz.preventPreviousSectionReturn === true && idx < currentSectionIdx;
            const isForwardLocked = quiz.preventEarlyNextSection === true && !quiz.allowManualEarlyMove && idx > currentSectionIdx && sectionTimeRemainingSeconds > 0;
            const isLocked = isBackLocked || isForwardLocked;
            const isCurrent = idx === currentSectionIdx;
            // Live countdown on current section tab
            const secTimeDisplay = isCurrent && quiz.timingMode === 'sectional' && sectionTimeRemainingSeconds > 0
              ? ` ⏱ ${Math.floor(sectionTimeRemainingSeconds / 60)}:${String(sectionTimeRemainingSeconds % 60).padStart(2, '0')}`
              : ` (${sec.timeLimitMinutes}m)`;
            return (
              <button
                key={sec.id || idx}
                onClick={() => { if (!isLocked) setCurrentQuestionIndex(firstQIndex); }}
                disabled={isLocked}
                title={isForwardLocked ? 'Locked — finish current section time first' : isBackLocked ? 'Cannot return to previous sections' : undefined}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold shadow-md border flex-shrink-0 transition-all ${isCurrent
                    ? 'bg-white text-indigo-900 border-white'
                    : isLocked
                      ? 'bg-slate-700 text-slate-500 border-slate-600 cursor-not-allowed opacity-50'
                      : 'bg-gradient-to-r from-indigo-600 to-blue-600 text-white border-indigo-400/40 cursor-pointer'
                  }`}
              >
                {sec.sectionName}{secTimeDisplay}
              </button>
            );
          })}
        </div>
      )}

      {/* Main Examination Layout */}
      {examViewMode === 'single' ? (
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
          {/* Question Box (Supports intentional mobile left/right swipe between questions) */}
          <div
            className="lg:col-span-3 bg-white p-5 sm:p-8 rounded-xl border border-slate-200 shadow-xs flex flex-col space-y-6 relative overflow-hidden"
            onTouchStart={(e) => {
              if (e.touches.length !== 1) return;
              const target = e.target as HTMLElement | null;
              if (target?.closest('table, pre, input, textarea, [data-no-swipe]')) {
                touchStartRef.current = null;
                return;
              }
              touchStartRef.current = {
                x: e.touches[0].clientX,
                y: e.touches[0].clientY,
                time: Date.now(),
              };
            }}
            onTouchEnd={(e) => {
              const start = touchStartRef.current;
              touchStartRef.current = null;
              if (!start || e.changedTouches.length !== 1) return;
              const dx = e.changedTouches[0].clientX - start.x;
              const dy = e.changedTouches[0].clientY - start.y;
              const elapsed = Date.now() - start.time;
              if (elapsed > 650 || Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.55) return;
              if (dx < 0 && canGoNext && currentQuestionIndex < activeQuestions.length - 1) {
                handleNextQuestion();
              } else if (dx > 0 && canGoPrev) {
                handlePrevQuestion();
              }
            }}
          >
            {/* Dynamic Anti-Leak Forensic Watermark (z-20 above card background) */}
            {quiz.enableWatermark !== false && (
              <ForensicWatermark
                candidateName={candidateName}
                candidateEmail={currentUser?.email}
                uid={currentUser?.uid}
              />
            )}

            {/* Snipping Tool / Window Blur Privacy Shield */}
            {isWindowBlurred && quiz.preventScreenshot !== false && (
              <div className="absolute inset-0 z-40 bg-slate-950/80 backdrop-blur-md rounded-xl flex flex-col items-center justify-center p-6 text-center text-white space-y-3">
                <div className="w-12 h-12 rounded-full bg-amber-500/20 border border-amber-400/40 flex items-center justify-center">
                  <ShieldAlert className="w-6 h-6 text-amber-400 animate-pulse" />
                </div>
                <div className="text-base font-extrabold tracking-tight">Window Inactive / Capture Shield Active</div>
                <p className="text-xs text-slate-300 max-w-sm leading-relaxed">
                  Screen capture or window switching is prevented. Click inside this examination window to resume your test.
                </p>
              </div>
            )}

            <div className="relative z-10">
              <QuestionCard
                key={currentQuestion.id}
                question={currentQuestion}
                questionIndex={currentQuestionIndex}
                totalQuestions={activeQuestions.length}
                userAnswer={currentAnswer}
                languageMode={languageMode}
                enablePracticeMode={quiz.enablePracticeMode}
                lockOptionOnSelect={quiz.lockOptionOnSelect}
                onSelectOption={handleSelectOption}
                onClearChoice={() => handleClearChoice(currentQuestion.id)}
                onToggleBookmark={() => handleToggleMarkForReview(currentQuestion.id)}
                isReported={reportedQIds.has(currentQuestion.id)}
                onReportQuestion={!isPreview ? () => setReportTarget({
                  quizId: quiz.id,
                  quizTitle: quiz.title,
                  questionId: currentQuestion.id,
                  questionNumber: currentQuestionIndex + 1,
                  questionTextPreview: (currentQuestion.questionEnglish || currentQuestion.questionText || '').slice(0, 400),
                }) : undefined}
              />
            </div>

            {/* Subtle mobile swipe cue */}
            <div className="sm:hidden text-center text-[11px] text-slate-400 select-none -mt-3">
              Swipe left or right to switch questions
            </div>

            {/* Bottom Navigation Buttons */}
            <div className="flex items-center justify-between gap-2 pt-4 pb-safe sm:pb-0 border-t border-slate-100">
              <button
                onClick={handlePrevQuestion}
                disabled={!canGoPrev}
                className="px-3 sm:px-4 py-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40 text-xs font-bold flex items-center gap-1 whitespace-nowrap transition-all"
              >
                <ChevronLeft className="w-4 h-4 shrink-0" />
                <span>Previous <span className="hidden sm:inline">(←)</span></span>
              </button>

              <div className="flex items-center gap-2 sm:gap-3">
                {currentQuestionIndex < activeQuestions.length - 1 ? (
                  <button
                    onClick={handleNextQuestion}
                    disabled={!canGoNext}
                    title={isBlockedBySectionLock ? `Cannot advance — wait for section timer to expire (${sectionTimeRemainingSeconds}s remaining)` : undefined}
                    className={`px-3.5 sm:px-5 py-2 rounded-lg font-bold text-xs shadow-xs flex items-center gap-1 sm:gap-1.5 whitespace-nowrap transition-all ${isBlockedBySectionLock
                        ? 'bg-slate-400 cursor-not-allowed text-white opacity-80'
                        : isLastQuestionOfSection && !isLastSection && quiz.timingMode === 'sectional'
                          ? 'bg-violet-600 hover:bg-violet-700 text-white'
                          : 'bg-blue-600 hover:bg-blue-700 text-white'
                      }`}
                  >
                    <span>
                      {isBlockedBySectionLock
                        ? `⏳ Wait (${sectionTimeRemainingSeconds}s)`
                        : isLastQuestionOfSection && !isLastSection && quiz.timingMode === 'sectional'
                          ? 'Finish Section'
                          : <>Save &amp; Next <span className="hidden sm:inline">(➔)</span></>}
                    </span>
                    <ChevronRight className="w-4 h-4 shrink-0" />
                  </button>
                ) : (
                  <button
                    onClick={() => {
                      if (isSubmitting) return;
                      void import('./ExamResultView').catch(() => {});
                      setShowSubmitModal(true);
                    }}
                    disabled={isSubmitting}
                    className="px-4 sm:px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold text-xs shadow-xs flex items-center gap-1.5 whitespace-nowrap transition-all"
                  >
                    {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <Send className="w-4 h-4 shrink-0" />}
                    <span>{isSubmitting ? 'Submitting...' : 'Submit Exam'}</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Desktop Right Question Palette */}
          <div className="hidden lg:block">
            <QuestionPalette
              questions={activeQuestions}
              currentQuestionIndex={currentQuestionIndex}
              userAnswers={userAnswers}
              preventPreviousQuestion={quiz.preventPreviousQuestionReturn === true}
              onSelectQuestion={setCurrentQuestionIndex}
              onOpenSubmitModal={() => setShowSubmitModal(true)}
              sectionBoundaries={sectionBoundaries}
              currentSectionIdx={currentSectionIdx}
              lockToCurrentSection={
                quiz.timingMode === 'sectional' &&
                quiz.preventEarlyNextSection === true &&
                !quiz.allowManualEarlyMove &&
                sectionTimeRemainingSeconds > 0
              }
            />
          </div>

          {/* Mobile & Tablet Question Palette Slide-Over Sheet */}
          {showMobilePalette && (
            <div className="fixed inset-0 z-50 lg:hidden flex justify-end" role="dialog" aria-modal="true" aria-label="Question palette">
              <div
                className="fixed inset-0 bg-slate-900/40 backdrop-blur-[2px]"
                onClick={() => setShowMobilePalette(false)}
              />
              <div className="relative z-10 w-[88vw] max-w-[340px] h-[100dvh] bg-white shadow-2xl flex flex-col pb-safe">
                <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between shrink-0">
                  <span className="text-sm font-bold text-slate-900">Question Palette</span>
                  <button
                    type="button"
                    onClick={() => setShowMobilePalette(false)}
                    className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                    aria-label="Close question palette"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto p-3">
                  <QuestionPalette
                    questions={activeQuestions}
                    currentQuestionIndex={currentQuestionIndex}
                    userAnswers={userAnswers}
                    preventPreviousQuestion={quiz.preventPreviousQuestionReturn === true}
                    onSelectQuestion={(idx) => {
                      setCurrentQuestionIndex(idx);
                      setShowMobilePalette(false);
                    }}
                    onOpenSubmitModal={() => {
                      setShowMobilePalette(false);
                      setShowSubmitModal(true);
                    }}
                    sectionBoundaries={sectionBoundaries}
                    currentSectionIdx={currentSectionIdx}
                    lockToCurrentSection={
                      quiz.timingMode === 'sectional' &&
                      quiz.preventEarlyNextSection === true &&
                      !quiz.allowManualEarlyMove &&
                      sectionTimeRemainingSeconds > 0
                    }
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* All Questions Per Screen View */
        <div className="space-y-6">
          {activeQuestions.map((q, idx) => (
            <div key={q.id} className="bg-white p-6 sm:p-8 rounded-xl border border-slate-200 shadow-xs">
              <QuestionCard
                question={q}
                questionIndex={idx}
                totalQuestions={activeQuestions.length}
                userAnswer={userAnswers[q.id] || { questionId: q.id, selectedOptionId: null, isMarkedForReview: false, timeSpentSeconds: 0 }}
                languageMode={languageMode}
                enablePracticeMode={quiz.enablePracticeMode}
                lockOptionOnSelect={quiz.lockOptionOnSelect}
                onSelectOption={(optId) => {
                  const isMSQ = q.questionType === 'multiple_select';
                  setUserAnswers((prev) => {
                    const existing = prev[q.id] || { questionId: q.id, selectedOptionId: null, selectedOptionIds: [], isMarkedForReview: false, timeSpentSeconds: 0 };
                    if (isMSQ) {
                      const current = existing.selectedOptionIds || [];
                      const next = current.includes(optId) ? current.filter(id => id !== optId) : [...current, optId].sort();
                      return { ...prev, [q.id]: { ...existing, selectedOptionId: null, selectedOptionIds: next } };
                    }
                    return { ...prev, [q.id]: { ...existing, selectedOptionId: optId, selectedOptionIds: [] } };
                  });
                }}
                onClearChoice={() => handleClearChoice(q.id)}
                onToggleBookmark={() => handleToggleMarkForReview(q.id)}
                isReported={reportedQIds.has(q.id)}
                onReportQuestion={!isPreview ? () => setReportTarget({
                  quizId: quiz.id,
                  quizTitle: quiz.title,
                  questionId: q.id,
                  questionNumber: idx + 1,
                  questionTextPreview: (q.questionEnglish || q.questionText || '').slice(0, 400),
                }) : undefined}
              />
            </div>
          ))}
        </div>
      )}

      <ReportQuestionModal
        target={reportTarget}
        onClose={() => setReportTarget(null)}
        onReported={(qId) => setReportedQIds((prev) => new Set([...prev, qId]))}
      />

      {/* Confirmation Submit Modal */}
      {showSubmitModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 sm:backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto">
          <div className="bg-white max-w-md w-full p-4 sm:p-6 rounded-xl border border-slate-200 shadow-2xl space-y-4 sm:space-y-5 my-auto max-h-[88dvh] sm:max-h-[90dvh] overflow-y-auto">
            <div className="flex items-center space-x-3 text-amber-600">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h3 className="text-base sm:text-lg font-bold text-slate-900">Confirm Exam Submission?</h3>
            </div>

            <div className="space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs font-mono text-slate-700">
              <div className="flex justify-between">
                <span>Total Questions:</span>
                <span className="font-bold text-slate-900">{activeQuestions.length}</span>
              </div>
              <div className="flex justify-between">
                <span>Answered:</span>
                <span className="font-bold text-emerald-700">{answeredCount}</span>
              </div>
              <div className="flex justify-between">
                <span>Marked for Review:</span>
                <span className="font-bold text-amber-700">{reviewCount}</span>
              </div>
              <div className="flex justify-between">
                <span>Unanswered / Skipped:</span>
                <span className="font-bold text-rose-700">{activeQuestions.length - answeredCount}</span>
              </div>
            </div>

            <p className="text-xs text-slate-500 font-medium">
              Are you sure you want to submit? Your answers will be graded immediately.
            </p>

            <div className="flex items-center space-x-3 pt-2">
              <button
                onClick={() => setShowSubmitModal(false)}
                disabled={isSubmitting}
                className="w-1/2 py-2.5 rounded-xl border border-slate-200 text-slate-700 font-bold text-xs hover:bg-slate-50 disabled:opacity-50"
              >
                Continue Test
              </button>
              <button
                onClick={handleConfirmSubmit}
                disabled={isSubmitting}
                className="w-1/2 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold text-xs shadow-xs flex items-center justify-center gap-1.5"
              >
                {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                <span>{isSubmitting ? 'Submitting...' : 'Submit Exam Now'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full-Screen Submitting & Grading Overlay — prevents accidental double-submit */}
      {isSubmitting && (
        <div className="fixed inset-0 z-[80] bg-slate-900/70 sm:backdrop-blur-xs flex items-center justify-center p-4" role="alertdialog" aria-live="assertive">
          <div className="bg-white max-w-sm w-full p-6 rounded-xl border border-slate-200 shadow-2xl text-center space-y-3">
            <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto">
              <Loader2 className="w-6 h-6 text-emerald-600 animate-spin" />
            </div>
            <h3 className="text-base font-bold text-slate-900">Submitting Your Exam...</h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Grading your responses and generating your official scorecard. Please wait a moment — do not close or refresh this page.
            </p>
          </div>
        </div>
      )}

      {/* Back Button / Exit Examination Confirmation Modal */}
      {showExitPromptModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 sm:backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white max-w-md w-full p-5 sm:p-6 rounded-xl border border-slate-200 shadow-2xl space-y-4 my-auto animate-in fade-in duration-150">
            <div className="w-11 h-11 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 mx-auto">
              <ShieldAlert className="w-5 h-5 shrink-0" />
            </div>

            <div className="text-center space-y-1.5">
              <h3 className="text-lg font-bold text-slate-900">Exit Examination?</h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                You have an active test session in progress. Exiting will automatically submit your assessment with your currently recorded answers.
              </p>
              <p className="text-xs text-slate-400 font-medium">
                This action is final and will generate your official scorecard.
              </p>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-700 flex justify-around text-center">
              <div>
                <span className="text-slate-400 block text-[11px]">Total</span>
                <span className="font-bold text-sm text-slate-900">{activeQuestions.length}</span>
              </div>
              <div className="border-r border-slate-200" />
              <div>
                <span className="text-slate-400 block text-[11px]">Answered</span>
                <span className="font-bold text-sm text-emerald-600">{answeredCount}</span>
              </div>
              <div className="border-r border-slate-200" />
              <div>
                <span className="text-slate-400 block text-[11px]">Time Left</span>
                <span className="font-bold text-sm text-indigo-600 font-mono">
                  {isUntimed ? 'Untimed' : `${Math.floor(timeRemainingSeconds / 60)}m ${timeRemainingSeconds % 60}s`}
                </span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setShowExitPromptModal(false)}
                className="w-full sm:w-1/2 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white font-semibold text-xs shadow-xs transition-colors cursor-pointer"
              >
                Return to Examination
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleConfirmSubmit}
                className="w-full sm:w-1/2 py-2.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 disabled:opacity-50 text-rose-700 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                <span>{isSubmitting ? 'Submitting...' : 'Submit & End Test'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
