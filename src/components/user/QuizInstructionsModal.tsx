import React, { useState, useEffect } from 'react';
import type { Quiz } from '../../types/quiz';
import { 
  Clock, HelpCircle, Award, ShieldAlert, Play, ArrowLeft, User, Trophy, RefreshCw, BookOpen,
  AlertTriangle, RotateCcw, Calendar, Shield, FileCheck, Shuffle, Globe, CheckCircle2, Lock,
  Share2, Check, LogIn, Loader2
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getQuizTypeDescriptor } from '../../utils/badgeHelper';
import { parseISTDateMs } from '../../utils/countdown';
import { getActiveChallenge, formatChallengeTime } from '../../utils/challenge';

interface QuizInstructionsModalProps {
  quiz: Quiz;
  defaultCandidateName?: string;
  attemptsUsed?: number;
  onCancel: () => void;
  onStartExam: (candidateName: string) => void | Promise<void>;
  onRequireAuth?: () => void;
}

export const QuizInstructionsModal: React.FC<QuizInstructionsModalProps> = ({
  quiz,
  defaultCandidateName,
  attemptsUsed = 0,
  onCancel,
  onStartExam,
  onRequireAuth,
}) => {
  const { currentUser } = useAuth();
  const candidateName = currentUser?.name || defaultCandidateName || 'Candidate';
  const [isStarting, setIsStarting] = useState(false);

  // Preload ExamRunner chunk while candidate reads instructions so Start CBT Assessment opens instantaneously
  useEffect(() => {
    void import('./ExamRunner').catch(() => {});
  }, []);

  const handlePrimaryAction = async () => {
    if (!currentUser && !quiz.isGuestDemo) {
      onRequireAuth?.();
      return;
    }
    if (isStarting || isLockedBeforeStart || isContestEnded || isAttemptLimitReached) return;
    setIsStarting(true);
    try {
      await Promise.resolve(onStartExam(currentUser?.name || candidateName || 'Guest Aspirant'));
    } finally {
      setIsStarting(false);
    }
  };
  
  const isUntimed = !quiz.timeLimitMinutes || quiz.timeLimitMinutes <= 0;
  const hasPassingCutoff = Boolean(quiz.passingPercentage && quiz.passingPercentage > 0);

  const now = Date.now();
  const startMs = quiz.scheduledStartDateTime ? parseISTDateMs(quiz.scheduledStartDateTime) : 0;
  const endMs = quiz.scheduledEndDateTime ? parseISTDateMs(quiz.scheduledEndDateTime) : 0;
  const isLockedBeforeStart = startMs > 0 && now < startMs;
  const isContestEnded = quiz.quizType === 'live_contest' && endMs > 0 && now >= endMs;
  const maxAllowedAttempts = quiz.quizType === 'live_contest' ? 1 : Number(quiz.maxAttempts || 0);
  const isAttemptLimitReached = Boolean(currentUser && maxAllowedAttempts > 0 && attemptsUsed >= maxAllowedAttempts);

  const sessionKey = `evalnium_live_exam_${currentUser?.email || candidateName || 'guest'}_${quiz.id}`;
  const [isResuming] = useState(() => {
    try {
      const saved = localStorage.getItem(sessionKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.startTime) {
          const elapsed = Math.floor((Date.now() - parsed.startTime) / 1000);
          if (isUntimed || elapsed < (quiz.timeLimitMinutes * 60)) {
            return true;
          }
        }
      }
    } catch {}
    return false;
  });

  const [copiedLink, setCopiedLink] = useState(false);
  const examShareUrl = `${window.location.origin}/exam/${encodeURIComponent(quiz.slug || quiz.id)}`;
  const shareMessageText = `📝 *${quiz.title}*\n📊 ${quiz.questionCount ?? quiz.questions.length} MCQs | ⏱️ ${quiz.timeLimitMinutes > 0 ? `${quiz.timeLimitMinutes} Mins` : 'Untimed'} | 📚 ${quiz.topic}\n🎯 Free CBT Mock Test on Evalnium\n👉 Attempt Now: ${examShareUrl}`;

  const handleShareExam = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${quiz.title} | Evalnium CBT Exam`,
          text: shareMessageText,
          url: examShareUrl
        });
        return;
      } catch {
        // Fallback to clipboard if user dismissed or native share failed
      }
    }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(examShareUrl).then(() => {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2500);
      }).catch(() => fallbackCopy(examShareUrl));
    } else {
      fallbackCopy(examShareUrl);
    }
  };

  const fallbackCopy = (text: string) => {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {}
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 sm:backdrop-blur-[2px] flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto">
      <div className="bg-white max-w-3xl w-full p-4 sm:p-6 rounded-xl border border-slate-200 space-y-3 sm:space-y-5 shadow-2xl my-auto max-h-[88dvh] sm:max-h-[90dvh] flex flex-col">
        
        {/* Header - 100% Mobile Responsive Layout */}
        <div className="border-b border-slate-100 pb-3 sm:pb-4 space-y-2.5 sm:space-y-3 shrink-0">
          {/* Top row: Category Badge on left, Close/Back Button on right */}
          <div className="flex items-center justify-between gap-2">
            <span className="inline-block max-w-[85%] truncate text-[11px] font-mono font-semibold uppercase tracking-wide text-indigo-700 bg-indigo-50 px-2.5 py-0.5 rounded-full border border-indigo-200">
              {quiz.topic}
            </span>
            <button
              type="button"
              onClick={onCancel}
              className="p-1.5 sm:p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
              aria-label="Back to catalog"
              title="Close and return to catalog"
            >
              <ArrowLeft className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          </div>

          {/* Full Width Exam Title & Subtitle — Never squashed into a narrow column */}
          {(() => {
            const typeInfo = getQuizTypeDescriptor(quiz);
            return (
              <div className="w-full">
                <h2 className="text-base sm:text-xl font-bold text-slate-900 leading-snug break-words">
                  {quiz.title}
                </h2>
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 mt-1">
                  <span className={`inline-flex items-center font-mono font-bold tracking-wider uppercase border text-[11px] px-1.5 py-0.2 rounded shadow-2xs shrink-0 select-none ${typeInfo.badgeColorClass}`}>
                    {typeInfo.shortBadge}
                  </span>
                  <span className="font-semibold text-slate-700 text-[11px]">{typeInfo.label}</span>
                  <span className="text-slate-300">•</span>
                  <span className="text-[11px] text-slate-500">{typeInfo.description}</span>
                </div>
                {quiz.description && (
                  <p className="text-xs text-slate-500 mt-1.5 line-clamp-2 leading-relaxed">
                    {quiz.description}
                  </p>
                )}
              </div>
            );
          })()}

          {/* Action Sharing Buttons Row — Stretches evenly on mobile, compact on desktop */}
          <div className="flex items-center gap-2 pt-0.5">
            <a
              href={`https://api.whatsapp.com/send?text=${encodeURIComponent(shareMessageText)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 sm:flex-initial justify-center px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs"
              title="Share directly to WhatsApp"
            >
              <span>📲 WhatsApp</span>
            </a>
            <button
              type="button"
              onClick={handleShareExam}
              className={`flex-1 sm:flex-initial justify-center px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                copiedLink
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-300 ring-2 ring-emerald-200'
                  : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
              }`}
              title="Share exam link (WhatsApp / Telegram / Native Share)"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Share2 className="w-3.5 h-3.5 text-blue-600" />}
              <span>{copiedLink ? 'Copied Link' : 'Share Exam'}</span>
            </button>
          </div>
        </div>

        {/* Scrollable Content Body */}
        <div className="overflow-y-auto space-y-4 sm:space-y-5 pr-1 flex-1">
          {/* Immediate Guest Sign-In Notice (Visible without scrolling for direct /exam/ link visitors) */}
          {!currentUser && (
            <div className="p-2.5 sm:p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 text-amber-900 text-xs font-semibold min-w-0">
                <LogIn className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Sign in required to start this CBT test &amp; save your scorecard.</span>
              </div>
              <button
                type="button"
                onClick={() => onRequireAuth?.()}
                className="px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-bold text-xs shrink-0 transition-colors cursor-pointer whitespace-nowrap"
              >
                Sign In
              </button>
            </div>
          )}

          {/* Quick Stats Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
            <div className="p-2 sm:p-3 text-center rounded-xl bg-slate-50/80 border border-slate-200">
              <div className="flex items-center justify-center gap-1 text-[11px] text-slate-500 font-medium">
                <HelpCircle className="w-3.5 h-3.5 text-slate-400" />
                <span>Questions</span>
              </div>
              <span className="block font-mono font-bold text-sm sm:text-base text-slate-900 mt-0.5 tabular-nums">
                {quiz.questionCount ?? quiz.questions.length} MCQs
              </span>
            </div>

            <div className="p-2 sm:p-3 text-center rounded-xl bg-slate-50/80 border border-slate-200">
              <div className="flex items-center justify-center gap-1 text-[11px] text-slate-500 font-medium">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                <span>Duration</span>
              </div>
              <span className="block font-mono font-bold text-sm sm:text-base text-slate-900 mt-0.5 tabular-nums">
                {isUntimed ? 'Untimed' : `${quiz.timeLimitMinutes} Mins`}
              </span>
            </div>

            <div className="p-2 sm:p-3 text-center rounded-xl bg-slate-50/80 border border-slate-200">
              <div className="flex items-center justify-center gap-1 text-[11px] text-slate-500 font-medium">
                <Award className="w-3.5 h-3.5 text-slate-400" />
                <span>Pass Mark</span>
              </div>
              <span className="block font-mono font-bold text-sm sm:text-base text-emerald-700 mt-0.5 tabular-nums">
                {hasPassingCutoff ? `${quiz.passingPercentage}%` : 'No Cutoff'}
              </span>
            </div>

            <div className="p-2 sm:p-3 text-center rounded-xl bg-slate-50/80 border border-slate-200">
              <div className="flex items-center justify-center gap-1 text-[11px] text-slate-500 font-medium">
                <AlertTriangle className="w-3.5 h-3.5 text-slate-400" />
                <span>Negative Mark</span>
              </div>
              <span className={`block font-mono font-bold text-sm sm:text-base mt-0.5 tabular-nums ${
                quiz.negativeMarks ? 'text-rose-600' : 'text-slate-600'
              }`}>
                {quiz.negativeMarks ? `-${quiz.negativeMarks}` : 'None'}
              </span>
            </div>
          </div>

          {/* Live Contest Closing Policy Notice (Option A vs Option B) */}
          {quiz.quizType === 'live_contest' && quiz.scheduledEndDateTime && !isContestEnded && (() => {
            const isStrictCutoff = quiz.contestEndBehavior === 'strict_cutoff';
            const endDateStr = new Date(endMs || quiz.scheduledEndDateTime).toLocaleString('en-IN', {
              day: 'numeric',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit',
              timeZone: 'Asia/Kolkata',
            });
            const minsUntilClose = endMs > now ? Math.max(1, Math.floor((endMs - now) / 60000)) : 0;
            const isCappedNow = isStrictCutoff && !isUntimed && minsUntilClose > 0 && minsUntilClose < quiz.timeLimitMinutes;

            return (
              <div className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
                isStrictCutoff
                  ? 'bg-rose-50/80 border-rose-200 text-rose-900'
                  : 'bg-indigo-50/70 border-indigo-200 text-indigo-900'
              }`}>
                <Clock className={`w-4 h-4 shrink-0 mt-0.5 ${isStrictCutoff ? 'text-rose-600' : 'text-indigo-600'}`} />
                <div className="space-y-0.5 leading-relaxed">
                  <span className="font-bold block">
                    {isStrictCutoff ? 'Strict Cutoff Contest Window' : 'Full Exam Duration Guaranteed'}
                  </span>
                  {isStrictCutoff ? (
                    <span className="text-[11px] block">
                      This contest closes sharply at <strong>{endDateStr} IST</strong> and auto-submits at closing time.
                      {isCappedNow && (
                        <> Only <strong>{minsUntilClose} mins</strong> remain before cutoff — your exam timer will be capped to {minsUntilClose} mins.</>
                      )}
                    </span>
                  ) : (
                    <span className="text-[11px] block">
                      Entry closes at <strong>{endDateStr} IST</strong>. Once you start before closing time, you will receive the full{' '}
                      <strong>{isUntimed ? 'assessment window' : `${quiz.timeLimitMinutes} minutes`}</strong> to complete and submit your paper.
                    </span>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Head-to-Head Challenge Banner (when opened via a friend's ?challenge= link) */}
          {(() => {
            const activeChallenge = getActiveChallenge(quiz.id);
            if (!activeChallenge) return null;
            return (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-start gap-2.5">
                <Trophy className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-0.5 leading-relaxed">
                  <div className="font-bold">Head-to-Head Challenge from {activeChallenge.n}</div>
                  <div className="text-[11px] text-amber-900">
                    Target to beat: <strong>{activeChallenge.s}/{activeChallenge.m} ({activeChallenge.p}%)</strong> in{' '}
                    <strong>{formatChallengeTime(activeChallenge.t)}</strong>. Finish this paper to see your side-by-side comparison!
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Configured Exam Settings & Rules Grid (All 11+ Granular Settings) */}
          <div className="p-4 rounded-xl bg-slate-50/80 border border-slate-200 space-y-3">
            <h4 className="font-bold text-slate-900 flex items-center gap-1.5 text-xs uppercase tracking-wide">
              <ShieldAlert className="w-4 h-4 text-indigo-600" />
              <span>Configured Exam Rules & Policies</span>
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              
              {/* 1. Timing Rule */}
              <div className="p-2.5 rounded-lg bg-white border border-slate-200/90 flex items-start gap-2">
                <Clock className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-slate-800 block">Timing Rule</span>
                  <span className="text-slate-600 text-[11px] leading-relaxed">
                    {isUntimed 
                      ? 'Untimed Practice Mode (No Countdown - Learn at your own pace)' 
                      : quiz.timingMode === 'sectional' 
                        ? `Sectional Timed (${quiz.sectionalConfig?.length || 2} Sections - ${quiz.preventPreviousSectionReturn ? 'Return Locked' : 'Flexible Navigation'})` 
                        : quiz.timingMode === 'question' 
                          ? `Per-Question Timer (${quiz.questionTimeLimitSeconds || 60}s / MCQ)`
                          : `Full Paper Countdown (${quiz.timeLimitMinutes} Mins - Flexible Navigation)`}
                  </span>
                </div>
              </div>

              {/* 2. Passing & Merit Cutoff */}
              <div className="p-2.5 rounded-lg bg-white border border-slate-200/90 flex items-start gap-2">
                <Award className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-slate-800 block">Passing Criteria</span>
                  <span className="text-slate-600 text-[11px] leading-relaxed">
                    {hasPassingCutoff 
                      ? `Minimum ${quiz.passingPercentage}% (${Math.ceil(((quiz.questionCount ?? quiz.questions.length) * quiz.passingPercentage) / 100)} Marks) required to qualify` 
                      : 'No Passing Cutoff (Open Self-Assessment / Practice Mode)'}
                  </span>
                </div>
              </div>

              {/* 3. Negative Marking Rule */}
              <div className="p-2.5 rounded-lg bg-white border border-slate-200/90 flex items-start gap-2">
                <AlertTriangle className={`w-4 h-4 shrink-0 mt-0.5 ${quiz.negativeMarks ? 'text-rose-600' : 'text-slate-400'}`} />
                <div>
                  <span className="font-bold text-slate-800 block">Negative Marking</span>
                  <span className="text-slate-600 text-[11px] leading-relaxed">
                    {quiz.negativeMarks && quiz.negativeMarks > 0 
                      ? `-${quiz.negativeMarks} Marks deducted for each incorrect answer` 
                      : 'No Negative Marking (Zero deduction penalty for wrong answers)'}
                  </span>
                </div>
              </div>

              {/* 4. Assessment Mode (Practice vs Formal CBT) */}
              <div className="p-2.5 rounded-lg bg-white border border-slate-200/90 flex items-start gap-2">
                <BookOpen className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-slate-800 block">Assessment Mode</span>
                  <span className="text-slate-600 text-[11px] leading-relaxed">
                    {quiz.enablePracticeMode 
                      ? 'Instant Practice Mode (Answers & rationales displayed immediately after selecting)' 
                      : 'Formal CBT Exam Simulation (Answers revealed upon submission)'}
                  </span>
                </div>
              </div>

              {/* 5. Exam Access & Schedule Window */}
              <div className="p-2.5 rounded-lg bg-white border border-slate-200/90 flex items-start gap-2">
                <Calendar className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-slate-800 block">Contest & Availability</span>
                  <span className="text-slate-600 text-[11px] leading-relaxed">
                    {quiz.quizType === 'live_contest' 
                      ? 'Strict Live Contest (Strict 1-time scheduled contest)' 
                      : quiz.quizType === 'scheduled_unlock' && quiz.scheduledStartDateTime
                        ? `Scheduled Daily Quiz (Unlocks on ${new Date(quiz.scheduledStartDateTime).toLocaleString()}, then open 24/7 for practice)`
                        : quiz.scheduledStartDateTime 
                          ? `Scheduled Window: ${new Date(quiz.scheduledStartDateTime).toLocaleString()}` 
                          : '24/7 Open On-Demand Access (Attempt anytime)'}
                  </span>
                </div>
              </div>

              {/* 6. Retakes & Attempt Limit */}
              <div className="p-2.5 rounded-lg bg-white border border-slate-200/90 flex items-start gap-2">
                <RotateCcw className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-slate-800 block">Retakes & Attempts</span>
                  <span className="text-slate-600 text-[11px] leading-relaxed">
                    {quiz.quizType === 'live_contest' 
                      ? 'Strict Single Attempt Only (No Retakes)' 
                      : quiz.maxAttempts && quiz.maxAttempts > 0 
                        ? `Maximum ${quiz.maxAttempts} Attempt${quiz.maxAttempts === 1 ? '' : 's'} Allowed` 
                        : 'Unlimited Practice Retakes Allowed'}
                  </span>
                </div>
              </div>

              {/* 7. Anti-Cheating & Proctoring Guard */}
              <div className="p-2.5 rounded-lg bg-white border border-slate-200/90 flex items-start gap-2">
                <Shield className={`w-4 h-4 shrink-0 mt-0.5 ${quiz.enableAntiCheating ? 'text-rose-600' : 'text-slate-400'}`} />
                <div>
                  <span className="font-bold text-slate-800 block">Anti-Cheating Guard</span>
                  <span className="text-slate-600 text-[11px] leading-relaxed">
                    {quiz.enableAntiCheating 
                      ? `Active AI Proctoring (Auto-submit after ${quiz.maxTabSwitches || 3} tab switches)` 
                      : 'Standard Flexible Browsing (Anti-cheating disabled)'}
                  </span>
                </div>
              </div>

              {/* 8. Scorecard & Key Release */}
              <div className="p-2.5 rounded-lg bg-white border border-slate-200/90 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-slate-800 block">Scorecard & Key</span>
                  <span className="text-slate-600 text-[11px] leading-relaxed">
                    {quiz.resultAnnouncementDateTime
                      ? (() => {
                          const ms = parseISTDateMs(quiz.resultAnnouncementDateTime);
                          const d = !isNaN(ms) ? new Date(ms) : new Date(quiz.resultAnnouncementDateTime);
                          return `Scheduled Announcement on ${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} at ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
                        })()
                      : 'Instant Scorecard, Percentile Rank & Explanations on submit'}
                  </span>
                </div>
              </div>

              {/* 9. Question & Option Randomization */}
              <div className="p-2.5 rounded-lg bg-white border border-slate-200/90 flex items-start gap-2">
                <Shuffle className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-slate-800 block">Randomization</span>
                  <span className="text-slate-600 text-[11px] leading-relaxed">
                    Questions: {quiz.shuffleQuestions !== false ? 'Shuffled Randomly' : 'Sequential'} • Options: {quiz.shuffleOptions ? 'Shuffled' : 'Standard Sequential (A, B, C, D)'}
                  </span>
                </div>
              </div>

              {/* 10. Display Layout & Language */}
              <div className="p-2.5 rounded-lg bg-white border border-slate-200/90 flex items-start gap-2">
                <Globe className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-slate-800 block">Display Language</span>
                  <span className="text-slate-600 text-[11px] leading-relaxed">
                    {quiz.defaultLanguageMode === 'dual' 
                      ? 'Dual Language (Side-by-Side English & Hindi)' 
                      : quiz.defaultLanguageMode === 'hi' 
                        ? 'Hindi Language (Bilingual toggle available)' 
                        : 'English Language (Bilingual toggle available)'}
                  </span>
                </div>
              </div>

              {/* 11. Certificate of Merit */}
              <div className="p-2.5 rounded-lg bg-white border border-slate-200/90 flex items-start gap-2">
                <FileCheck className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-slate-800 block">Certificate of Merit</span>
                  <span className="text-slate-600 text-[11px] leading-relaxed">
                    {quiz.enableCertificate !== false && hasPassingCutoff 
                      ? `Verifiable Digital Educational Certificate upon scoring ≥ ${quiz.passingPercentage}%` 
                      : 'Scorecard & Performance Analytics Only (No Certificate issued)'}
                  </span>
                </div>
              </div>

              {/* 12. Content Protection / Anti-Piracy Guard */}
              <div className="p-2.5 rounded-lg bg-white border border-slate-200/90 flex items-start gap-2">
                <Lock className={`w-4 h-4 shrink-0 mt-0.5 ${quiz.preventQuestionCopy !== false ? 'text-indigo-600' : 'text-slate-400'}`} />
                <div>
                  <span className="font-bold text-slate-800 block">Anti-Piracy Guard</span>
                  <span className="text-slate-600 text-[11px] leading-relaxed">
                    {quiz.preventQuestionCopy !== false 
                      ? 'Protected Content (Question copying & selection disabled)' 
                      : 'Standard Flexible (Text selection enabled)'}
                  </span>
                </div>
              </div>

            </div>
          </div>

          {/* Authenticated Candidate Profile Identity */}
          {currentUser ? (
            <div className="p-3.5 rounded-xl bg-gradient-to-r from-indigo-50/90 via-slate-50 to-indigo-50/50 border border-indigo-100 flex items-center justify-between gap-3 shadow-2xs">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-gradient-to-br from-indigo-600 to-indigo-700 text-white font-bold flex items-center justify-center text-sm shadow-xs shrink-0 ring-2 ring-indigo-200/60">
                  {currentUser.name ? currentUser.name.charAt(0).toUpperCase() : <User className="w-5 h-5" />}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-slate-900 truncate">
                      {currentUser.name}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/80 px-2 py-0.5 rounded-full">
                      <CheckCircle2 className="w-3 h-3 text-emerald-600" /> Verified Candidate Profile
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 font-mono truncate mt-0.5 flex items-center gap-1.5">
                    <span>{currentUser.email}</span>
                    {currentUser.targetExam && (
                      <span className="text-slate-400 font-sans">• Target: <strong className="text-slate-600 font-semibold">{currentUser.targetExam}</strong></span>
                    )}
                  </p>
                </div>
              </div>
              <div className="text-right shrink-0 hidden sm:block">
                <span className="text-[11px] font-semibold text-indigo-700 bg-white border border-indigo-200 px-2 py-0.5 rounded-md shadow-2xs inline-block">
                  Account Linked
                </span>
                <p className="text-[11px] text-slate-400 mt-0.5">Scorecard & Rank Saved</p>
              </div>
            </div>
          ) : quiz.isGuestDemo ? (
            <div className="p-3 sm:p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-2.5 text-emerald-900 text-xs font-medium">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5 sm:mt-0" />
                <span>
                  <strong className="font-bold">Free Open Demo Paper (No Login Required):</strong> Start immediately as a Guest Aspirant. Sign in anytime to save scorecards, track Mistake Notebook &amp; unlock AI Study Plans.
                </span>
              </div>
              <button
                type="button"
                onClick={() => onRequireAuth?.()}
                className="w-full sm:w-auto px-3.5 py-1.5 rounded-lg bg-white hover:bg-emerald-100/70 text-emerald-800 border border-emerald-300 font-semibold text-xs shrink-0 transition-colors cursor-pointer text-center"
              >
                Sign In Optional
              </button>
            </div>
          ) : (
            <div className="p-3 sm:p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-amber-800 text-xs font-semibold">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>You must be signed in with your candidate profile to start this CBT examination.</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  onRequireAuth?.();
                }}
                className="w-full sm:w-auto px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-bold text-xs shrink-0 transition-colors cursor-pointer text-center"
              >
                Sign In Now
              </button>
            </div>
          )}
        </div>

        {isAttemptLimitReached && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-2.5 text-rose-800 text-xs font-semibold shrink-0">
            <Lock className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>
              Attempt Limit Reached ({attemptsUsed}/{maxAllowedAttempts}). You have already used all allowed attempts for this exam — you can review your scorecards in the Dashboard.
            </span>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex items-center gap-2.5 sm:gap-3 pt-3 pb-safe sm:pb-0 border-t border-slate-100 shrink-0">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 min-h-[42px] py-2.5 px-3 sm:px-4 rounded-xl border border-slate-200 text-slate-600 font-semibold text-xs sm:text-sm hover:bg-slate-50 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isStarting || ((Boolean(currentUser) || Boolean(quiz.isGuestDemo)) && (isLockedBeforeStart || isContestEnded || isAttemptLimitReached))}
            onClick={handlePrimaryAction}
            className="flex-[2] min-h-[42px] py-2.5 px-3 sm:px-4 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer text-center"
          >
            {isStarting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>Loading Exam Paper...</span>
              </>
            ) : !currentUser && !quiz.isGuestDemo ? (
              <>
                <LogIn className="w-4 h-4 shrink-0" />
                <span>Sign In to Start CBT</span>
              </>
            ) : !currentUser && quiz.isGuestDemo ? (
              <>
                <Play className="w-4 h-4 fill-white shrink-0" />
                <span>Start Free Demo (No Login)</span>
              </>
            ) : isLockedBeforeStart ? (
              <>
                <Lock className="w-4 h-4" />
                <span>Starts {new Date(quiz.scheduledStartDateTime!).toLocaleDateString([], { day: 'numeric', month: 'short' })} at {new Date(quiz.scheduledStartDateTime!).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              </>
            ) : isContestEnded ? (
              <>
                <Lock className="w-4 h-4" />
                <span>Contest Closed</span>
              </>
            ) : isAttemptLimitReached ? (
              <>
                <Lock className="w-4 h-4" />
                <span>Attempt Limit Reached ({attemptsUsed}/{maxAllowedAttempts})</span>
              </>
            ) : isResuming ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Resume Saved Assessment</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4 fill-white" />
                <span>Start CBT Assessment</span>
              </>
            )}
          </button>
        </div>

      </div>
    </div>
  );
};
