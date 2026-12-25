import React, { useEffect, useState } from 'react';
import {
  Sparkles,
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
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { AiDisclaimerNote } from './AiHelpers';

type LiveJobRecommendation = string | { title: string; slug?: string; organization?: string };

interface CareerSessionRecord {
  id: number;
  profile: {
    degree?: string;
    hasNet?: boolean;
    hasPhd?: boolean;
    experienceYears?: string;
    preferredSector?: string;
    targetLocation?: string;
    language?: string;
  };
  question: string;
  response: {
    headline?: string;
    detailedAdvice?: string;
    recommendedExams?: string[];
    skillRoadmap?: string[];
    actionSteps?: string[];
    matchingLiveJobs?: LiveJobRecommendation[];
    examContext?: {
      attemptsCount?: number;
      avgScorePct?: number;
      topWeakSubtopics?: Array<{ subtopic: string; wrongCount: number }>;
    };
  };
  followups?: Array<{ question: string; answer: string; createdAt: string }>;
  model?: string;
  createdAt: string;
}

const SAMPLE_PROMPTS = [
  'After MLIS, should I target IIT/NIT Library Trainee first or prepare full-time for UGC NET JRF?',
  'Give me a 90-day career & skill roadmap to crack KVS / NVS / DSSSB Librarian recruitment.',
  'Which practical skills (Koha, DSpace, MARC 21, AI tools) matter most for IIT & Central University interviews?',
  'I have BLIS and 1 year experience — what permanent govt & contractual LIS roles can I realistically target?',
];

export const AiCareerCounselorView: React.FC<{ onOpenJob?: (slug: string) => void }> = ({ onOpenJob }) => {
  const { currentUser } = useAuth();
  const [degree, setDegree] = useState('MLIS');
  const [isCustomDegree, setIsCustomDegree] = useState(false);
  const [customDegreeInput, setCustomDegreeInput] = useState('');
  const [hasNet, setHasNet] = useState(false);
  const [hasPhd, setHasPhd] = useState(false);
  const [experienceYears, setExperienceYears] = useState('Fresher (0 yr)');
  const [isCustomExp, setIsCustomExp] = useState(false);
  const [customExpInput, setCustomExpInput] = useState('');
  const [preferredSector, setPreferredSector] = useState('IIT / NIT / Central University');
  const [isCustomSector, setIsCustomSector] = useState(false);
  const [customSectorInput, setCustomSectorInput] = useState('');
  const [targetLocation, setTargetLocation] = useState('All India');
  const [language, setLanguage] = useState<'en' | 'hi'>('en');
  const [question, setQuestion] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sessions, setSessions] = useState<CareerSessionRecord[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<number | null>(null);

  // Follow-up chat thread state
  const [followupInput, setFollowupInput] = useState('');
  const [sendingFollowup, setSendingFollowup] = useState(false);
  const [followupError, setFollowupError] = useState<string | null>(null);

  // Auto-fill from saved career profile
  useEffect(() => {
    if (!currentUser?.email) return;
    let active = true;
    fetch('/api/ai/career-profile', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d?.profile) return;
        if (d.profile.degree) setDegree(d.profile.degree);
        setHasNet(Boolean(d.profile.hasNet));
        setHasPhd(Boolean(d.profile.hasPhd));
      })
      .catch(() => {});
    return () => { active = false; };
  }, [currentUser?.email]);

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

  useEffect(() => {
    if (!currentUser?.email) return;
    let mounted = true;
    setLoadingHistory(true);
    fetch('/api/ai/career-counselor', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (mounted && Array.isArray(data?.sessions)) {
          setSessions(data.sessions);
          if (data.sessions.length > 0) setActiveSessionId(data.sessions[0].id);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setLoadingHistory(false);
      });
    return () => { mounted = false; };
  }, [currentUser?.email]);

  if (!currentUser) return null;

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
          hasNet,
          hasPhd,
          experienceYears: isCustomExp ? (customExpInput.trim() || experienceYears) : experienceYears,
          preferredSector: isCustomSector ? (customSectorInput.trim() || preferredSector) : preferredSector,
          targetLocation,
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
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to reach AI Career Counselor.');
    } finally {
      setSubmitting(false);
    }
  };

  const activeSession = sessions.find((s) => s.id === activeSessionId) || sessions[0] || null;

  return (
    <div className="space-y-6">
      {/* Counseling Input Form */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2">
              <Compass className="w-4 h-4 text-indigo-600" />
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                AI LIS Career Counselor &amp; Roadmap Advisor
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Get personalized guidance on UGC NET, IIT/NIT/AIIMS Librarian, KVS/NVS/DSSSB, Library Traineeships, skills &amp; live Evalnium vacancies.
            </p>
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold self-start">
            {(['en', 'hi'] as const).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setLanguage(l)}
                className={`px-3 py-1 rounded-md cursor-pointer ${
                  language === l ? 'bg-slate-900 text-white' : 'text-slate-600'
                }`}
              >
                {l === 'en' ? 'English' : 'हिंदी'}
              </button>
            ))}
          </div>
        </div>

        {/* Academic Profile Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Highest LIS Degree</label>
            <select
              value={isCustomDegree ? '__custom__' : degree}
              onChange={(e) => {
                if (e.target.value === '__custom__') setIsCustomDegree(true);
                else { setIsCustomDegree(false); setDegree(e.target.value); }
              }}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-base sm:text-xs text-slate-800"
            >
              <option value="CLIS / DLIS">CLIS / DLIS</option>
              <option value="BLIS">BLIS</option>
              <option value="MLIS">MLIS</option>
              <option value="PhD in LIS">PhD in LIS</option>
              <option value="Graduate (Planning BLIS/MLIS)">Graduate (Planning LIS)</option>
              <option value="__custom__">Other / Custom Degree...</option>
            </select>
            {isCustomDegree && (
              <input
                type="text"
                value={customDegreeInput}
                onChange={(e) => setCustomDegreeInput(e.target.value)}
                placeholder="e.g. BLIS + PGDLAN, M.Phil LIS..."
                className="mt-1.5 w-full px-3 py-2 rounded-lg bg-white border border-blue-300 text-base sm:text-xs text-slate-800 focus:outline-none focus:border-blue-600"
              />
            )}
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Library Experience</label>
            <select
              value={isCustomExp ? '__custom__' : experienceYears}
              onChange={(e) => {
                if (e.target.value === '__custom__') setIsCustomExp(true);
                else { setIsCustomExp(false); setExperienceYears(e.target.value); }
              }}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-base sm:text-xs text-slate-800"
            >
              <option value="Fresher (0 yr)">Fresher (0 yr)</option>
              <option value="1-2 Years">1–2 Years / Trainee</option>
              <option value="3-5 Years">3–5 Years</option>
              <option value="6+ Years">6+ Years</option>
              <option value="__custom__">Other / Custom Experience...</option>
            </select>
            {isCustomExp && (
              <input
                type="text"
                value={customExpInput}
                onChange={(e) => setCustomExpInput(e.target.value)}
                placeholder="e.g. 8m IIT Trainee, 2y Contractual..."
                className="mt-1.5 w-full px-3 py-2 rounded-lg bg-white border border-blue-300 text-base sm:text-xs text-slate-800 focus:outline-none focus:border-blue-600"
              />
            )}
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Preferred Sector</label>
            <select
              value={isCustomSector ? '__custom__' : preferredSector}
              onChange={(e) => {
                if (e.target.value === '__custom__') setIsCustomSector(true);
                else { setIsCustomSector(false); setPreferredSector(e.target.value); }
              }}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-base sm:text-xs text-slate-800"
            >
              <option value="IIT / NIT / Central University">IIT / NIT / Central Univ</option>
              <option value="KVS / NVS / DSSSB / School Librarian">KVS / NVS / School</option>
              <option value="State / Public Library & Govt Dept">State / Public Library</option>
              <option value="Corporate / Special / Digital Library">Corporate / Digital Library</option>
              <option value="PhD / Teaching / Research">PhD / Teaching</option>
              <option value="__custom__">Other / Custom Sector...</option>
            </select>
            {isCustomSector && (
              <input
                type="text"
                value={customSectorInput}
                onChange={(e) => setCustomSectorInput(e.target.value)}
                placeholder="e.g. ISRO, DRDO, AIIMS, Supreme Court..."
                className="mt-1.5 w-full px-3 py-2 rounded-lg bg-white border border-blue-300 text-base sm:text-xs text-slate-800 focus:outline-none focus:border-blue-600"
              />
            )}
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Target Location</label>
            <input
              type="text"
              value={targetLocation}
              onChange={(e) => setTargetLocation(e.target.value)}
              placeholder="e.g. All India, Delhi NCR, UP..."
              className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-base sm:text-xs text-slate-800"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-5 text-xs font-semibold text-slate-700">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={hasNet}
              onChange={(e) => setHasNet(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600"
            />
            <span>UGC NET / State SET Qualified</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={hasPhd}
              onChange={(e) => setHasPhd(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600"
            />
            <span>PhD / Pursuing PhD in LIS</span>
          </label>
        </div>

        {/* Career Question Box */}
        <div className="space-y-2">
          <label className="block text-xs font-bold text-slate-800">Ask Your Career Question in Detail</label>
          <textarea
            rows={3}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Describe your situation, confusion, target exam, or skill goals..."
            className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 text-base sm:text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-indigo-500"
          />
          <div className="flex flex-wrap items-center gap-1.5">
            {SAMPLE_PROMPTS.map((sp, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setQuestion(sp)}
                className="px-2.5 py-1 rounded-md bg-slate-50 hover:bg-indigo-50 border border-slate-200 text-[11px] font-medium text-slate-600 hover:text-indigo-700 transition-colors cursor-pointer text-left"
              >
                {sp.length > 68 ? `${sp.slice(0, 68)}...` : sp}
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
            disabled={submitting}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-bold disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className={`w-4 h-4 ${submitting ? 'animate-spin' : ''}`} />
            <span>{submitting ? 'Preparing Career Roadmap...' : 'Get Personalized Career Guidance'}</span>
          </button>
        </div>
      </div>

      {/* Saved Counseling Reports (Always Visible to This User) */}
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
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setActiveSessionId(s.id)}
                  className={`w-full text-left px-4 py-3 text-xs transition-colors cursor-pointer space-y-1 ${
                    activeSession.id === s.id ? 'bg-indigo-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="font-bold text-slate-900 line-clamp-2">
                    {s.response.headline || s.question}
                  </div>
                  <div className="text-[10.5px] font-mono text-slate-400 flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {s.createdAt ? new Date(s.createdAt).toLocaleDateString('en-IN') : ''}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Active Counseling Report */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5 text-xs sm:text-[13px]">
            <div className="space-y-1.5 pb-4 border-b border-slate-100">
              <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-600">
                Counseling Report · {activeSession.profile?.degree || 'LIS'} {activeSession.profile?.hasNet ? '· NET Qualified' : ''}
              </div>
              <h3 className="text-base sm:text-lg font-bold text-slate-900">
                {activeSession.response.headline}
              </h3>
              <p className="text-xs text-slate-500 italic">“{activeSession.question}”</p>
              {activeSession.response.examContext && (activeSession.response.examContext.attemptsCount || 0) > 0 && (
                <div className="pt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-blue-800 font-semibold">
                    Data-Backed: {activeSession.response.examContext.attemptsCount} Mock Tests ({activeSession.response.examContext.avgScorePct}% avg)
                  </span>
                  {(activeSession.response.examContext.topWeakSubtopics?.length || 0) > 0 && (
                    <span className="text-slate-500">
                      Top Weak Subtopics factored: {activeSession.response.examContext.topWeakSubtopics!.slice(0, 4).map((w) => w.subtopic).join(', ')}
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
                    <Target className="w-3.5 h-3.5 text-indigo-600" /> Recommended Exams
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
                    <BookOpen className="w-3.5 h-3.5 text-indigo-600" /> Key LIS &amp; Tech Skills
                  </div>
                  <ul className="space-y-1.5 text-xs text-slate-700 list-disc list-inside">
                    {activeSession.response.skillRoadmap?.map((sk, i) => (
                      <li key={i}>{sk}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {(activeSession.response.actionSteps?.length || 0) > 0 && (
              <div className="space-y-2">
                <div className="font-bold text-slate-900 text-xs uppercase tracking-wider">90-Day Action Plan</div>
                <div className="border border-slate-200 rounded-xl divide-y divide-slate-100">
                  {activeSession.response.actionSteps?.map((step, i) => (
                    <div key={i} className="px-4 py-2.5 flex items-start gap-3 text-xs">
                      <span className="font-mono font-bold text-indigo-700 shrink-0">0{i + 1}</span>
                      <span className="text-slate-700">{step}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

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
              <div className="font-bold text-slate-900 flex items-center gap-1.5 text-xs uppercase tracking-wider">
                <MessageSquare className="w-3.5 h-3.5 text-blue-600" />
                <span>Follow-Up Questions ({activeSession.followups?.length || 0})</span>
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
                  placeholder="Ask a follow-up (e.g. Is NOC required? Does contractual experience count?)..."
                  className="flex-1 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-base sm:text-xs text-slate-900 focus:bg-white focus:outline-none focus:border-blue-600"
                />
                <button
                  type="button"
                  disabled={sendingFollowup || followupInput.trim().length < 3}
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
