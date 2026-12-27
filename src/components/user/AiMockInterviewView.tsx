import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Volume2,
  Send,
  CheckCircle2,
  Award,
  ChevronRight,
  RotateCcw,
  Clock,
  Lightbulb,
  BookOpen,
  AlertCircle,
  Copy,
  Check,
  Trash2,
  Lock,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { AiDisclaimerNote } from './AiHelpers';
import { CardListSkeleton } from '../common/Skeletons';

const getApiBase = () => (typeof window !== 'undefined' ? '/api' : 'http://localhost:5050/api');

interface MockInterviewQuestion {
  index: number;
  question: string;
  focusArea: string;
  userAnswer: string;
  score: number | null;
  verdict: string | null;
  modelAnswer: string;
  tips: string[];
}

interface MockInterviewSession {
  id: number;
  targetPost: string;
  interviewMode: string;
  language: 'en' | 'hi';
  profile: { qualification?: string; experience?: string };
  questions: MockInterviewQuestion[];
  totalScore: number;
  maxScore: number;
  status: 'in_progress' | 'completed';
  summary?: {
    percentage: number;
    readiness: string;
    strongAreas: string[];
    weakAreas: string[];
  } | null;
  model?: string;
  createdAt: string;
}

const TARGET_POSTS = [
  'IIT / NIT Assistant Librarian',
  'AIIMS / Medical Institution Librarian',
  'KVS / NVS / EMRS School Librarian',
  'Library Trainee / Apprentice (IIT / NIT / IIM)',
  'Central / State University Professional Assistant',
  'DSSSB / State Public Librarian',
];

const INTERVIEW_MODES = [
  'Mixed Technical + Viva Panel',
  'Koha, MARC21, DSpace & Library Automation',
  'DDC / UDC / CC Classification & Cataloguing',
  'User Services, E-Resources & NEP 2020',
];

const LIS_AUTOMATION_SKILLS = ['Koha', 'DSpace', 'MARC 21', 'RFID', 'PGDLAN', 'SOUL'];

interface LiveJobOption {
  id: string;
  title: string;
  organization: string;
  category: string;
  payScale: string;
}

interface MockInterviewConfig {
  enabled: boolean;
  dailyLimit: number;
  usedToday: number;
  remainingToday: number;
  questionCount: number;
  minExamsRequired?: number;
  completedExams?: number;
  unlocked?: boolean;
  allowReEval?: boolean;
  webSearchEnabled: boolean;
  topWeakSubtopics?: string[];
  isAdminBypass: boolean;
}

export const AiMockInterviewView: React.FC<{ initialTargetPost?: string | null }> = ({ initialTargetPost }) => {
  const { currentUser } = useAuth();
  const [targetPost, setTargetPost] = useState(initialTargetPost || TARGET_POSTS[0]);
  const [selectedJobId, setSelectedJobId] = useState<string>('');
  const [isCustomPost, setIsCustomPost] = useState(false);
  const [customPostInput, setCustomPostInput] = useState('');
  const [interviewMode, setInterviewMode] = useState(INTERVIEW_MODES[0]);
  const [isCustomMode, setIsCustomMode] = useState(false);
  const [customModeInput, setCustomModeInput] = useState('');
  const [qualification, setQualification] = useState('MLIS + UGC NET');
  const [isCustomQual, setIsCustomQual] = useState(false);
  const [customQualInput, setCustomQualInput] = useState('');
  const [experience, setExperience] = useState('Fresher / 0-1 yr');
  const [isCustomExp, setIsCustomExp] = useState(false);
  const [customExpInput, setCustomExpInput] = useState('');
  const [skills, setSkills] = useState<string[]>(['Koha', 'MARC 21']);
  const [extraSkills, setExtraSkills] = useState<string>('');
  const [panelStrictness, setPanelStrictness] = useState<'supportive' | 'standard' | 'strict'>('standard');
  const [includeWeakSubtopics, setIncludeWeakSubtopics] = useState<boolean>(true);
  const [language, setLanguage] = useState<'en' | 'hi'>('en');
  const [showBoardSettings, setShowBoardSettings] = useState<boolean>(false);

  const [isListening, setIsListening] = useState<boolean>(false);
  const [qSeconds, setQSeconds] = useState<number>(0);
  const [copiedTranscript, setCopiedTranscript] = useState<boolean>(false);
  const recognitionRef = useRef<any>(null);

  const [liveJobs, setLiveJobs] = useState<LiveJobOption[]>([]);
  const [miConfig, setMiConfig] = useState<MockInterviewConfig | null>(null);

  useEffect(() => {
    if (initialTargetPost && initialTargetPost.trim()) {
      setTargetPost(initialTargetPost.trim());
      setIsCustomPost(false);
      setActiveSession(null);
    }
  }, [initialTargetPost]);

  const [sessions, setSessions] = useState<MockInterviewSession[]>([]);
  const [activeSession, setActiveSession] = useState<MockInterviewSession | null>(null);
  const [activeQIdx, setActiveQIdx] = useState(0);
  const [answerInput, setAnswerInput] = useState('');

  const [loadingHistory, setLoadingHistory] = useState(true);
  const [starting, setStarting] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!currentUser?.email) return;
    let active = true;
    setLoadingHistory(true);
    Promise.all([
      fetch(`${getApiBase()}/ai/mock-interview`, { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)),
      fetch(`${getApiBase()}/ai/career-profile`, { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([d, profData]) => {
        if (!active) return;
        if (Array.isArray(d?.sessions)) setSessions(d.sessions);
        if (Array.isArray(d?.liveJobs)) setLiveJobs(d.liveJobs);
        if (d?.config) setMiConfig(d.config);
        if (profData?.profile) {
          if (Array.isArray(profData.profile.skills)) setSkills(profData.profile.skills);
          if (typeof profData.profile.customNote === 'string') setExtraSkills(profData.profile.customNote);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingHistory(false);
      });
    return () => { active = false; };
  }, [currentUser?.email]);

  const toggleSkill = (sk: string) => {
    setSkills((prev) => (prev.includes(sk) ? prev.filter((x) => x !== sk) : [...prev, sk]));
  };

  const handleStartInterview = async () => {
    const resolvedPost = isCustomPost ? customPostInput.trim() : targetPost;
    const resolvedMode = isCustomMode ? (customModeInput.trim() || INTERVIEW_MODES[0]) : interviewMode;
    const resolvedQual = isCustomQual ? (customQualInput.trim() || 'MLIS') : qualification;
    const resolvedExp = isCustomExp ? (customExpInput.trim() || 'Fresher') : experience;
    if (!resolvedPost || resolvedPost.length < 3) {
      setError('Please enter your target post name (e.g. ISRO Library Assistant).');
      return;
    }
    setStarting(true);
    setError(null);
    try {
      const res = await fetch(`${getApiBase()}/ai/mock-interview/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          jobId: selectedJobId || undefined,
          targetPost: resolvedPost,
          interviewMode: resolvedMode,
          qualification: resolvedQual,
          experience: resolvedExp,
          skills,
          extraSkills,
          panelStrictness,
          includeWeakSubtopics,
          language,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not start mock interview.');
      const sess: MockInterviewSession = json.session;
      setActiveSession(sess);
      setSessions((prev) => [sess, ...prev.filter((s) => s.id !== sess.id)]);
      setMiConfig((prev) =>
        prev && !prev.isAdminBypass
          ? { ...prev, usedToday: prev.usedToday + 1, remainingToday: Math.max(0, prev.remainingToday - 1) }
          : prev
      );
      setActiveQIdx(0);
      setAnswerInput('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to start mock interview.');
    } finally {
      setStarting(false);
    }
  };

  const handleEvaluateAnswer = async () => {
    if (!activeSession || answerInput.trim().length < 3) return;
    setEvaluating(true);
    setError(null);
    try {
      const res = await fetch(`${getApiBase()}/ai/mock-interview/evaluate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          sessionId: activeSession.id,
          questionIndex: activeQIdx,
          answer: answerInput.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not evaluate answer.');
      const updated: MockInterviewSession = json.session;
      setActiveSession(updated);
      setSessions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to evaluate answer.');
    } finally {
      setEvaluating(false);
    }
  };

  const openSession = (sess: MockInterviewSession) => {
    setActiveSession(sess);
    const firstUnanswered = sess.questions.findIndex((q) => typeof q.score !== 'number');
    const idx = firstUnanswered >= 0 ? firstUnanswered : 0;
    setActiveQIdx(idx);
    setAnswerInput(sess.questions[idx]?.userAnswer || '');
    setError(null);
  };

  const selectQuestion = (idx: number) => {
    if (!activeSession) return;
    setActiveQIdx(idx);
    setAnswerInput(activeSession.questions[idx]?.userAnswer || '');
    setError(null);
  };

  const currentQ = activeSession?.questions[activeQIdx] || null;
  const isCurrentEvaluated = typeof currentQ?.score === 'number';
  const isLocked = Boolean(miConfig && miConfig.unlocked === false);
  const canReEval = Boolean(miConfig?.allowReEval);

  useEffect(() => {
    setQSeconds(0);
    if (!activeSession || !currentQ || isCurrentEvaluated) return;
    const id = window.setInterval(() => setQSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [activeSession?.id, activeQIdx, isCurrentEvaluated]);

  useEffect(() => {
    return () => {
      try { recognitionRef.current?.stop(); } catch {}
      try { window.speechSynthesis?.cancel(); } catch {}
    };
  }, [activeQIdx, activeSession?.id]);

  const handleToggleVoiceDictation = () => {
    if (isListening) {
      try { recognitionRef.current?.stop(); } catch {}
      setIsListening(false);
      return;
    }
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setError('Voice dictation is not supported in this browser. Please type your answer or use Chrome/Edge.');
      return;
    }
    setError(null);
    const rec = new SpeechRec();
    rec.lang = activeSession?.language === 'hi' ? 'hi-IN' : 'en-IN';
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (evt: any) => {
      let chunk = '';
      for (let i = evt.resultIndex; i < evt.results.length; i++) {
        if (evt.results[i].isFinal) chunk += evt.results[i][0].transcript + ' ';
      }
      if (chunk.trim()) {
        setAnswerInput((prev) => (prev ? `${prev.trim()} ${chunk.trim()}` : chunk.trim()));
      }
    };
    rec.onerror = () => setIsListening(false);
    rec.onend = () => setIsListening(false);
    recognitionRef.current = rec;
    try {
      rec.start();
      setIsListening(true);
    } catch {
      setIsListening(false);
    }
  };

  const handleSpeakQuestion = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = activeSession?.language === 'hi' ? 'hi-IN' : 'en-IN';
      u.rate = 0.98;
      window.speechSynthesis.speak(u);
    } catch {}
  };

  const handleCopyTranscript = async () => {
    if (!activeSession) return;
    const lines = [
      `Evalnium LIS Mock Interview Transcript — ${activeSession.targetPost}`,
      `Score: ${activeSession.totalScore}/${activeSession.maxScore} (${activeSession.summary?.percentage ?? Math.round((activeSession.totalScore / Math.max(1, activeSession.maxScore)) * 100)}%)`,
      '',
      ...activeSession.questions.flatMap((q, i) => [
        `Q${i + 1} [${q.focusArea}]: ${q.question}`,
        `Your Answer: ${q.userAnswer || '(Not answered)'}`,
        typeof q.score === 'number' ? `Score: ${q.score}/10 (${q.verdict || ''})` : '',
        q.modelAnswer ? `Model Answer: ${q.modelAnswer}` : '',
        q.tips?.length ? `Tips: ${q.tips.join(' | ')}` : '',
        '',
      ]),
    ].filter((l) => l !== undefined).join('\n');
    try {
      await navigator.clipboard.writeText(lines);
      setCopiedTranscript(true);
      setTimeout(() => setCopiedTranscript(false), 2000);
    } catch {}
  };

  const handleDeleteSession = async (e: React.MouseEvent, sessionId: number) => {
    e.stopPropagation();
    setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    if (activeSession?.id === sessionId) setActiveSession(null);
    fetch(`${getApiBase()}/ai/mock-interview/${sessionId}`, { method: 'DELETE', credentials: 'include' }).catch(() => {});
  };

  const fmtTimer = (secs: number) => `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;

  const getScoreBadgeClass = (score: number) => {
    if (score >= 8) return 'bg-emerald-50 border-emerald-200 text-emerald-800';
    if (score >= 6) return 'bg-blue-50 border-blue-200 text-blue-800';
    if (score >= 4) return 'bg-amber-50 border-amber-200 text-amber-800';
    return 'bg-rose-50 border-rose-200 text-rose-800';
  };

  return (
    <div className="space-y-6">
      {/* Header & Session Setup */}
      <div className="portal-card p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-blue-600 inline-flex items-center gap-1.5">
              <Mic className="w-3.5 h-3.5" /> LIS Selection Board Simulator
            </span>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 mt-0.5 flex flex-wrap items-center gap-2">
              <span>AI Mock Interview &amp; Viva Panel</span>
              {miConfig && (
                <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-mono font-semibold text-slate-700">
                  {miConfig.isAdminBypass ? 'Admin ∞' : `${miConfig.remainingToday}/${miConfig.dailyLimit} left today`}
                </span>
              )}
              {miConfig?.webSearchEnabled && (
                <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[10.5px] font-semibold text-emerald-700">
                  Live Web Grounded
                </span>
              )}
            </h2>
            <p className="hidden sm:block text-xs text-slate-500 mt-1">
              Practice a {miConfig?.questionCount || 5}-question sequential viva for live Evalnium LIS jobs or IIT, NIT, AIIMS, KVS &amp; Trainee interviews with instant /10 scoring and model answers.
            </p>
          </div>
          {activeSession && (
            <button
              type="button"
              onClick={() => { setActiveSession(null); setError(null); }}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>New Interview Setup</span>
            </button>
          )}
        </div>

        {!activeSession && (
          <div className="space-y-3.5">
            {/* Primary Row: Target Post + Start Interview CTA */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end text-xs">
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Target Post / Selection Board</label>
                <select
                  value={isCustomPost ? '__custom__' : selectedJobId ? `job:${selectedJobId}` : targetPost}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '__custom__') {
                      setIsCustomPost(true);
                      setSelectedJobId('');
                    } else if (val.startsWith('job:')) {
                      const jId = val.slice(4);
                      const found = liveJobs.find((j) => j.id === jId);
                      setIsCustomPost(false);
                      setSelectedJobId(jId);
                      if (found) {
                        setTargetPost(found.organization ? `${found.title} at ${found.organization}` : found.title);
                      }
                    } else {
                      setIsCustomPost(false);
                      setSelectedJobId('');
                      setTargetPost(val);
                    }
                  }}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-[13px] sm:text-xs text-slate-900 font-medium"
                >
                  {initialTargetPost && !TARGET_POSTS.includes(initialTargetPost) && !selectedJobId && (
                    <option value={initialTargetPost}>{initialTargetPost}</option>
                  )}
                  {liveJobs.length > 0 && (
                    <optgroup label="Live Openings on Evalnium Jobs">
                      {liveJobs.map((j) => (
                        <option key={j.id} value={`job:${j.id}`}>
                          {j.title}{j.organization ? ` — ${j.organization}` : ''}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label="Standard LIS Selection Boards">
                    {TARGET_POSTS.map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </optgroup>
                  <option value="__custom__">Other / Custom Post...</option>
                </select>
                {isCustomPost && (
                  <input
                    type="text"
                    value={customPostInput}
                    onChange={(e) => setCustomPostInput(e.target.value)}
                    placeholder="e.g. ISRO Library Assistant, DRDO STA-B LIS..."
                    className="mt-1.5 w-full px-3 py-2 rounded-lg bg-white border border-blue-300 text-[13px] sm:text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                )}
              </div>

              <div>
                <button
                  type="button"
                  onClick={handleStartInterview}
                  disabled={starting || isLocked || (miConfig ? !miConfig.enabled || (!miConfig.isAdminBypass && miConfig.remainingToday <= 0) : false)}
                  className="w-full px-4 py-2.5 sm:py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer transition-colors"
                >
                  {starting ? <RotateCcw className="w-3.5 h-3.5 animate-spin" /> : <Mic className="w-3.5 h-3.5" />}
                  <span>{starting ? 'Convening Panel...' : `Start ${miConfig?.questionCount || 5}-Q Interview`}</span>
                </button>
              </div>
            </div>

            {/* Progressive Disclosure Summary Strip */}
            <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-slate-700 min-w-0">
                <span className="font-semibold text-slate-900">{isCustomQual && customQualInput ? customQualInput : qualification}</span>
                <span className="text-slate-300">·</span>
                <span>{isCustomExp && customExpInput ? customExpInput : experience}</span>
                <span className="text-slate-300">·</span>
                <span className="capitalize">{panelStrictness} Board</span>
                <span className="text-slate-300">·</span>
                <span className="font-semibold text-blue-700">{language === 'hi' ? 'हिन्दी' : 'English'}</span>
              </div>
              <button
                type="button"
                onClick={() => setShowBoardSettings((v) => !v)}
                className="text-xs font-semibold text-blue-700 hover:text-blue-800 cursor-pointer shrink-0"
              >
                {showBoardSettings ? 'Hide Board Settings ▴' : 'Customize Board & Skills ▾'}
              </button>
            </div>

            {showBoardSettings && (
            <div className="space-y-3 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Panel Focus</label>
                <select
                  value={isCustomMode ? '__custom__' : interviewMode}
                  onChange={(e) => {
                    if (e.target.value === '__custom__') setIsCustomMode(true);
                    else { setIsCustomMode(false); setInterviewMode(e.target.value); }
                  }}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-[13px] sm:text-xs text-slate-900"
                >
                  {INTERVIEW_MODES.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                  <option value="__custom__">Other / Custom Focus...</option>
                </select>
                {isCustomMode && (
                  <input
                    type="text"
                    value={customModeInput}
                    onChange={(e) => setCustomModeInput(e.target.value)}
                    placeholder="e.g. Practical DDC 23rd Ed + MARC21"
                    className="mt-1.5 w-full px-3 py-2 rounded-lg bg-white border border-blue-300 text-[13px] sm:text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Your Qualification</label>
                <select
                  value={isCustomQual ? '__custom__' : qualification}
                  onChange={(e) => {
                    if (e.target.value === '__custom__') setIsCustomQual(true);
                    else { setIsCustomQual(false); setQualification(e.target.value); }
                  }}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-[13px] sm:text-xs text-slate-900"
                >
                  <option value="MLIS + UGC NET">MLIS + UGC NET</option>
                  <option value="MLIS">MLIS</option>
                  <option value="BLIS">BLIS</option>
                  <option value="DLIS">DLIS / CLIS</option>
                  <option value="PhD in LIS">PhD in LIS</option>
                  <option value="__custom__">Other / Custom Qualification...</option>
                </select>
                {isCustomQual && (
                  <input
                    type="text"
                    value={customQualInput}
                    onChange={(e) => setCustomQualInput(e.target.value)}
                    placeholder="e.g. BLIS + PGDLAN, MLIS Final Sem..."
                    className="mt-1.5 w-full px-3 py-2 rounded-lg bg-white border border-blue-300 text-[13px] sm:text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Experience Level</label>
                <select
                  value={isCustomExp ? '__custom__' : experience}
                  onChange={(e) => {
                    if (e.target.value === '__custom__') setIsCustomExp(true);
                    else { setIsCustomExp(false); setExperience(e.target.value); }
                  }}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-[13px] sm:text-xs text-slate-900"
                >
                  <option value="Fresher / 0-1 yr">Fresher / Trainee (0–1 yr)</option>
                  <option value="1-3 years">1–3 Years</option>
                  <option value="3-5 years">3–5 Years</option>
                  <option value="5+ years">5+ Years</option>
                  <option value="__custom__">Other / Custom Experience...</option>
                </select>
                {isCustomExp && (
                  <input
                    type="text"
                    value={customExpInput}
                    onChange={(e) => setCustomExpInput(e.target.value)}
                    placeholder="e.g. 6m IIT Trainee, 2y Contractual..."
                    className="mt-1.5 w-full px-3 py-2 rounded-lg bg-white border border-blue-300 text-[13px] sm:text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Panel Style</label>
                <select
                  value={panelStrictness}
                  onChange={(e) => setPanelStrictness(e.target.value as 'supportive' | 'standard' | 'strict')}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-[13px] sm:text-xs text-slate-800 font-medium"
                >
                  <option value="standard">Standard Govt Board</option>
                  <option value="supportive">Supportive / Trainee Friendly</option>
                  <option value="strict">Strict IIT / NIT Professor Panel</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Interview Language</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setLanguage('en')}
                    className={`px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                      language === 'en'
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    English
                  </button>
                  <button
                    type="button"
                    onClick={() => setLanguage('hi')}
                    className={`px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                      language === 'hi'
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    हिन्दी (Hindi)
                  </button>
                </div>
              </div>
            </div>

            {/* Synced LIS Automation Skills + Extra Skills for Resume-Based Viva Cross-Questions */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-2 border-t border-slate-100 text-xs">
              <div className="space-y-1.5">
                <span className="block font-semibold text-slate-700">Your LIS Automation Skills (Panel will cross-question these)</span>
                <div className="flex flex-wrap gap-1.5">
                  {LIS_AUTOMATION_SKILLS.map((sk) => {
                    const active = skills.includes(sk);
                    return (
                      <button
                        key={sk}
                        type="button"
                        onClick={() => toggleSkill(sk)}
                        className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-blue-50 border-blue-300 text-blue-800'
                            : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {active ? '✓ ' : '+ '}{sk}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-700">Extra Skills / Resume Highlights (Optional)</label>
                <input
                  type="text"
                  value={extraSkills}
                  onChange={(e) => setExtraSkills(e.target.value)}
                  maxLength={300}
                  placeholder="e.g. EPrints, Greenstone, BibTeX, Python, 6m IIT Library Trainee..."
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-[13px] sm:text-xs text-slate-900 focus:bg-white focus:outline-none focus:border-blue-600"
                />
              </div>
            </div>
            </div>
            )}

            {isLocked && miConfig && (
              <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  Complete at least <strong>{miConfig.minExamsRequired}</strong> mock tests to unlock AI Mock Interview ({miConfig.completedExams || 0}/{miConfig.minExamsRequired} completed).
                </span>
              </div>
            )}

            {(miConfig?.topWeakSubtopics?.length || 0) > 0 && (
              <label className="flex flex-wrap items-center gap-2 text-xs text-slate-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={includeWeakSubtopics}
                  onChange={(e) => setIncludeWeakSubtopics(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                <span className="font-semibold">Include cross-questions from my weak LIS subtopics</span>
                <span className="text-[11px] text-slate-500">
                  ({miConfig!.topWeakSubtopics!.slice(0, 3).join(', ')})
                </span>
              </label>
            )}

            {error && (
              <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs font-medium text-rose-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
          </div>
        )}

        {/* Active Interview Session */}
        {activeSession && currentQ && (
          <div className="space-y-5">
            {/* Completed Viva Summary Banner */}
            {activeSession.status === 'completed' && activeSession.summary && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                    <Award className="w-4 h-4" /> Viva Session Complete
                  </div>
                  <h3 className="text-base font-bold text-slate-900">
                    {activeSession.summary.readiness} — {activeSession.totalScore} / {activeSession.maxScore} ({activeSession.summary.percentage}%)
                  </h3>
                  {activeSession.summary.weakAreas.length > 0 && (
                    <p className="text-xs text-slate-600">
                      Polish before final board: <strong>{activeSession.summary.weakAreas.join(', ')}</strong>
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleCopyTranscript}
                    className="px-3 py-2 rounded-lg bg-white hover:bg-slate-50 border border-emerald-300 text-emerald-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedTranscript ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedTranscript ? 'Copied Q&A' : 'Copy Transcript'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setActiveSession(null); setError(null); }}
                    className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold cursor-pointer"
                  >
                    Start Another Viva
                  </button>
                </div>
              </div>
            )}

            {/* Question Stepper */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {activeSession.questions.map((q, idx) => {
                  const answered = typeof q.score === 'number';
                  const isCurrent = idx === activeQIdx;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => selectQuestion(idx)}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                        isCurrent
                          ? 'bg-blue-700 text-white border-blue-700'
                          : answered
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <span>Q{idx + 1}</span>
                      {answered && <span className="font-mono text-[11px] opacity-90">({q.score}/10)</span>}
                    </button>
                  );
                })}
              </div>
              <div className="text-xs font-mono text-slate-600">
                Total: <strong className="text-slate-900">{activeSession.totalScore}/{activeSession.maxScore}</strong>
              </div>
            </div>

            {/* Active Question Card */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="px-2.5 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-blue-700 text-[11px] font-bold uppercase tracking-wider">
                  {currentQ.focusArea}
                </span>
                <div className="flex items-center gap-2">
                  {!isCurrentEvaluated && (
                    <span className="px-2 py-0.5 rounded bg-white border border-slate-200 font-mono text-[11px] text-slate-600 inline-flex items-center gap-1">
                      <Clock className="w-3 h-3 text-slate-400" />
                      {fmtTimer(qSeconds)}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => handleSpeakQuestion(currentQ.question)}
                    className="px-2 py-0.5 rounded bg-white hover:bg-blue-50 border border-slate-200 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                    title="Listen to the panel question"
                  >
                    <Volume2 className="w-3 h-3 text-blue-600" />
                    <span>Listen</span>
                  </button>
                  <span className="text-[11px] font-mono text-slate-500">
                    Q{activeQIdx + 1}/{activeSession.questions.length}
                  </span>
                </div>
              </div>
              <p className="text-sm sm:text-base font-bold text-slate-900 leading-relaxed">
                {currentQ.question}
              </p>
            </div>

            {/* Answer Box with Voice Dictation */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Your Viva Response
                </label>
                {(!isCurrentEvaluated || canReEval) && (
                  <button
                    type="button"
                    onClick={handleToggleVoiceDictation}
                    className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      isListening
                        ? 'bg-rose-600 border-rose-600 text-white animate-pulse'
                        : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'
                    }`}
                  >
                    {isListening ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3 text-blue-600" />}
                    <span>{isListening ? 'Stop Speaking' : 'Speak Answer'}</span>
                  </button>
                )}
              </div>
              <textarea
                rows={4}
                value={answerInput}
                onChange={(e) => setAnswerInput(e.target.value)}
                disabled={evaluating || (isCurrentEvaluated && !canReEval)}
                placeholder="Type or click 'Speak Answer' to respond as you would in an oral viva panel (3–6 sentences)..."
                className="w-full p-3.5 rounded-xl bg-white border border-slate-200 text-base sm:text-sm text-slate-900 focus:outline-none focus:border-blue-600 resize-y disabled:opacity-75"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500">
                  Tip: Mention concrete LIS standards, tools (Koha, MARC21, DDC/UDC, DSpace), or real workflows for higher scores.
                </span>
                {(!isCurrentEvaluated || canReEval) ? (
                  <button
                    type="button"
                    onClick={handleEvaluateAnswer}
                    disabled={evaluating || answerInput.trim().length < 3}
                    className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{evaluating ? 'Panel Evaluating...' : isCurrentEvaluated ? 'Re-Evaluate Answer' : 'Submit Answer'}</span>
                  </button>
                ) : (
                  <span className="text-[11px] font-semibold text-emerald-700">Answer Evaluated ✓</span>
                )}
              </div>
            </div>

            {error && (
              <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs font-medium text-rose-700">
                {error}
              </div>
            )}

            {/* Instant Panel Evaluation */}
            {isCurrentEvaluated && (
              <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2.5">
                    <span className={`px-3 py-1 rounded-lg border text-sm font-bold font-mono ${getScoreBadgeClass(currentQ.score || 0)}`}>
                      {currentQ.score} / 10
                    </span>
                    <span className="text-xs font-bold text-slate-800">{currentQ.verdict}</span>
                  </div>
                  {activeQIdx < activeSession.questions.length - 1 && (
                    <button
                      type="button"
                      onClick={() => selectQuestion(activeQIdx + 1)}
                      className="px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>Next Question (Q{activeQIdx + 2})</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {currentQ.modelAnswer && (
                  <div className="space-y-1">
                    <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5 text-blue-600" />
                      <span>Panel-Grade Model Answer</span>
                    </div>
                    <p className="text-xs sm:text-[13px] text-slate-700 leading-relaxed bg-slate-50 border border-slate-200/80 rounded-lg p-3">
                      {currentQ.modelAnswer}
                    </p>
                  </div>
                )}

                {currentQ.tips.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Lightbulb className="w-3.5 h-3.5 text-amber-600" />
                      <span>Improvement Tips for the Board</span>
                    </div>
                    <ul className="space-y-1 text-xs text-slate-700">
                      {currentQ.tips.map((tip, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                          <span>{tip}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <AiDisclaimerNote variant="recruitment" />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Past Mock Interview Sessions */}
      {loadingHistory && (
        <CardListSkeleton count={2} compact />
      )}
      {!loadingHistory && sessions.length > 0 && (
        <div className="portal-card p-5 space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Your Past Mock Interviews ({sessions.length})
          </h3>
          <div className="divide-y divide-slate-100">
            {sessions.map((s) => {
              const answered = s.questions.filter((q) => typeof q.score === 'number').length;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => openSession(s)}
                  className="w-full py-2.5 px-2 -mx-2 rounded-lg hover:bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 truncate">{s.targetPost}</div>
                    <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                      <span>{s.interviewMode}</span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {new Date(s.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold font-mono border ${
                      s.status === 'completed'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}>
                      {s.status === 'completed' ? `${s.totalScore}/${s.maxScore}` : `${answered}/${s.questions.length} Qs`}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => handleDeleteSession(e, s.id)}
                      title="Delete session"
                      className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                    <ChevronRight className="w-4 h-4 text-slate-400" />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
