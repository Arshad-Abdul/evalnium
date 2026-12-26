import React, { useEffect, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  BookOpen,
  Target,
  Clock,
  AlertTriangle,
  Compass,
  Send,
  ExternalLink,
  MessageSquare,
  Mic,
  Copy,
  Check,
  Trash2,
  Lock,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { AiDisclaimerNote } from './AiHelpers';

type LiveJobRecommendation = string | { title: string; slug?: string; organization?: string };

interface LiveJobOption {
  id: string;
  slug: string;
  title: string;
  organization: string;
  category: string;
  payScale: string;
  lastDate: string;
}

interface CareerQuotaMeta {
  enabled: boolean;
  dailyLimit: number;
  usedToday: number;
  remainingToday: number;
  followupLimitPerSession: number;
  minExamsRequired: number;
  completedExams: number;
  unlocked: boolean;
  isAdminBypass: boolean;
}

interface CareerSessionRecord {
  id: number;
  profile: {
    degree?: string;
    marksDivision?: string;
    age?: string;
    category?: string;
    hasNet?: boolean;
    hasPhd?: boolean;
    phdStatus?: 'none' | 'pursuing' | 'completed';
    experienceYears?: string;
    preferredSector?: string;
    targetLocation?: string;
    skills?: string[];
    targetJobId?: string;
    language?: string;
  };
  question: string;
  response: {
    headline?: string;
    detailedAdvice?: string;
    recommendedExams?: string[];
    skillRoadmap?: string[];
    actionSteps?: string[];
    completedSteps?: number[];
    targetJob?: { id: string; slug: string; title: string; organization: string } | null;
    matchingLiveJobs?: LiveJobRecommendation[];
    examContext?: {
      attemptsCount?: number;
      avgScorePct?: number;
      strongSubjects?: Array<{ subject: string; avgPct: number }>;
      weakSubjects?: Array<{ subject: string; avgPct: number }>;
      topStrongSubtopics?: Array<{ subtopic: string; accuracyPct: number }>;
      topWeakSubtopics?: Array<{ subtopic: string; wrongCount: number }>;
    };
  };
  followups?: Array<{ question: string; answer: string; createdAt: string }>;
  model?: string;
  createdAt: string;
}

const LIS_SKILLS = ['Koha', 'DSpace', 'MARC 21', 'RFID', 'PGDLAN', 'SOUL'];

const SAMPLE_PROMPTS = [
  {
    title: 'IIT/NIT Trainee vs UGC NET JRF',
    prompt: 'After MLIS, should I target IIT/NIT Library Trainee first or prepare full-time for UGC NET JRF?',
  },
  {
    title: '90-Day KVS / NVS / DSSSB Plan',
    prompt: 'Give me a 90-day career & skill roadmap to crack KVS / NVS / DSSSB Librarian recruitment.',
  },
  {
    title: 'Top Skills for IIT / Univ Interviews',
    prompt: 'Which practical skills (Koha, DSpace, MARC 21, AI tools) matter most for IIT & Central University interviews?',
  },
  {
    title: 'BLIS + Experience Permanent Roles',
    prompt: 'I have BLIS and 1 year experience — what permanent govt & contractual LIS roles can I realistically target?',
  },
];

export const AiCareerCounselorView: React.FC<{
  onOpenJob?: (slug: string) => void;
  onPracticeMockInterview?: (postLabel: string) => void;
}> = ({ onOpenJob, onPracticeMockInterview }) => {
  const { currentUser } = useAuth();
  const [degree, setDegree] = useState('MLIS');
  const [isCustomDegree, setIsCustomDegree] = useState(false);
  const [customDegreeInput, setCustomDegreeInput] = useState('');
  const [marksDivision, setMarksDivision] = useState('60%+ (First Class)');
  const [age, setAge] = useState('26');
  const [category, setCategory] = useState('UR');
  const [hasNet, setHasNet] = useState(false);
  const [phdStatus, setPhdStatus] = useState<'none' | 'pursuing' | 'completed'>('none');
  const [experienceYears, setExperienceYears] = useState('Fresher (0 yr)');
  const [isCustomExp, setIsCustomExp] = useState(false);
  const [customExpInput, setCustomExpInput] = useState('');
  const [preferredSector, setPreferredSector] = useState('IIT / NIT / Central University');
  const [isCustomSector, setIsCustomSector] = useState(false);
  const [customSectorInput, setCustomSectorInput] = useState('');
  const [targetLocation, setTargetLocation] = useState('All India');
  const [skills, setSkills] = useState<string[]>(['Koha', 'MARC 21']);
  const [targetJobId, setTargetJobId] = useState<string>('');
  const [language, setLanguage] = useState<'en' | 'hi'>('en');
  const [question, setQuestion] = useState('');
  const [showProfileForm, setShowProfileForm] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sessions, setSessions] = useState<CareerSessionRecord[]>([]);
  const [liveJobs, setLiveJobs] = useState<LiveJobOption[]>([]);
  const [quota, setQuota] = useState<CareerQuotaMeta | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<number | null>(null);
  const [copiedReportId, setCopiedReportId] = useState<number | null>(null);

  const [followupInput, setFollowupInput] = useState('');
  const [sendingFollowup, setSendingFollowup] = useState(false);
  const [followupError, setFollowupError] = useState<string | null>(null);

  const loadCounselorData = () => {
    if (!currentUser?.email) return;
    fetch('/api/ai/career-counselor', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data) return;
        if (Array.isArray(data.sessions)) {
          setSessions(data.sessions);
          setActiveSessionId((prev) => prev || data.sessions[0]?.id || null);
        }
        if (Array.isArray(data.liveJobs)) setLiveJobs(data.liveJobs);
        if (data.quota) setQuota(data.quota);
      })
      .catch(() => {})
      .finally(() => setLoadingHistory(false));
  };

  useEffect(() => {
    if (!currentUser?.email) return;
    let active = true;
    fetch('/api/ai/career-profile', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d?.profile) return;
        if (d.profile.degree) {
          if (String(d.profile.degree).toLowerCase().includes('phd')) {
            setDegree('MLIS');
            setPhdStatus('completed');
          } else {
            setDegree(d.profile.degree);
          }
        }
        if (d.profile.marksDivision) setMarksDivision(d.profile.marksDivision);
        if (d.profile.age) setAge(String(d.profile.age));
        if (d.profile.category) setCategory(d.profile.category);
        setHasNet(Boolean(d.profile.hasNet));
        if (d.profile.phdStatus === 'pursuing' || d.profile.phdStatus === 'completed' || d.profile.phdStatus === 'none') {
          setPhdStatus(d.profile.phdStatus);
        } else if (d.profile.hasPhd) {
          setPhdStatus('completed');
        }
        if (Array.isArray(d.profile.skills)) setSkills(d.profile.skills);
      })
      .catch(() => {});
    setLoadingHistory(true);
    loadCounselorData();
    return () => { active = false; };
  }, [currentUser?.email]);

  const toggleSkill = (sk: string) => {
    setSkills((prev) => (prev.includes(sk) ? prev.filter((x) => x !== sk) : [...prev, sk]));
  };

  const handleSendFollowup = async (sessionId: number) => {
    const q = followupInput.trim();
    if (q.length < 3 || sendingFollowup) return;
    setSendingFollowup(true);
    setFollowupError(null);
    try {
      const res = await fetch('/api/ai/career-counselor/followup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ sessionId, question: q }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not send follow-up.');
      if (Array.isArray(json.followups)) {
        setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, followups: json.followups } : s)));
        setFollowupInput('');
      }
    } catch (e) {
      setFollowupError(e instanceof Error ? e.message : 'Unable to send follow-up.');
    } finally {
      setSendingFollowup(false);
    }
  };

  const handleToggleStep = async (sessionId: number, stepIndex: number) => {
    setSessions((prev) =>
      prev.map((s) => {
        if (s.id !== sessionId) return s;
        const curr = Array.isArray(s.response.completedSteps) ? s.response.completedSteps : [];
        const next = curr.includes(stepIndex) ? curr.filter((i) => i !== stepIndex) : [...curr, stepIndex];
        return { ...s, response: { ...s.response, completedSteps: next } };
      })
    );
    fetch(`/api/ai/career-counselor/${sessionId}/progress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ stepIndex }),
    }).catch(() => {});
  };

  const handleDeleteSession = async (sessionId: number) => {
    setSessions((prev) => {
      const remaining = prev.filter((s) => s.id !== sessionId);
      if (activeSessionId === sessionId) setActiveSessionId(remaining[0]?.id || null);
      return remaining;
    });
    fetch(`/api/ai/career-counselor/${sessionId}`, { method: 'DELETE', credentials: 'include' }).catch(() => {});
  };

  const handleCopyReport = async (s: CareerSessionRecord) => {
    const lines = [
      `Evalnium LIS Career Roadmap: ${s.response.headline || ''}`,
      `Question: ${s.question}`,
      '',
      s.response.detailedAdvice || '',
      '',
      s.response.recommendedExams?.length ? `Recommended Exams:\n- ${s.response.recommendedExams.join('\n- ')}` : '',
      s.response.skillRoadmap?.length ? `\nSkills to Build:\n- ${s.response.skillRoadmap.join('\n- ')}` : '',
      s.response.actionSteps?.length ? `\n90-Day Action Plan:\n${s.response.actionSteps.map((a, i) => `${i + 1}. ${a}`).join('\n')}` : '',
    ].filter(Boolean).join('\n');
    try {
      await navigator.clipboard.writeText(lines);
      setCopiedReportId(s.id);
      setTimeout(() => setCopiedReportId((cur) => (cur === s.id ? null : cur)), 2000);
    } catch { /* ignore */ }
  };

  if (!currentUser) return null;

  const isLocked = Boolean(quota && !quota.unlocked);
  const isLimitReached = Boolean(quota && !quota.isAdminBypass && quota.remainingToday <= 0);

  const handleAskCounselor = async (overrideQuestion?: string) => {
    const qText = (overrideQuestion ?? question).trim();
    if (qText.length < 5) {
      setError('Please enter your career question or pick one of the quick prompts below.');
      return;
    }
    setQuestion(qText);
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/ai/career-counselor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          degree: isCustomDegree ? (customDegreeInput.trim() || degree) : degree,
          marksDivision,
          age,
          category,
          hasNet,
          phdStatus,
          hasPhd: phdStatus === 'completed',
          experienceYears: isCustomExp ? (customExpInput.trim() || experienceYears) : experienceYears,
          preferredSector: isCustomSector ? (customSectorInput.trim() || preferredSector) : preferredSector,
          targetLocation,
          skills,
          targetJobId,
          language,
          question: qText,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not generate career guidance.');
      if (json.session) {
        setSessions((prev) => [json.session, ...prev]);
        setActiveSessionId(json.session.id);
        setQuestion('');
        loadCounselorData();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to reach AI Career Counselor.');
    } finally {
      setSubmitting(false);
    }
  };

  const activeSession = sessions.find((s) => s.id === activeSessionId) || sessions[0] || null;
  const maxFollowups = quota?.followupLimitPerSession || 5;

  return (
    <div className="space-y-6">
      {/* Counseling Input Form */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Compass className="w-4 h-4 text-blue-700 shrink-0" />
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                LIS Career Counselor &amp; Roadmap Advisor
              </h2>
              {quota && (
                <span className={`px-2 py-0.5 rounded-md border text-[11px] font-mono font-semibold ${
                  isLimitReached ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-slate-50 border-slate-200 text-slate-600'
                }`}>
                  {quota.isAdminBypass ? 'Admin ∞' : `${quota.remainingToday}/${quota.dailyLimit} sessions left`}
                </span>
              )}
            </div>
            <p className="hidden sm:block text-xs text-slate-500 mt-0.5">
              Uses your age, category, marks, LIS skills, strong &amp; weak exam subtopics, and live Evalnium vacancies.
            </p>
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 overflow-hidden text-xs font-semibold shrink-0 self-start sm:self-center">
            <button
              type="button"
              onClick={() => setLanguage('en')}
              className={`px-3 py-1.5 cursor-pointer ${language === 'en' ? 'bg-blue-700 text-white' : 'text-slate-600 hover:text-slate-900'}`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => setLanguage('hi')}
              className={`px-3 py-1.5 cursor-pointer ${language === 'hi' ? 'bg-blue-700 text-white' : 'text-slate-600 hover:text-slate-900'}`}
            >
              हिंदी
            </button>
          </div>
        </div>

        {isLocked && quota && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 flex items-center gap-2">
            <Lock className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              Complete at least <strong>{quota.minExamsRequired}</strong> mock tests to unlock AI Career Advisor ({quota.completedExams}/{quota.minExamsRequired} completed).
            </span>
          </div>
        )}

        {/* Progressive Disclosure: Compact Saved Profile Bar (tap to expand all 11 fields) */}
        <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-slate-700 min-w-0">
            <span className="font-semibold text-slate-900">{isCustomDegree && customDegreeInput ? customDegreeInput : degree}</span>
            <span className="text-slate-300">·</span>
            <span>{marksDivision.split(' ')[0]}</span>
            <span className="text-slate-300">·</span>
            <span>{age}y · {category}</span>
            {hasNet && (
              <>
                <span className="text-slate-300">·</span>
                <span className="font-semibold text-blue-700">NET/SET</span>
              </>
            )}
            {phdStatus !== 'none' && (
              <>
                <span className="text-slate-300">·</span>
                <span>{phdStatus === 'completed' ? 'PhD' : 'Pursuing PhD'}</span>
              </>
            )}
            {skills.length > 0 && (
              <>
                <span className="text-slate-300 hidden sm:inline">·</span>
                <span className="hidden sm:inline text-slate-500">{skills.slice(0, 3).join(', ')}</span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowProfileForm((v) => !v)}
            className="text-xs font-semibold text-blue-700 hover:text-blue-800 cursor-pointer shrink-0"
          >
            {showProfileForm ? 'Done Editing ▴' : 'Edit Profile & Target Job ▾'}
          </button>
        </div>

        {showProfileForm && (
        <div className="space-y-3.5 pt-1">
        {/* Row 1: Core Indian Govt Recruitment Profile */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Base LIS Degree</label>
            <select
              value={isCustomDegree ? '__custom__' : degree}
              onChange={(e) => {
                if (e.target.value === '__custom__') {
                  setIsCustomDegree(true);
                } else {
                  setIsCustomDegree(false);
                  setDegree(e.target.value);
                }
              }}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 font-medium"
            >
              <option value="MLIS">MLIS (Master of LIS)</option>
              <option value="BLIS">BLIS (Bachelor of LIS)</option>
              <option value="DLIS / CLIS">DLIS / CLIS</option>
              <option value="M.Phil in LIS">M.Phil in LIS</option>
              <option value="__custom__">Other / Custom...</option>
            </select>
            {isCustomDegree && (
              <input
                type="text"
                value={customDegreeInput}
                onChange={(e) => setCustomDegreeInput(e.target.value)}
                placeholder="Type your degree..."
                className="mt-1.5 w-full px-3 py-1.5 rounded-lg bg-white border border-blue-300 text-xs text-slate-900"
              />
            )}
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Marks / Division</label>
            <select
              value={marksDivision}
              onChange={(e) => setMarksDivision(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 font-medium"
            >
              <option value="60%+ (First Class)">60%+ (First Class)</option>
              <option value="55%–59% (High Second Class)">55%–59% (High Second Class)</option>
              <option value="50%–54%">50%–54%</option>
              <option value="Below 50%">Below 50%</option>
            </select>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Age (Years)</label>
            <input
              type="number"
              min={18}
              max={65}
              value={age}
              onChange={(e) => setAge(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 font-medium"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 font-medium"
            >
              <option value="UR">UR (General)</option>
              <option value="OBC-NCL">OBC-NCL (+3 yrs relax)</option>
              <option value="EWS">EWS</option>
              <option value="SC">SC (+5 yrs relax)</option>
              <option value="ST">ST (+5 yrs relax)</option>
              <option value="PwBD">PwBD (+10 yrs relax)</option>
            </select>
          </div>
        </div>

        {/* Row 2: Experience, PhD Status (Separate), Sector, Location */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Library Experience</label>
            <select
              value={isCustomExp ? '__custom__' : experienceYears}
              onChange={(e) => {
                if (e.target.value === '__custom__') setIsCustomExp(true);
                else { setIsCustomExp(false); setExperienceYears(e.target.value); }
              }}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 font-medium"
            >
              <option value="Fresher (0 yr)">Fresher (0 yr)</option>
              <option value="1–2 Years">1–2 Years</option>
              <option value="3–5 Years">3–5 Years</option>
              <option value="5+ Years">5+ Years</option>
              <option value="__custom__">Other / Custom...</option>
            </select>
            {isCustomExp && (
              <input
                type="text"
                value={customExpInput}
                onChange={(e) => setCustomExpInput(e.target.value)}
                placeholder="e.g. 2y contractual NIT..."
                className="mt-1.5 w-full px-3 py-1.5 rounded-lg bg-white border border-blue-300 text-xs text-slate-900"
              />
            )}
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">PhD Status</label>
            <select
              value={phdStatus}
              onChange={(e) => setPhdStatus(e.target.value as 'none' | 'pursuing' | 'completed')}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 font-medium"
            >
              <option value="none">No PhD</option>
              <option value="pursuing">Pursuing PhD in LIS</option>
              <option value="completed">PhD Completed (Awarded)</option>
            </select>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Preferred Sector</label>
            <select
              value={isCustomSector ? '__custom__' : preferredSector}
              onChange={(e) => {
                if (e.target.value === '__custom__') setIsCustomSector(true);
                else { setIsCustomSector(false); setPreferredSector(e.target.value); }
              }}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 font-medium"
            >
              <option value="IIT / NIT / Central University">IIT / NIT / Central Univ</option>
              <option value="KVS / NVS / DSSSB / School Librarian">KVS / NVS / DSSSB School</option>
              <option value="AIIMS / Research Institute / DRDO">AIIMS / DRDO / Research</option>
              <option value="Library Trainee / Apprentice">Library Trainee</option>
              <option value="State Govt / Public Library">State Govt / Public Library</option>
              <option value="__custom__">Other / Custom...</option>
            </select>
            {isCustomSector && (
              <input
                type="text"
                value={customSectorInput}
                onChange={(e) => setCustomSectorInput(e.target.value)}
                placeholder="Type sector..."
                className="mt-1.5 w-full px-3 py-1.5 rounded-lg bg-white border border-blue-300 text-xs text-slate-900"
              />
            )}
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Target Location</label>
            <input
              type="text"
              value={targetLocation}
              onChange={(e) => setTargetLocation(e.target.value)}
              placeholder="All India / Delhi / UP..."
              className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 font-medium"
            />
          </div>
        </div>

        {/* Row 3: Optional Target Listed Job + NET Checkbox + LIS Automation Skills */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-1 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Target Listed Job on Evalnium <span className="text-slate-400 font-normal">(Optional)</span>
            </label>
            <select
              value={targetJobId}
              onChange={(e) => setTargetJobId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 font-medium"
            >
              <option value="">General LIS Career Guidance (No specific vacancy)</option>
              {liveJobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.title}{j.organization ? ` — ${j.organization}` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-700">LIS Automation Skills</span>
              <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasNet}
                  onChange={(e) => setHasNet(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                <span>UGC NET / State SET Qualified</span>
              </label>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {LIS_SKILLS.map((sk) => {
                const active = skills.includes(sk);
                return (
                  <button
                    key={sk}
                    type="button"
                    onClick={() => toggleSkill(sk)}
                    className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-blue-50 border-blue-300 text-blue-700'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {active ? `✓ ${sk}` : `+ ${sk}`}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        </div>
        )}

        {/* Career Question Box + Crisp 2x2 Sample Prompts Grid */}
        <div className="space-y-2.5">
          <label className="block text-xs font-semibold text-slate-700">Ask Your Career Question in Detail</label>
          <textarea
            rows={3}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            disabled={isLocked}
            placeholder="Describe your situation, confusion, target exam, or skill goals..."
            className="w-full px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[13px] sm:text-xs text-slate-900 focus:bg-white focus:outline-none focus:border-blue-600 disabled:opacity-60"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {SAMPLE_PROMPTS.map((sp, i) => (
              <button
                key={i}
                type="button"
                disabled={submitting || isLocked}
                onClick={() => handleAskCounselor(sp.prompt)}
                className="px-3 py-2 rounded-lg bg-slate-50 hover:bg-blue-50 border border-slate-200 hover:border-blue-200 text-left transition-colors cursor-pointer disabled:opacity-50"
              >
                <div className="text-[11.5px] font-bold text-slate-800">{sp.title}</div>
                <div className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">{sp.prompt}</div>
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs font-medium text-rose-700 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => handleAskCounselor()}
            disabled={submitting || isLocked || isLimitReached}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-[13px] font-semibold disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed transition-colors"
          >
            <Compass className={`w-4 h-4 ${submitting ? 'animate-spin' : ''}`} />
            <span>{submitting ? 'Preparing Career Roadmap...' : 'Get Personalized Career Guidance'}</span>
          </button>
        </div>
      </div>

      {/* Saved Counseling Reports */}
      {loadingHistory ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
          Loading your saved career counseling sessions...
        </div>
      ) : activeSession ? (
        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-5 items-start">
          {/* Past Sessions List */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 text-xs font-bold uppercase tracking-wider text-slate-500">
              Your Saved Sessions ({sessions.length})
            </div>
            <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
              {sessions.map((s) => (
                <div
                  key={s.id}
                  onClick={() => setActiveSessionId(s.id)}
                  className={`px-4 py-3 text-xs transition-colors cursor-pointer flex items-start justify-between gap-2 ${
                    activeSession.id === s.id ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="font-bold text-slate-900 line-clamp-2">
                      {s.response.headline || s.question}
                    </div>
                    <div className="text-[10.5px] font-mono text-slate-400 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {s.createdAt ? new Date(s.createdAt).toLocaleDateString('en-IN') : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); handleDeleteSession(s.id); }}
                    title="Delete session"
                    className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Active Counseling Report */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5 text-xs sm:text-[13px]">
            <div className="space-y-2 pb-4 border-b border-slate-100">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
                  Counseling Report · {activeSession.profile?.degree || 'LIS'}
                  {activeSession.profile?.category ? ` · ${activeSession.profile.category}` : ''}
                  {activeSession.profile?.hasNet ? ' · NET' : ''}
                  {activeSession.profile?.phdStatus === 'completed' ? ' · PhD' : activeSession.profile?.phdStatus === 'pursuing' ? ' · Pursuing PhD' : ''}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleCopyReport(activeSession)}
                    className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedReportId === activeSession.id ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedReportId === activeSession.id ? 'Copied' : 'Copy'}</span>
                  </button>
                  {onPracticeMockInterview && (
                    <button
                      type="button"
                      onClick={() => {
                        const target =
                          activeSession.response.targetJob?.title ||
                          activeSession.response.recommendedExams?.[0] ||
                          activeSession.profile?.preferredSector ||
                          'IIT / NIT Assistant Librarian';
                        onPracticeMockInterview(target);
                      }}
                      className="px-2.5 py-1 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Mic className="w-3 h-3" />
                      <span>Practice Mock Interview</span>
                    </button>
                  )}
                </div>
              </div>

              <h3 className="text-base sm:text-lg font-bold text-slate-900">
                {activeSession.response.headline}
              </h3>
              <p className="text-xs text-slate-500 italic">“{activeSession.question}”</p>

              {activeSession.response.targetJob && (
                <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800">
                  <Briefcase className="w-3 h-3" />
                  <span>Target Vacancy: {activeSession.response.targetJob.title}</span>
                  {activeSession.response.targetJob.slug && onOpenJob && (
                    <button
                      type="button"
                      onClick={() => onOpenJob(activeSession.response.targetJob!.slug)}
                      className="underline hover:text-emerald-950 cursor-pointer"
                    >
                      View Job →
                    </button>
                  )}
                </div>
              )}

              {activeSession.response.examContext && (activeSession.response.examContext.attemptsCount || 0) > 0 && (
                <div className="pt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-blue-800 font-semibold">
                    Data-Backed: {activeSession.response.examContext.attemptsCount} Mock Tests ({activeSession.response.examContext.avgScorePct}% avg)
                  </span>
                  {(activeSession.response.examContext.topStrongSubtopics?.length || 0) > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-medium">
                      Strong: {activeSession.response.examContext.topStrongSubtopics!.slice(0, 3).map((w) => w.subtopic).join(', ')}
                    </span>
                  )}
                  {(activeSession.response.examContext.topWeakSubtopics?.length || 0) > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-rose-800 font-medium">
                      Weak: {activeSession.response.examContext.topWeakSubtopics!.slice(0, 3).map((w) => w.subtopic).join(', ')}
                    </span>
                  )}
                </div>
              )}
            </div>

            <p className="text-slate-700 leading-relaxed whitespace-pre-line">
              {activeSession.response.detailedAdvice}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {(activeSession.response.recommendedExams?.length || 0) > 0 && (
                <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-4 space-y-2">
                  <div className="font-bold text-slate-900 flex items-center gap-1.5 text-xs uppercase tracking-wider">
                    <Target className="w-3.5 h-3.5 text-blue-600" /> Recommended Exams
                  </div>
                  <ul className="space-y-1.5 text-xs text-slate-700">
                    {activeSession.response.recommendedExams?.map((ex, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span>{ex}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {(activeSession.response.skillRoadmap?.length || 0) > 0 && (
                <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-4 space-y-2">
                  <div className="font-bold text-slate-900 flex items-center gap-1.5 text-xs uppercase tracking-wider">
                    <BookOpen className="w-3.5 h-3.5 text-blue-600" /> Key LIS &amp; Tech Skills
                  </div>
                  <ul className="space-y-1.5 text-xs text-slate-700 list-disc list-inside">
                    {activeSession.response.skillRoadmap?.map((sk, i) => (
                      <li key={i}>{sk}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {(activeSession.response.actionSteps?.length || 0) > 0 && (() => {
              const steps = activeSession.response.actionSteps || [];
              const completed = Array.isArray(activeSession.response.completedSteps) ? activeSession.response.completedSteps : [];
              return (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-900 uppercase tracking-wider">90-Day Action Plan</span>
                    <span className="font-mono text-[11px] font-semibold text-emerald-700">
                      {completed.length}/{steps.length} Completed
                    </span>
                  </div>
                  <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
                    {steps.map((step, i) => {
                      const isDone = completed.includes(i);
                      return (
                        <label
                          key={i}
                          className={`px-4 py-2.5 flex items-start gap-3 text-xs cursor-pointer transition-colors ${
                            isDone ? 'bg-emerald-50/40' : 'bg-white hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isDone}
                            onChange={() => handleToggleStep(activeSession.id, i)}
                            className="mt-0.5 rounded border-slate-300 text-emerald-600 cursor-pointer shrink-0"
                          />
                          <span className={`font-mono font-bold shrink-0 ${isDone ? 'text-emerald-700 line-through' : 'text-blue-700'}`}>
                            0{i + 1}
                          </span>
                          <span className={isDone ? 'text-slate-400 line-through' : 'text-slate-700'}>{step}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {(activeSession.response.matchingLiveJobs?.length || 0) > 0 && (
              <div className="rounded-xl bg-emerald-50/60 border border-emerald-200 p-4 space-y-2">
                <div className="font-bold text-emerald-900 flex items-center gap-1.5 text-xs uppercase tracking-wider">
                  <Briefcase className="w-3.5 h-3.5 text-emerald-700" /> Matching Active Openings on Evalnium Jobs
                </div>
                <div className="space-y-1.5">
                  {activeSession.response.matchingLiveJobs?.map((j, i) => {
                    const isObj = typeof j === 'object' && j !== null;
                    const title = isObj ? j.title : String(j);
                    const slug = isObj ? j.slug : '';
                    const org = isObj ? j.organization : '';
                    return slug && onOpenJob ? (
                      <button
                        key={i}
                        type="button"
                        onClick={() => onOpenJob(slug)}
                        className="w-full text-left px-3 py-2 rounded-lg bg-white hover:bg-emerald-50 border border-emerald-200/80 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-emerald-950 truncate">{title}</div>
                          {org && <div className="text-[11px] text-emerald-700 truncate">{org}</div>}
                        </div>
                        <ExternalLink className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      </button>
                    ) : (
                      <div key={i} className="text-xs text-emerald-950">• {title}</div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Follow-Up Chat Thread */}
            <div className="pt-4 border-t border-slate-100 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-slate-900 flex items-center gap-1.5 text-xs uppercase tracking-wider">
                  <MessageSquare className="w-3.5 h-3.5 text-blue-600" />
                  <span>Follow-Up Questions ({activeSession.followups?.length || 0}/{quota?.isAdminBypass ? '∞' : maxFollowups})</span>
                </div>
              </div>

              {(activeSession.followups?.length || 0) > 0 && (
                <div className="space-y-2.5">
                  {activeSession.followups!.map((f, idx) => (
                    <div key={idx} className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-1.5 text-xs">
                      <div className="font-bold text-slate-900">Q: {f.question}</div>
                      <p className="text-slate-700 leading-relaxed whitespace-pre-line">{f.answer}</p>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <input
                  type="text"
                  value={followupInput}
                  onChange={(e) => setFollowupInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !sendingFollowup) handleSendFollowup(activeSession.id);
                  }}
                  disabled={!quota?.isAdminBypass && (activeSession.followups?.length || 0) >= maxFollowups}
                  placeholder={
                    !quota?.isAdminBypass && (activeSession.followups?.length || 0) >= maxFollowups
                      ? `Follow-up limit reached (${maxFollowups}/${maxFollowups}) for this report.`
                      : 'Ask a follow-up (e.g. Is NOC required? Does contractual experience count?)...'
                  }
                  className="flex-1 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-[13px] sm:text-xs text-slate-900 focus:bg-white focus:outline-none focus:border-blue-600 disabled:opacity-60"
                />
                <button
                  type="button"
                  disabled={sendingFollowup || followupInput.trim().length < 3 || (!quota?.isAdminBypass && (activeSession.followups?.length || 0) >= maxFollowups)}
                  onClick={() => handleSendFollowup(activeSession.id)}
                  className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{sendingFollowup ? 'Replying...' : 'Ask Follow-Up'}</span>
                </button>
              </div>
              {followupError && <p className="text-xs text-rose-700 font-medium">{followupError}</p>}
            </div>

            <AiDisclaimerNote variant="recruitment" />
          </div>
        </div>
      ) : null}
    </div>
  );
};
