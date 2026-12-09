import React, { useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  Search,
  X,
  MapPin,
  Calendar,
  ExternalLink,
  FileText,
  Globe,
  Download,
  Share2,
  Check,
  ArrowLeft,
  ChevronRight,
  BookOpen,
  Clock,
  Pin,
} from 'lucide-react';
import type { Quiz } from '../../types/quiz';
import {
  type LisJob,
  type LisJobCategory,
  JOB_CATEGORY_META,
  QUALIFICATION_OPTIONS,
  APPLICATION_MODES,
  formatJobDateLabel,
  getDaysRemaining,
  buildJobShareText,
} from '../../types/job';

interface LisJobsPageProps {
  initialSlug?: string | null;
  quizzes: Quiz[];
  onSelectQuiz: (quiz: Quiz) => void;
  onSyncJobUrl: (slug: string | null) => void;
}

const CATEGORY_ORDER: LisJobCategory[] = [
  'govt_permanent',
  'trainee_internship',
  'walkin_contract',
  'school_private',
  'exam_admission',
  'conference_event',
];

export const LisJobsPage: React.FC<LisJobsPageProps> = ({
  initialSlug,
  quizzes,
  onSelectQuiz,
  onSyncJobUrl,
}) => {
  const [jobs, setJobs] = useState<LisJob[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedJob, setSelectedJob] = useState<LisJob | null>(null);
  const [loadingDetail, setLoadingDetail] = useState<boolean>(false);

  const [activeCategory, setActiveCategory] = useState<'all' | LisJobCategory>('all');
  const [showExpired, setShowExpired] = useState<boolean>(false);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [selectedState, setSelectedState] = useState<string>('All');
  const [selectedQualification, setSelectedQualification] = useState<string>('All');
  const [selectedMode, setSelectedMode] = useState<string>('All');
  const [sortBy, setSortBy] = useState<'newest' | 'closing_soon'>('newest');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Load all published jobs
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetch('/api/jobs?status=all')
      .then((res) => {
        if (!res.ok) throw new Error('Failed to load listings');
        return res.json();
      })
      .then((data) => {
        if (!active) return;
        setJobs(Array.isArray(data.jobs) ? data.jobs : []);
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || 'Could not load LIS jobs right now.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Resolve initialSlug (direct /jobs/:slug visit)
  useEffect(() => {
    if (!initialSlug) {
      setSelectedJob(null);
      return;
    }
    const existing = jobs.find((j) => j.slug === initialSlug || j.id === initialSlug);
    if (existing) {
      setSelectedJob(existing);
      fetch(`/api/jobs/${encodeURIComponent(existing.slug || existing.id)}`).catch(() => {});
      return;
    }
    let active = true;
    setLoadingDetail(true);
    fetch(`/api/jobs/${encodeURIComponent(initialSlug)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active) return;
        if (data?.job) {
          setSelectedJob(data.job);
        }
      })
      .finally(() => {
        if (active) setLoadingDetail(false);
      });
    return () => {
      active = false;
    };
  }, [initialSlug, jobs]);

  const handleOpenJob = (job: LisJob) => {
    setSelectedJob(job);
    onSyncJobUrl(job.slug || job.id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    fetch(`/api/jobs/${encodeURIComponent(job.slug || job.id)}`).catch(() => {});
  };

  const handleBackToList = () => {
    setSelectedJob(null);
    onSyncJobUrl(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleShareJob = async (e: React.MouseEvent, job: LisJob) => {
    e.stopPropagation();
    const shareText = buildJobShareText(job);
    try {
      await navigator.clipboard.writeText(shareText);
      setCopiedId(job.id);
      setTimeout(() => setCopiedId((curr) => (curr === job.id ? null : curr)), 2200);
    } catch {
      const url = `https://evalnium.com/jobs/${encodeURIComponent(job.slug || job.id)}`;
      window.prompt('Copy job link:', url);
    }
  };

  const activeJobsCount = useMemo(() => jobs.filter((j) => !j.isExpired).length, [jobs]);
  const expiredJobsCount = useMemo(() => jobs.filter((j) => j.isExpired).length, [jobs]);
  const closingSoonCount = useMemo(
    () =>
      jobs.filter((j) => {
        if (j.isExpired) return false;
        const d = getDaysRemaining(j.lastDate || j.eventDate);
        return d !== null && d >= 0 && d <= 7;
      }).length,
    [jobs]
  );

  const availableStates = useMemo(() => {
    const set = new Set<string>();
    jobs.forEach((j) => {
      if (j.state && j.state.trim()) set.add(j.state.trim());
    });
    return Array.from(set).sort((a, b) => (a === 'All India' ? -1 : b === 'All India' ? 1 : a.localeCompare(b)));
  }, [jobs]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: 0 };
    for (const c of CATEGORY_ORDER) counts[c] = 0;
    jobs.forEach((j) => {
      if (showExpired ? j.isExpired : !j.isExpired) {
        counts.all++;
        if (counts[j.category] !== undefined) counts[j.category]++;
      }
    });
    return counts;
  }, [jobs, showExpired]);

  const filteredJobs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = jobs.filter((job) => {
      if (showExpired ? !job.isExpired : job.isExpired) return false;
      if (activeCategory !== 'all' && job.category !== activeCategory) return false;
      if (selectedState !== 'All' && job.state !== selectedState) return false;
      if (selectedQualification !== 'All') {
        const qual = (job.qualification || '').toLowerCase();
        const target = selectedQualification.toLowerCase();
        if (target.includes('net')) {
          if (!qual.includes('net') && !qual.includes('set') && !qual.includes('slet')) return false;
        } else if (target.includes('clis')) {
          if (!qual.includes('clis') && !qual.includes('diploma') && !qual.includes('dlis')) return false;
        } else if (!qual.includes(target)) {
          return false;
        }
      }
      if (selectedMode !== 'All') {
        const mode = (job.applicationMode || '').toLowerCase();
        if (!mode.includes(selectedMode.toLowerCase().split(' ')[0])) return false;
      }
      if (q) {
        const hay = `${job.title} ${job.organization} ${job.location} ${job.state} ${job.advtNumber} ${job.qualification} ${job.summary}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (a.isFeatured !== b.isFeatured) return a.isFeatured ? -1 : 1;
      if (sortBy === 'closing_soon') {
        const da = getDaysRemaining(a.lastDate || a.eventDate);
        const db = getDaysRemaining(b.lastDate || b.eventDate);
        if (da === null && db === null) return 0;
        if (da === null) return 1;
        if (db === null) return -1;
        return da - db;
      }
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
  }, [jobs, showExpired, activeCategory, selectedState, selectedQualification, selectedMode, searchTerm, sortBy]);

  const renderDeadlineBadge = (job: LisJob) => {
    const refDate = job.lastDate || job.eventDate;
    if (!refDate) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-[11px] font-medium text-slate-500">
          Open / Rolling
        </span>
      );
    }
    const days = getDaysRemaining(refDate);
    if (job.isExpired || (days !== null && days < 0)) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-medium text-slate-500">
          Closed · {formatJobDateLabel(refDate)}
        </span>
      );
    }
    if (days === 0) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-[11px] font-semibold text-rose-700">
          Closes Today
        </span>
      );
    }
    if (days !== null && days <= 5) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-800">
          {days} {days === 1 ? 'day' : 'days'} left · {formatJobDateLabel(refDate)}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-[11px] font-medium text-slate-600 font-mono">
        Last Date: {formatJobDateLabel(refDate)}
      </span>
    );
  };

  // =========================================================================
  // DEDICATED DETAIL VIEW (/jobs/:slug)
  // =========================================================================
  if (selectedJob) {
    const catMeta = JOB_CATEGORY_META[selectedJob.category] || JOB_CATEGORY_META.govt_permanent;
    const linkedQuiz = selectedJob.linkedQuizId
      ? quizzes.find((q) => q.id === selectedJob.linkedQuizId || q.slug === selectedJob.linkedQuizId)
      : undefined;
    const isConference = selectedJob.category === 'conference_event';

    const specRows = [
      { label: 'Organization', value: selectedJob.organization },
      { label: 'Category', value: catMeta.label },
      selectedJob.advtNumber ? { label: 'Advertisement No.', value: selectedJob.advtNumber, mono: true } : null,
      { label: 'Location / State', value: [selectedJob.location, selectedJob.state].filter(Boolean).join(', ') || 'All India' },
      selectedJob.vacanciesCount ? { label: 'Total Posts', value: selectedJob.vacanciesCount } : null,
      selectedJob.qualification ? { label: 'Qualification', value: selectedJob.qualification } : null,
      selectedJob.payScale ? { label: 'Pay Scale / Stipend', value: selectedJob.payScale } : null,
      selectedJob.applicationFee ? { label: 'Application Fee', value: selectedJob.applicationFee } : null,
      selectedJob.ageLimit ? { label: 'Age Limit', value: selectedJob.ageLimit } : null,
      selectedJob.applicationMode ? { label: 'Application Mode', value: selectedJob.applicationMode } : null,
      selectedJob.postedDate ? { label: 'Published Date', value: formatJobDateLabel(selectedJob.postedDate), mono: true } : null,
      selectedJob.lastDate ? { label: isConference ? 'Registration / Submission Last Date' : 'Online / Application Last Date', value: formatJobDateLabel(selectedJob.lastDate), mono: true, emphasize: true } : null,
      selectedJob.hardCopyLastDate ? { label: 'Hard Copy / Postal Last Date', value: formatJobDateLabel(selectedJob.hardCopyLastDate), mono: true } : null,
      selectedJob.eventDate ? { label: isConference ? 'Event / Conference Date' : 'Walk-in / Interview Date', value: formatJobDateLabel(selectedJob.eventDate), mono: true } : null,
    ].filter(Boolean) as { label: string; value: string; mono?: boolean; emphasize?: boolean }[];

    return (
      <div className="space-y-5 pb-10 animate-in fade-in duration-150">
        {/* Top Detail Header */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleBackToList}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>All LIS Jobs &amp; Events</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border text-[11px] font-semibold ${catMeta.badgeClass}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${catMeta.dotClass}`} />
                {catMeta.label}
              </span>
              {renderDeadlineBadge(selectedJob)}
            </div>
          </div>

          <div className="space-y-1">
            <p className="text-xs font-semibold text-indigo-600">
              {selectedJob.organization}
              {selectedJob.organizationType ? ` · ${selectedJob.organizationType}` : ''}
            </p>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight leading-snug">
              {selectedJob.title}
            </h1>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 pt-1">
              {(selectedJob.location || selectedJob.state) && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                  {[selectedJob.location, selectedJob.state].filter(Boolean).join(', ')}
                </span>
              )}
              {selectedJob.applicationMode && (
                <span>Mode: <strong className="text-slate-700">{selectedJob.applicationMode}</strong></span>
              )}
              {selectedJob.viewsCount > 0 && (
                <span className="font-mono text-[11px] text-slate-400">
                  {selectedJob.viewsCount.toLocaleString()} views
                </span>
              )}
            </div>
          </div>
        </div>

        {/* 2-Column Content & Sticky Links */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Structured Key Table & Sections */}
          <div className="lg:col-span-8 space-y-5">
            {/* Key Details Table */}
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 sm:px-5 py-3 border-b border-slate-100 bg-slate-50/60">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Key Recruitment Details
                </h2>
              </div>
              <div className="divide-y divide-slate-100">
                {specRows.map((row) => (
                  <div
                    key={row.label}
                    className="px-4 sm:px-5 py-2.5 grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-4 text-xs"
                  >
                    <dt className="sm:col-span-4 font-medium text-slate-500">{row.label}</dt>
                    <dd
                      className={`sm:col-span-8 ${row.mono ? 'font-mono' : ''} ${
                        row.emphasize ? 'font-bold text-slate-900' : 'font-semibold text-slate-800'
                      }`}
                    >
                      {row.value}
                    </dd>
                  </div>
                ))}
              </div>
            </section>

            {/* Summary / Overview */}
            {selectedJob.summary && (
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
                <h2 className="text-sm font-bold text-slate-900">Overview</h2>
                <div className="text-xs sm:text-[13.5px] text-slate-600 leading-relaxed whitespace-pre-line">
                  {selectedJob.summary}
                </div>
              </section>
            )}

            {/* Eligibility & Qualifications */}
            {selectedJob.eligibilityDetails && (
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
                <h2 className="text-sm font-bold text-slate-900">Eligibility &amp; Qualifications</h2>
                <div className="text-xs sm:text-[13.5px] text-slate-600 leading-relaxed whitespace-pre-line">
                  {selectedJob.eligibilityDetails}
                </div>
              </section>
            )}

            {/* How to Apply */}
            {selectedJob.howToApply && (
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
                <h2 className="text-sm font-bold text-slate-900">
                  {isConference ? 'Registration & Submission Process' : 'How to Apply'}
                </h2>
                <div className="text-xs sm:text-[13.5px] text-slate-600 leading-relaxed whitespace-pre-line">
                  {selectedJob.howToApply}
                </div>
              </section>
            )}
          </div>

          {/* Right: Sticky Official Links & Related Mock Test */}
          <aside className="lg:col-span-4 space-y-4 lg:sticky lg:top-20">
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Official Links &amp; Actions
              </h2>

              <div className="space-y-2">
                {selectedJob.applyUrl && (
                  <a
                    href={selectedJob.applyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                  >
                    <span>{isConference ? 'Register / Submit Online' : 'Apply Online'}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}

                {selectedJob.officialPdfUrl && (
                  <a
                    href={selectedJob.officialPdfUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full px-4 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Official Notification PDF</span>
                    <ExternalLink className="w-3 h-3 opacity-80" />
                  </a>
                )}

                {selectedJob.officialWebsiteUrl && (
                  <a
                    href={selectedJob.officialWebsiteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full px-4 py-2 rounded-lg bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                  >
                    <Globe className="w-3.5 h-3.5 text-slate-500" />
                    <span>Official Website</span>
                    <ExternalLink className="w-3 h-3 text-slate-400" />
                  </a>
                )}

                {selectedJob.applicationFormUrl && (
                  <a
                    href={selectedJob.applicationFormUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full px-4 py-2 rounded-lg bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5 text-slate-500" />
                    <span>{isConference ? 'Download Brochure' : 'Download Application Form'}</span>
                  </a>
                )}

                <button
                  type="button"
                  onClick={(e) => handleShareJob(e, selectedJob)}
                  className={`w-full px-4 py-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    copiedId === selectedJob.id
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                      : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'
                  }`}
                >
                  {copiedId === selectedJob.id ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Copied for WhatsApp / Telegram</span>
                    </>
                  ) : (
                    <>
                      <Share2 className="w-3.5 h-3.5 text-slate-500" />
                      <span>Copy &amp; Share Job Alert</span>
                    </>
                  )}
                </button>
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed pt-2 border-t border-slate-100">
                Always verify final dates, fee details, and corrigenda directly from the official notification PDF before applying.
              </p>
            </div>

            {/* Optional Linked Evalnium Mock Test Card */}
            {linkedQuiz && (
              <div className="bg-white border border-indigo-200/80 rounded-xl p-4 sm:p-5 space-y-3">
                <div className="space-y-1">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-indigo-600">
                    Related Practice Paper
                  </span>
                  <h3 className="text-sm font-bold text-slate-900 leading-snug">
                    {linkedQuiz.title}
                  </h3>
                  <div className="flex items-center gap-3 text-[11px] font-mono text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <BookOpen className="w-3 h-3" />
                      {linkedQuiz.questionCount ?? linkedQuiz.questions.length} Qs
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {linkedQuiz.timeLimitMinutes > 0 ? `${linkedQuiz.timeLimitMinutes} min` : 'Untimed'}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectQuiz(linkedQuiz)}
                  className="w-full px-3.5 py-2 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200/80 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <span>Practice Related Mock Test</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </aside>
        </div>
      </div>
    );
  }

  // =========================================================================
  // MAIN JOBS BOARD (/jobs)
  // =========================================================================
  return (
    <div className="space-y-4 sm:space-y-5 pb-10">
      {/* Unified Header Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2 rounded-lg border border-slate-200 bg-slate-50 text-indigo-600 shrink-0">
            <Briefcase className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight truncate">
              LIS Jobs, Notifications &amp; Events
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Verified librarian vacancies, IIT/NIT traineeships, admissions, and LIS conferences across India
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 text-[11px] font-mono">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80 font-semibold">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            {activeJobsCount} Active
          </span>
          {closingSoonCount > 0 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200/80 font-semibold">
              {closingSoonCount} Closing This Week
            </span>
          )}
        </div>
      </div>

      {/* Category Tabs + Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 space-y-3">
        {/* Category Strip */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 max-w-full">
            <button
              type="button"
              onClick={() => setActiveCategory('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeCategory === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-50 hover:bg-slate-100 text-slate-600 border border-slate-200/80'
              }`}
            >
              All ({categoryCounts.all})
            </button>
            {CATEGORY_ORDER.map((cat) => {
              const meta = JOB_CATEGORY_META[cat];
              const isActive = activeCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setActiveCategory(cat)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 ${
                    isActive
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-50 hover:bg-slate-100 text-slate-600 border border-slate-200/80'
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-white' : meta.dotClass}`} />
                  <span>{meta.label}</span>
                  <span className={`text-[10.5px] font-mono ${isActive ? 'text-slate-300' : 'text-slate-400'}`}>
                    {categoryCounts[cat]}
                  </span>
                </button>
              );
            })}
          </div>

          {expiredJobsCount > 0 && (
            <button
              type="button"
              onClick={() => setShowExpired((prev) => !prev)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                showExpired
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white hover:bg-slate-50 text-slate-600 border-slate-200'
              }`}
            >
              {showExpired ? 'Showing Expired Archive' : `Expired Archive (${expiredJobsCount})`}
            </button>
          )}
        </div>

        {/* 5-Way Compact Filter Bar */}
        <div className="pt-2.5 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
          {/* Search */}
          <div className="relative lg:col-span-4">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search post, institute, city, or advt no..."
              aria-label="Search LIS jobs"
              className="w-full pl-8 pr-8 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:bg-white focus:border-indigo-500"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* State Filter */}
          <select
            value={selectedState}
            onChange={(e) => setSelectedState(e.target.value)}
            aria-label="Filter by state"
            className="lg:col-span-2 px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none focus:bg-white focus:border-indigo-500 cursor-pointer"
          >
            <option value="All">All States</option>
            {availableStates.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          {/* Qualification Filter */}
          <select
            value={selectedQualification}
            onChange={(e) => setSelectedQualification(e.target.value)}
            aria-label="Filter by qualification"
            className="lg:col-span-2 px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none focus:bg-white focus:border-indigo-500 cursor-pointer"
          >
            <option value="All">All Qualifications</option>
            {QUALIFICATION_OPTIONS.map((q) => (
              <option key={q} value={q}>
                {q}
              </option>
            ))}
          </select>

          {/* Mode Filter */}
          <select
            value={selectedMode}
            onChange={(e) => setSelectedMode(e.target.value)}
            aria-label="Filter by application mode"
            className="lg:col-span-2 px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none focus:bg-white focus:border-indigo-500 cursor-pointer"
          >
            <option value="All">All Modes</option>
            {APPLICATION_MODES.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          {/* Sort */}
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'newest' | 'closing_soon')}
            aria-label="Sort listings"
            className="lg:col-span-2 px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none focus:bg-white focus:border-indigo-500 cursor-pointer"
          >
            <option value="newest">Newest First</option>
            <option value="closing_soon">Closing Soonest</option>
          </select>
        </div>
      </div>

      {/* Listings Body */}
      {loading || loadingDetail ? (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="p-4 sm:p-5 animate-pulse flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-2 flex-1">
                <div className="h-3 w-40 bg-slate-100 rounded" />
                <div className="h-4 w-72 bg-slate-200/80 rounded" />
                <div className="h-3 w-56 bg-slate-100 rounded" />
              </div>
              <div className="h-8 w-28 bg-slate-100 rounded-lg" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="bg-white border border-rose-200 rounded-xl p-6 text-center text-xs text-rose-700 font-medium">
          {error}
        </div>
      ) : filteredJobs.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
          <Briefcase className="w-7 h-7 text-slate-300 mx-auto" />
          <h2 className="text-sm font-bold text-slate-900">
            {jobs.length === 0 ? 'No listings published yet' : 'No matching vacancies found'}
          </h2>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {jobs.length === 0
              ? 'New Library & Information Science vacancies, traineeships, and conferences will appear here as soon as they are posted.'
              : 'Try clearing your search or switching category, state, or qualification filters.'}
          </p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
          {filteredJobs.map((job) => {
            const catMeta = JOB_CATEGORY_META[job.category] || JOB_CATEGORY_META.govt_permanent;
            return (
              <article
                key={job.id}
                onClick={() => handleOpenJob(job)}
                className="p-4 sm:px-5 flex flex-col md:flex-row md:items-center justify-between gap-3.5 hover:bg-slate-50/80 transition-colors cursor-pointer group"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  {/* Top micro-row: Organization · Location · Category */}
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    {job.isFeatured && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200/80 font-semibold">
                        <Pin className="w-2.5 h-2.5" />
                        Featured
                      </span>
                    )}
                    <span className="font-semibold text-slate-600">{job.organization}</span>
                    {(job.location || job.state) && (
                      <>
                        <span className="text-slate-300">·</span>
                        <span className="inline-flex items-center gap-1 text-slate-500">
                          <MapPin className="w-3 h-3 text-slate-400" />
                          {job.location || job.state}
                        </span>
                      </>
                    )}
                    <span className="text-slate-300">·</span>
                    <span className="inline-flex items-center gap-1 font-medium text-slate-500">
                      <span className={`w-1.5 h-1.5 rounded-full ${catMeta.dotClass}`} />
                      {catMeta.shortLabel}
                    </span>
                  </div>

                  {/* Title */}
                  <h2 className="text-sm sm:text-[15px] font-bold text-slate-900 group-hover:text-indigo-600 transition-colors leading-snug">
                    {job.title}
                  </h2>

                  {/* Structured Chips */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                    {job.qualification && (
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                        {job.qualification}
                      </span>
                    )}
                    {job.payScale && (
                      <span className="px-2 py-0.5 rounded bg-slate-50 border border-slate-200/80 text-slate-700 font-mono">
                        {job.payScale}
                      </span>
                    )}
                    {job.vacanciesCount && (
                      <span className="px-2 py-0.5 rounded bg-slate-50 border border-slate-200/80 text-slate-600 font-medium">
                        {job.vacanciesCount}
                      </span>
                    )}
                    {job.applicationMode && (
                      <span className="px-2 py-0.5 rounded bg-slate-50 border border-slate-200/80 text-slate-500">
                        {job.applicationMode}
                      </span>
                    )}
                    {job.eventDate && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-50 border border-slate-200/80 text-slate-600 font-mono">
                        <Calendar className="w-3 h-3 text-slate-400" />
                        {formatJobDateLabel(job.eventDate)}
                      </span>
                    )}
                  </div>
                </div>

                {/* Right: Deadline + Actions */}
                <div className="flex flex-wrap sm:flex-nowrap items-center justify-between md:justify-end gap-2 shrink-0">
                  {renderDeadlineBadge(job)}

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={(e) => handleShareJob(e, job)}
                      title="Copy formatted WhatsApp/Telegram job alert"
                      className={`p-2 rounded-lg border transition-colors cursor-pointer ${
                        copiedId === job.id
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                          : 'bg-white hover:bg-slate-100 border-slate-200 text-slate-500 hover:text-slate-800'
                      }`}
                      aria-label="Share job"
                    >
                      {copiedId === job.id ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
                    </button>

                    <span className="px-3 py-1.5 rounded-lg bg-slate-900 group-hover:bg-indigo-600 text-white text-xs font-semibold inline-flex items-center gap-1 transition-colors">
                      <span>Details</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
