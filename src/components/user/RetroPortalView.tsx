import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Quiz, Question, QuizAttemptResult, UserAnswer } from '../../types/quiz';
import {
  fetchQuizPaperFromCloud,
  fetchQuizReviewFromCloud,
  submitResultToServer,
  saveResult,
} from '../../utils/storage';
import { translateToHindi } from '../../utils/translator';
import { setEvalniumTheme } from '../ThemeToggle';
import { confirmDialog } from '../../utils/feedback';

interface RetroJob {
  id: string;
  slug?: string;
  title: string;
  organization?: string;
  organizationType?: string;
  location?: string;
  state?: string;
  category?: string;
  advtNumber?: string;
  vacanciesCount?: string;
  lastDate?: string;
  hardCopyLastDate?: string;
  eventDate?: string;
  payScale?: string;
  applicationFee?: string;
  applicationMode?: string;
  qualification?: string;
  ageLimit?: string;
  summary?: string;
  eligibilityDetails?: string;
  howToApply?: string;
  selectionProcess?: string;
  appointmentPeriod?: string;
  requiredDocuments?: string;
  applyUrl?: string;
  officialPdfUrl?: string;
  officialWebsiteUrl?: string;
  applicationFormUrl?: string;
  linkedQuizId?: string;
  isExpired?: boolean;
}

interface RetroResource {
  id: string;
  title: string;
  subtitle?: string;
  resourceType?: string;
  examTag?: string;
  description?: string;
  externalUrl?: string;
  linkedQuizId?: string;
}

interface RetroPortalViewProps {
  quizzes: Quiz[];
  attemptsHistory: QuizAttemptResult[];
  onAttemptsUpdated: (next: QuizAttemptResult[]) => void;
  currentUser: { name?: string; email?: string; role?: string } | null;
  onRequireAuth: () => void;
}

type RetroSection = 'exams' | 'jobs' | 'resources' | 'scores';

function stripHtml(text?: string | null): string {
  return String(text || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatTimer(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export const RetroPortalView: React.FC<RetroPortalViewProps> = ({
  quizzes,
  attemptsHistory,
  onAttemptsUpdated,
  currentUser,
  onRequireAuth,
}) => {
  const [section, setSection] = useState<RetroSection>('exams');
  const [search, setSearch] = useState('');

  // Jobs & Resources data
  const [jobs, setJobs] = useState<RetroJob[]>([]);
  const [jobsLoading, setJobsLoading] = useState(false);
  const [selectedJob, setSelectedJob] = useState<RetroJob | null>(null);

  const [resources, setResources] = useState<RetroResource[]>([]);
  const [resourcesLoading, setResourcesLoading] = useState(false);

  // Plain-Text Quiz Runner state
  const [activeQuiz, setActiveQuiz] = useState<Quiz | null>(null);
  const [loadingQuiz, setLoadingQuiz] = useState(false);
  const [quizError, setQuizError] = useState<string | null>(null);
  const [qIndex, setQIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [lang, setLang] = useState<'en' | 'hi'>('en');
  const [hiCache, setHiCache] = useState<Record<string, { q?: string; opts?: Record<string, string> }>>({});
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);
  const [finishedResult, setFinishedResult] = useState<QuizAttemptResult | null>(null);
  const [reviewQuestions, setReviewQuestions] = useState<Question[]>([]);
  const startedAtRef = useRef<number>(Date.now());

  // Load jobs when opening Jobs tab
  useEffect(() => {
    if (section !== 'jobs' || jobs.length > 0) return;
    setJobsLoading(true);
    fetch('/api/jobs')
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => {
        const list = Array.isArray(d) ? d : Array.isArray(d?.jobs) ? d.jobs : [];
        setJobs(list);
      })
      .catch(() => { })
      .finally(() => setJobsLoading(false));
  }, [section, jobs.length]);

  // Load resources when opening Resources tab
  useEffect(() => {
    if (section !== 'resources' || resources.length > 0) return;
    setResourcesLoading(true);
    fetch('/api/resources')
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => {
        const list = Array.isArray(d) ? d : Array.isArray(d?.resources) ? d.resources : [];
        setResources(list);
      })
      .catch(() => { })
      .finally(() => setResourcesLoading(false));
  }, [section, resources.length]);

  // Countdown timer during active plain-text exam
  useEffect(() => {
    if (!activeQuiz || finishedResult || !activeQuiz.timeLimitMinutes || activeQuiz.timeLimitMinutes <= 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeQuiz, finishedResult]);

  // Auto-translate active question when Hindi is selected
  useEffect(() => {
    if (lang !== 'hi' || !activeQuiz || finishedResult) return;
    const q = activeQuiz.questions?.[qIndex];
    if (!q) return;
    const existing = hiCache[q.id];
    if (q.questionHindi && existing?.opts) return;
    let mounted = true;
    (async () => {
      const qHi = q.questionHindi || existing?.q || (await translateToHindi(stripHtml(q.questionEnglish)));
      const optsEntries = existing?.opts
        ? Object.entries(existing.opts)
        : await Promise.all(q.options.map(async (o) => [o.id, await translateToHindi(stripHtml(o.text))] as const));
      if (mounted) {
        setHiCache((prev) => ({ ...prev, [q.id]: { q: qHi, opts: Object.fromEntries(optsEntries) } }));
      }
    })();
    return () => { mounted = false; };
  }, [lang, activeQuiz, qIndex, finishedResult]);

  const myAttempts = useMemo(() => {
    if (!currentUser?.email) return [];
    const norm = currentUser.email.toLowerCase().trim();
    return attemptsHistory.filter(
      (a) => String(a.candidateEmail || '').toLowerCase().trim() === norm
    );
  }, [attemptsHistory, currentUser?.email]);

  const groupedQuizzes = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = quizzes.filter((item) => {
      if (!q) return true;
      return (
        String(item.title || '').toLowerCase().includes(q) ||
        String(item.topic || '').toLowerCase().includes(q) ||
        String(item.category || '').toLowerCase().includes(q)
      );
    });
    const map = new Map<string, Quiz[]>();
    for (const item of filtered) {
      const cat = String(item.topic || item.category || 'General Mock Tests').trim();
      if (!map.has(cat)) map.set(cat, []);
      map.get(cat)!.push(item);
    }
    return Array.from(map.entries());
  }, [quizzes, search]);

  const filteredJobs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return jobs;
    return jobs.filter((j) =>
      `${j.title} ${j.organization || ''} ${j.location || ''} ${j.category || ''}`.toLowerCase().includes(q)
    );
  }, [jobs, search]);

  const startRetroQuiz = async (quiz: Quiz) => {
    if (!currentUser || !currentUser.email) {
      setQuizError('Please sign in first to attempt exams and record your score.');
      onRequireAuth();
      return;
    }
    setQuizError(null);
    setFinishedResult(null);
    setReviewQuestions([]);
    setLoadingQuiz(true);
    try {
      let fullQuiz = quiz;
      if (!quiz.questions || quiz.questions.length === 0) {
        const { questions, error } = await fetchQuizPaperFromCloud(quiz.id);
        if (!questions || questions.length === 0) {
          throw new Error(error || 'Unable to load exam questions. Please sign in or check exam schedule.');
        }
        fullQuiz = { ...quiz, questions };
      }
      setActiveQuiz(fullQuiz);
      setQIndex(0);
      setAnswers({});
      setLang('en');
      setSecondsLeft((fullQuiz.timeLimitMinutes || 0) * 60);
      startedAtRef.current = Date.now();
      window.scrollTo({ top: 0 });
    } catch (e) {
      setQuizError(e instanceof Error ? e.message : 'Unable to load exam.');
    } finally {
      setLoadingQuiz(false);
    }
  };

  const handleSubmitRetroExam = async () => {
    if (!activeQuiz || submitting) return;
    if (!currentUser || !currentUser.email) {
      setQuizError('Sign in required to submit exam and save your score.');
      onRequireAuth();
      return;
    }
    const qs = activeQuiz.questions || [];
    const answeredCount = Object.keys(answers).length;
    if (answeredCount < qs.length) {
      const ok = await confirmDialog({
        title: 'Submit Exam',
        message: `Submit exam now? You answered ${answeredCount} of ${qs.length} questions.`,
        confirmText: 'Submit Exam',
      });
      if (!ok) return;
    }
    setSubmitting(true);
    setQuizError(null);
    try {
      const elapsedSec = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
      const marksPerQ = 1;
      const negMarks = activeQuiz.negativeMarks || 0;
      let correct = 0;
      let wrong = 0;
      let skipped = 0;
      let hasLocalKey = false;
      const structuredAnswers: Record<string, UserAnswer> = {};
      for (const q of qs) {
        if (q.correctOptionId) hasLocalKey = true;
        const chosen = answers[q.id] || null;
        structuredAnswers[q.id] = {
          questionId: q.id,
          selectedOptionId: chosen,
          isMarkedForReview: false,
          timeSpentSeconds: 0,
        };
        if (!chosen) skipped += 1;
        else if (q.correctOptionId && chosen === q.correctOptionId) correct += 1;
        else if (q.correctOptionId) wrong += 1;
      }
      const maxScore = qs.length * marksPerQ;
      const score = hasLocalKey ? Number((correct * marksPerQ - wrong * negMarks).toFixed(2)) : 0;
      const percentage = hasLocalKey && maxScore > 0 ? Math.max(0, Math.round((score / maxScore) * 100)) : 0;
      const passPct = activeQuiz.passingPercentage ?? 0;

      const clientResult: QuizAttemptResult = {
        id: `res_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        quizId: activeQuiz.id,
        quizTitle: activeQuiz.title,
        candidateName: currentUser?.name || 'Guest Candidate',
        candidateEmail: currentUser?.email || undefined,
        topic: activeQuiz.topic || 'General',
        score,
        maxScore,
        percentage,
        passed: passPct <= 0 ? true : percentage >= passPct,
        timeSpentSeconds: elapsedSec,
        correctAnswers: correct,
        wrongAnswers: wrong,
        skippedQuestions: skipped,
        userAnswers: structuredAnswers,
        attemptedAt: new Date().toISOString(),
        clientScoreUnavailable: !hasLocalKey,
      };

      const { result, synced, error } = await submitResultToServer(clientResult);
      if (!synced && clientResult.clientScoreUnavailable) {
        throw new Error(error || 'Failed to submit exam to server. Please check connection and retry.');
      }
      const updated = saveResult(result, { skipCloudSync: synced });
      onAttemptsUpdated(updated);
      setFinishedResult(result);

      if (!activeQuiz.hideResultQuestions) {
        const { questions: revQs } = await fetchQuizReviewFromCloud(activeQuiz.id);
        setReviewQuestions(revQs && revQs.length > 0 ? revQs : qs);
      }
      window.scrollTo({ top: 0 });
    } catch (e) {
      setQuizError(e instanceof Error ? e.message : 'Submit failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const linkStyle: React.CSSProperties = {
    color: '#0000ee',
    textDecoration: 'underline',
    cursor: 'pointer',
    background: 'none',
    border: 'none',
    padding: 0,
    font: 'inherit',
  };

  return (
    <div
      className="retro-standalone-page"
      style={{
        backgroundColor: '#ffffff',
        color: '#000000',
        fontFamily: 'Georgia, "Times New Roman", Times, serif',
        fontSize: '16px',
        lineHeight: 1.65,
        minHeight: '100vh',
        padding: '18px 20px 48px',
      }}
    >
      <div style={{ maxWidth: '820px', margin: '0 auto' }}>
        {/* Classic 1-Line HTML Header */}
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: '10px' }}>
          <div>
            <b style={{ fontSize: '21px' }}>Evalnium</b>{' '}
            <i style={{ fontSize: '14px' }}>— Plain Text · No-AI Mode</i>
          </div>
          <div style={{ fontSize: '14px' }}>
            {currentUser?.name ? (
              <>
                <i>{currentUser.name}</i> {' | '}
              </>
            ) : (
              <>
                <a href="#signin" onClick={(e) => { e.preventDefault(); onRequireAuth(); }} style={linkStyle}>
                  <b>Sign In</b>
                </a>
                {' | '}
              </>
            )}
            <a
              href="#exit-retro"
              onClick={(e) => {
                e.preventDefault();
                setEvalniumTheme('light');
              }}
              style={linkStyle}
            >
              <b>[Exit Retro Mode]</b>
            </a>
          </div>
        </div>

        {/* Classic Navigation Bar */}
        <p style={{ margin: '8px 0 12px', fontSize: '15px' }}>
          <a
            href="#exams"
            onClick={(e) => { e.preventDefault(); setQuizError(null); setActiveQuiz(null); setFinishedResult(null); setSelectedJob(null); setSection('exams'); }}
            style={linkStyle}
          >
            {section === 'exams' && !activeQuiz ? <b><u>Exams ({quizzes.length})</u></b> : `Exams (${quizzes.length})`}
          </a>
          {' | '}
          <a
            href="#jobs"
            onClick={(e) => { e.preventDefault(); setQuizError(null); setActiveQuiz(null); setFinishedResult(null); setSelectedJob(null); setSection('jobs'); }}
            style={linkStyle}
          >
            {section === 'jobs' ? <b><u>LIS Jobs</u></b> : 'LIS Jobs'}
          </a>
          {' | '}
          <a
            href="#resources"
            onClick={(e) => { e.preventDefault(); setQuizError(null); setActiveQuiz(null); setFinishedResult(null); setSelectedJob(null); setSection('resources'); }}
            style={linkStyle}
          >
            {section === 'resources' ? <b><u>Study Resources</u></b> : 'Study Resources'}
          </a>
          {currentUser?.email && (
            <>
              {' | '}
              <a
                href="#scores"
                onClick={(e) => { e.preventDefault(); setQuizError(null); setActiveQuiz(null); setFinishedResult(null); setSelectedJob(null); setSection('scores'); }}
                style={linkStyle}
              >
                {section === 'scores' ? <b><u>My Scores ({myAttempts.length})</u></b> : `My Scores (${myAttempts.length})`}
              </a>
            </>
          )}
        </p>

        <hr style={{ border: 0, borderTop: '1px solid #000000', margin: '0 0 16px' }} />

        {quizError && (
          <p style={{ color: '#990000', margin: '0 0 12px' }}>
            <b>Error:</b> <i>{quizError}</i>
          </p>
        )}

        {loadingQuiz && (
          <p><i>Loading exam paper...</i></p>
        )}

        {/* ============================================================
            MODE A: PLAIN-TEXT QUIZ RUNNER & SCORECARD
           ============================================================ */}
        {activeQuiz && !finishedResult && (() => {
          const qs = activeQuiz.questions || [];
          const q = qs[qIndex];
          if (!q) return <p><i>No questions found in this paper.</i></p>;
          const qText = lang === 'hi'
            ? (q.questionHindi || hiCache[q.id]?.q || stripHtml(q.questionEnglish))
            : stripHtml(q.questionEnglish);

          return (
            <div>
              <h2 style={{ fontSize: '19px', margin: '0 0 4px' }}>
                <b>{activeQuiz.title}</b>
              </h2>
              <p style={{ margin: '0 0 10px', fontSize: '14px' }}>
                <b>Question {qIndex + 1} of {qs.length}</b>
                {' · '}
                <i>Answered: {Object.keys(answers).length}/{qs.length}</i>
                {activeQuiz.timeLimitMinutes > 0 && (
                  <>
                    {' · '}
                    <span style={{ fontFamily: '"Courier New", Courier, monospace' }}>
                      <b>Time Left: {formatTimer(secondsLeft)}</b>
                    </span>
                  </>
                )}
                {' · '}
                <a
                  href="#lang"
                  onClick={(e) => { e.preventDefault(); setLang((l) => (l === 'en' ? 'hi' : 'en')); }}
                  style={linkStyle}
                >
                  {lang === 'en' ? 'हिंदी' : 'English'}
                </a>
                {' · '}
                <a
                  href="#submit"
                  onClick={(e) => { e.preventDefault(); handleSubmitRetroExam(); }}
                  style={linkStyle}
                >
                  <b>{submitting ? 'Submitting...' : '[Submit Exam]'}</b>
                </a>
                {' · '}
                <a
                  href="#exit-exam"
                  onClick={async (e) => {
                    e.preventDefault();
                    const ok = await confirmDialog({
                      title: 'Leave Exam',
                      message: 'Leave this exam without submitting?',
                      confirmText: 'Leave Exam',
                      variant: 'danger',
                    });
                    if (ok) setActiveQuiz(null);
                  }}
                  style={linkStyle}
                >
                  [Cancel]
                </a>
              </p>

              <hr style={{ border: 0, borderTop: '1px solid #999999', margin: '0 0 14px' }} />

              <p style={{ margin: '0 0 14px', fontSize: '17px' }}>
                <b>Q{qIndex + 1}.</b> {qText}
              </p>

              <div style={{ margin: '0 0 18px' }}>
                {q.options.map((opt, idx) => {
                  const letter = String.fromCharCode(65 + idx);
                  const chosen = answers[q.id] === opt.id;
                  const optText = lang === 'hi'
                    ? (hiCache[q.id]?.opts?.[opt.id] || stripHtml(opt.text))
                    : stripHtml(opt.text);
                  return (
                    <div key={opt.id} style={{ marginBottom: '8px' }}>
                      <label
                        style={{
                          cursor: 'pointer',
                          backgroundColor: chosen ? '#ffffcc' : 'transparent',
                          padding: '2px 4px',
                        }}
                      >
                        <input
                          type="radio"
                          name={`retro_q_${q.id}`}
                          checked={chosen}
                          onChange={() => setAnswers((prev) => ({ ...prev, [q.id]: opt.id }))}
                          style={{ marginRight: '8px' }}
                        />
                        <b>({letter})</b> {chosen ? <u><b>{optText}</b></u> : optText}
                      </label>
                    </div>
                  );
                })}
              </div>

              <p style={{ margin: '0 0 14px', fontSize: '15px' }}>
                {qIndex > 0 ? (
                  <a href="#prev" onClick={(e) => { e.preventDefault(); setQIndex((i) => Math.max(0, i - 1)); }} style={linkStyle}>
                    <b>← Previous</b>
                  </a>
                ) : (
                  <i style={{ color: '#666666' }}>← Previous</i>
                )}
                {'  |  '}
                {qIndex < qs.length - 1 ? (
                  <a href="#next" onClick={(e) => { e.preventDefault(); setQIndex((i) => Math.min(qs.length - 1, i + 1)); }} style={linkStyle}>
                    <b>Next →</b>
                  </a>
                ) : (
                  <a href="#submit-end" onClick={(e) => { e.preventDefault(); handleSubmitRetroExam(); }} style={linkStyle}>
                    <b>Submit Exam →</b>
                  </a>
                )}
                {'  |  '}
                <a
                  href="#clear"
                  onClick={(e) => {
                    e.preventDefault();
                    setAnswers((prev) => {
                      const next = { ...prev };
                      delete next[q.id];
                      return next;
                    });
                  }}
                  style={linkStyle}
                >
                  Clear Choice
                </a>
              </p>

              <hr style={{ border: 0, borderTop: '1px solid #cccccc', margin: '0 0 10px' }} />

              <p style={{ fontSize: '13.5px', lineHeight: 1.9 }}>
                <b>Jump to Question:</b>{' '}
                {qs.map((item, idx) => {
                  const isCurrent = idx === qIndex;
                  const isAns = Boolean(answers[item.id]);
                  return (
                    <React.Fragment key={item.id}>
                      <a
                        href={`#q${idx + 1}`}
                        onClick={(e) => { e.preventDefault(); setQIndex(idx); }}
                        style={{
                          ...linkStyle,
                          fontFamily: '"Courier New", Courier, monospace',
                          color: isCurrent ? '#000000' : '#0000ee',
                          textDecoration: isCurrent ? 'none' : 'underline',
                        }}
                      >
                        {isCurrent ? <b>[{idx + 1}]</b> : `${idx + 1}${isAns ? '*' : ''}`}
                      </a>{' '}
                    </React.Fragment>
                  );
                })}
              </p>
              <p style={{ fontSize: '12.5px', color: '#444444' }}>
                <i>(* indicates answered question)</i>
              </p>
            </div>
          );
        })()}

        {/* PLAIN-TEXT SCORECARD & ANSWER KEY */}
        {activeQuiz && finishedResult && (
          <div>
            <h2 style={{ fontSize: '19px', margin: '0 0 6px' }}>
              <b><u>Result: {activeQuiz.title}</u></b>
            </h2>
            <p style={{ margin: '0 0 10px' }}>
              <b>Score:</b> {finishedResult.score} / {finishedResult.maxScore} (<b>{finishedResult.percentage}%</b>)
              {' · '}
              <i>Correct: {finishedResult.correctAnswers}</i>
              {' · '}
              <i>Wrong: {finishedResult.wrongAnswers}</i>
              {' · '}
              <i>Skipped: {finishedResult.skippedQuestions}</i>
              {' · '}
              <i>Time: {formatTimer(finishedResult.timeSpentSeconds)}</i>
            </p>
            <p style={{ margin: '0 0 14px' }}>
              <a href="#retake" onClick={(e) => { e.preventDefault(); startRetroQuiz(activeQuiz); }} style={linkStyle}>
                <b>Retake Exam</b>
              </a>
              {'  |  '}
              <a href="#back-exams" onClick={(e) => { e.preventDefault(); setActiveQuiz(null); setFinishedResult(null); }} style={linkStyle}>
                <b>← Back to All Exams</b>
              </a>
            </p>

            {reviewQuestions.length > 0 && (
              <>
                <hr style={{ border: 0, borderTop: '1px solid #999999', margin: '0 0 14px' }} />
                <h3 style={{ fontSize: '16px', margin: '0 0 10px' }}><b><u>Answer Key &amp; Review</u></b></h3>
                <ol style={{ paddingLeft: '22px', margin: 0 }}>
                  {reviewQuestions.map((rq) => {
                    const userOptId = answers[rq.id];
                    const userOpt = rq.options.find((o) => o.id === userOptId);
                    const corrOpt = rq.options.find((o) => o.id === rq.correctOptionId);
                    const isRight = Boolean(userOptId && rq.correctOptionId && userOptId === rq.correctOptionId);
                    return (
                      <li key={rq.id} style={{ marginBottom: '14px' }}>
                        <div><b>{stripHtml(rq.questionEnglish)}</b></div>
                        <div style={{ fontSize: '14.5px' }}>
                          <i>Your Answer:</i>{' '}
                          {userOpt ? (
                            isRight ? <b>{stripHtml(userOpt.text)} (Correct)</b> : <u>{stripHtml(userOpt.text)} (Wrong)</u>
                          ) : (
                            <i>Skipped</i>
                          )}
                          {corrOpt && !isRight && (
                            <>
                              {' · '}
                              <b>Correct: {stripHtml(corrOpt.text)}</b>
                            </>
                          )}
                        </div>
                        {rq.explanationEnglish && (
                          <div style={{ fontSize: '14px', color: '#222222' }}>
                            <i>Explanation: {stripHtml(rq.explanationEnglish)}</i>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </>
            )}
          </div>
        )}

        {/* ============================================================
            MODE B: EXAMS DIRECTORY (PURE LIST + LINKS)
           ============================================================ */}
        {!activeQuiz && section === 'exams' && (
          <div>
            {!currentUser && (
              <p style={{ margin: '0 0 10px', fontSize: '14px' }}>
                <i>Note: </i>
                <a href="#login-note" onClick={(e) => { e.preventDefault(); onRequireAuth(); }} style={linkStyle}>
                  <b>Sign in</b>
                </a>
                <i> is required to start and submit exams.</i>
              </p>
            )}
            <p style={{ margin: '0 0 14px' }}>
              <b>Search Exams:</b>{' '}
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Type exam name or topic..."
                style={{
                  border: '1px solid #000000',
                  padding: '2px 6px',
                  fontFamily: '"Courier New", Courier, monospace',
                  fontSize: '14px',
                  width: '260px',
                  maxWidth: '100%',
                }}
              />
              {search && (
                <>
                  {' '}
                  <a href="#clear-s" onClick={(e) => { e.preventDefault(); setSearch(''); }} style={linkStyle}>
                    clear
                  </a>
                </>
              )}
            </p>

            {groupedQuizzes.length === 0 ? (
              <p><i>No matching exams found.</i></p>
            ) : (
              groupedQuizzes.map(([cat, list]) => (
                <div key={cat} style={{ marginBottom: '20px' }}>
                  <h3 style={{ fontSize: '17px', margin: '0 0 6px' }}>
                    <b><u>{cat}</u></b> <i style={{ fontSize: '14px', fontWeight: 'normal' }}>({list.length})</i>
                  </h3>
                  <ol style={{ paddingLeft: '24px', margin: 0 }}>
                    {list.map((quiz) => {
                      const qCount = quiz.questionCount ?? quiz.questions?.length ?? 0;
                      const dur = !quiz.timeLimitMinutes || quiz.timeLimitMinutes <= 0 ? 'Untimed' : `${quiz.timeLimitMinutes}m`;
                      return (
                        <li key={quiz.id} style={{ marginBottom: '5px' }}>
                          <a
                            href={`#exam-${quiz.id}`}
                            onClick={(e) => { e.preventDefault(); startRetroQuiz(quiz); }}
                            style={linkStyle}
                          >
                            <b>{quiz.title}</b>
                          </a>
                          {' — '}
                          <i style={{ fontSize: '14.5px' }}>{qCount} Qs, {dur}</i>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              ))
            )}
          </div>
        )}

        {/* ============================================================
            MODE C: JOBS DIRECTORY (PURE LIST + PLAIN DETAILS & LINKS)
           ============================================================ */}
        {!activeQuiz && section === 'jobs' && (
          <div>
            {selectedJob ? (() => {
              const jobLinks = [
                selectedJob.applyUrl ? { label: 'Apply Online ↗', href: selectedJob.applyUrl } : null,
                selectedJob.officialPdfUrl ? { label: 'Official Notification PDF ↗', href: selectedJob.officialPdfUrl } : null,
                selectedJob.applicationFormUrl ? { label: 'Application Form ↗', href: selectedJob.applicationFormUrl } : null,
                selectedJob.officialWebsiteUrl ? { label: 'Official Website ↗', href: selectedJob.officialWebsiteUrl } : null,
              ].filter((x): x is { label: string; href: string } => Boolean(x));
              const linkedQuiz = selectedJob.linkedQuizId
                ? quizzes.find((q) => q.id === selectedJob.linkedQuizId)
                : null;

              return (
                <div>
                  <p style={{ margin: '0 0 12px' }}>
                    <a href="#back-jobs" onClick={(e) => { e.preventDefault(); setSelectedJob(null); }} style={linkStyle}>
                      <b>← Back to All LIS Jobs</b>
                    </a>
                  </p>
                  <h2 style={{ fontSize: '19px', margin: '0 0 6px' }}>
                    <b><u>{selectedJob.title}</u></b>
                    {selectedJob.isExpired && <i style={{ fontSize: '14px', color: '#990000' }}> (Closed)</i>}
                  </h2>

                  {jobLinks.length > 0 && (
                    <p style={{ margin: '0 0 12px', fontSize: '15px' }}>
                      <b>Official Links:</b>{' '}
                      {jobLinks.map((lnk, idx) => (
                        <React.Fragment key={lnk.label}>
                          {idx > 0 && '  |  '}
                          <a href={lnk.href} target="_blank" rel="noopener noreferrer" style={linkStyle}>
                            <b>{lnk.label}</b>
                          </a>
                        </React.Fragment>
                      ))}
                      {linkedQuiz && (
                        <>
                          {'  |  '}
                          <a
                            href={`#linked-quiz-${linkedQuiz.id}`}
                            onClick={(e) => { e.preventDefault(); startRetroQuiz(linkedQuiz); }}
                            style={linkStyle}
                          >
                            <b>Practice Linked Mock Test</b>
                          </a>
                        </>
                      )}
                    </p>
                  )}

                  <p style={{ margin: '0 0 12px' }}>
                    {selectedJob.organization && <><b>Organization:</b> {selectedJob.organization}{selectedJob.organizationType ? ` (${selectedJob.organizationType})` : ''}<br /></>}
                    {selectedJob.advtNumber && <><b>Advt. No.:</b> {selectedJob.advtNumber}<br /></>}
                    {selectedJob.vacanciesCount && <><b>Vacancies:</b> {selectedJob.vacanciesCount}<br /></>}
                    {selectedJob.location && <><b>Location:</b> {selectedJob.location}<br /></>}
                    {selectedJob.payScale && <><b>Pay Scale:</b> {selectedJob.payScale}<br /></>}
                    {selectedJob.lastDate && <><b>Last Date:</b> <u>{selectedJob.lastDate}</u><br /></>}
                    {selectedJob.hardCopyLastDate && <><b>Hard Copy Last Date:</b> {selectedJob.hardCopyLastDate}<br /></>}
                    {selectedJob.eventDate && <><b>Event / Exam Date:</b> {selectedJob.eventDate}<br /></>}
                    {selectedJob.ageLimit && <><b>Age Limit:</b> {selectedJob.ageLimit}<br /></>}
                    {selectedJob.qualification && <><b>Qualification:</b> {selectedJob.qualification}<br /></>}
                    {selectedJob.applicationFee && <><b>Application Fee:</b> {selectedJob.applicationFee}<br /></>}
                    {selectedJob.applicationMode && <><b>Mode of Application:</b> {selectedJob.applicationMode}<br /></>}
                    {selectedJob.appointmentPeriod && <><b>Tenure / Period:</b> {selectedJob.appointmentPeriod}<br /></>}
                  </p>

                  {selectedJob.summary && (
                    <p style={{ margin: '0 0 10px' }}>
                      <b>Summary:</b> <i>{stripHtml(selectedJob.summary)}</i>
                    </p>
                  )}
                  {selectedJob.eligibilityDetails && (
                    <p style={{ margin: '0 0 10px' }}>
                      <b>Eligibility Details:</b> {stripHtml(selectedJob.eligibilityDetails)}
                    </p>
                  )}
                  {selectedJob.selectionProcess && (
                    <p style={{ margin: '0 0 10px' }}>
                      <b>Selection Process:</b> {stripHtml(selectedJob.selectionProcess)}
                    </p>
                  )}
                  {selectedJob.howToApply && (
                    <p style={{ margin: '0 0 10px' }}>
                      <b>How to Apply:</b> {stripHtml(selectedJob.howToApply)}
                    </p>
                  )}
                  {selectedJob.requiredDocuments && (
                    <p style={{ margin: '0 0 12px' }}>
                      <b>Required Documents:</b> {stripHtml(selectedJob.requiredDocuments)}
                    </p>
                  )}

                  {jobLinks.length > 0 && (
                    <p style={{ margin: '12px 0 0' }}>
                      {jobLinks.map((lnk, idx) => (
                        <React.Fragment key={`bottom_${lnk.label}`}>
                          {idx > 0 && '  |  '}
                          <a href={lnk.href} target="_blank" rel="noopener noreferrer" style={linkStyle}>
                            <b>{lnk.label}</b>
                          </a>
                        </React.Fragment>
                      ))}
                    </p>
                  )}
                </div>
              );
            })() : (
              <div>
                <h2 style={{ fontSize: '18px', margin: '0 0 8px' }}>
                  <b><u>LIS Jobs &amp; Opportunities</u></b>
                </h2>
                <p style={{ margin: '0 0 12px' }}>
                  <b>Filter Jobs:</b>{' '}
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="IIT, NIT, KVS, Librarian..."
                    style={{
                      border: '1px solid #000000',
                      padding: '2px 6px',
                      fontFamily: '"Courier New", Courier, monospace',
                      fontSize: '14px',
                      width: '240px',
                      maxWidth: '100%',
                    }}
                  />
                </p>
                {jobsLoading ? (
                  <p><i>Loading jobs...</i></p>
                ) : filteredJobs.length === 0 ? (
                  <p><i>No active jobs found.</i></p>
                ) : (
                  <ol style={{ paddingLeft: '24px', margin: 0 }}>
                    {filteredJobs.map((job) => (
                      <li key={job.id} style={{ marginBottom: '8px' }}>
                        <a
                          href={`#job-${job.id}`}
                          onClick={(e) => { e.preventDefault(); setSelectedJob(job); window.scrollTo({ top: 0 }); }}
                          style={linkStyle}
                        >
                          <b>{job.title}</b>
                        </a>
                        {job.organization && <> — <i>{job.organization}</i></>}
                        {job.location && <> ({job.location})</>}
                        {job.payScale && <> · <b>{job.payScale}</b></>}
                        {job.lastDate && <> · <i>Last Date: {job.lastDate}</i></>}
                        {job.applyUrl && (
                          <>
                            {' · '}
                            <a href={job.applyUrl} target="_blank" rel="noopener noreferrer" style={linkStyle}>
                              Apply ↗
                            </a>
                          </>
                        )}
                        {job.officialPdfUrl && (
                          <>
                            {' · '}
                            <a href={job.officialPdfUrl} target="_blank" rel="noopener noreferrer" style={linkStyle}>
                              PDF ↗
                            </a>
                          </>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}
          </div>
        )}

        {/* ============================================================
            MODE D: STUDY RESOURCES (PURE LIST + LINKS)
           ============================================================ */}
        {!activeQuiz && section === 'resources' && (
          <div>
            <h2 style={{ fontSize: '18px', margin: '0 0 10px' }}>
              <b><u>LIS Study Resources &amp; Syllabus</u></b>
            </h2>
            {resourcesLoading ? (
              <p><i>Loading resources...</i></p>
            ) : resources.length === 0 ? (
              <p><i>No resources listed yet.</i></p>
            ) : (
              <ol style={{ paddingLeft: '24px', margin: 0 }}>
                {resources.map((res) => {
                  const linkedQuiz = res.linkedQuizId ? quizzes.find((q) => q.id === res.linkedQuizId) : null;
                  return (
                    <li key={res.id} style={{ marginBottom: '7px' }}>
                      {res.externalUrl ? (
                        <a href={res.externalUrl} target="_blank" rel="noopener noreferrer" style={linkStyle}>
                          <b>{res.title} ↗</b>
                        </a>
                      ) : (
                        <b>{res.title}</b>
                      )}
                      {res.examTag && <> — <i>{res.examTag}</i></>}
                      {res.subtitle && <> ({res.subtitle})</>}
                      {linkedQuiz && (
                        <>
                          {' · '}
                          <a
                            href={`#res-quiz-${linkedQuiz.id}`}
                            onClick={(e) => { e.preventDefault(); startRetroQuiz(linkedQuiz); }}
                            style={linkStyle}
                          >
                            Practice Quiz
                          </a>
                        </>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        )}

        {/* ============================================================
            MODE E: MY SCORES (STRICTLY LOGGED-IN USER'S OWN ATTEMPTS)
           ============================================================ */}
        {!activeQuiz && section === 'scores' && (
          <div>
            {!currentUser?.email ? (
              <p>
                <i>Please </i>
                <a href="#signin-scores" onClick={(e) => { e.preventDefault(); onRequireAuth(); }} style={linkStyle}>
                  <b>Sign In</b>
                </a>
                <i> to view your personal exam attempts and scores.</i>
              </p>
            ) : (
              <>
                <h2 style={{ fontSize: '18px', margin: '0 0 10px' }}>
                  <b><u>My Exam Attempts ({myAttempts.length})</u></b>
                </h2>
                {myAttempts.length === 0 ? (
                  <p><i>No completed exams yet. Open the Exams tab to start practicing.</i></p>
                ) : (
                  <ol style={{ paddingLeft: '24px', margin: 0 }}>
                    {myAttempts.slice(0, 50).map((att) => {
                      const matchQuiz = quizzes.find((q) => q.id === att.quizId);
                      return (
                        <li key={att.id} style={{ marginBottom: '6px' }}>
                          <b>{att.quizTitle}</b> — <b>{att.percentage}%</b>{' '}
                          <i>({att.score}/{att.maxScore} · {new Date(att.attemptedAt).toLocaleDateString('en-IN')})</i>
                          {matchQuiz && (
                            <>
                              {' — '}
                              <a
                                href={`#retake-${matchQuiz.id}`}
                                onClick={(e) => { e.preventDefault(); startRetroQuiz(matchQuiz); }}
                                style={linkStyle}
                              >
                                Retake
                              </a>
                            </>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}
              </>
            )}
          </div>
        )}

        <hr style={{ border: 0, borderTop: '1px solid #cccccc', margin: '28px 0 10px' }} />
        <p style={{ fontSize: '13px', color: '#444444', margin: 0 }}>
          <i>Evalnium Assessment Portal · Plain Text · No-AI Mode · </i>
          <a href="#normal" onClick={(e) => { e.preventDefault(); setEvalniumTheme('light'); }} style={linkStyle}>
            Switch to Standard View
          </a>
        </p>
      </div>
    </div>
  );
};
