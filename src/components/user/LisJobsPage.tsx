import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  ChevronLeft,
  BookOpen,
  Clock,
  Pin,
  Bookmark,
  SlidersHorizontal,
  GraduationCap,
  Banknote,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { Quiz } from '../../types/quiz';
import {
  type LisJob,
  type LisJobCategoryRecord,
  DEFAULT_JOB_CATEGORIES,
  resolveJobCategoryMeta,
  QUALIFICATION_OPTIONS,
  APPLICATION_MODES,
  formatJobDateLabel,
  getDaysRemaining,
  isRecentlyPosted,
  buildJobShareText,
} from '../../types/job';

interface LisJobsPageProps {
  initialSlug?: string | null;
  quizzes: Quiz[];
  onSelectQuiz: (quiz: Quiz) => void;
  onSyncJobUrl: (slug: string | null) => void;
  onRequireAuth?: () => void;
}

const ITEMS_PER_PAGE = 10;

function readInitialQueryParams() {
  if (typeof window === 'undefined') return { tab: 'all', status: 'active' as 'active' | 'expired' | 'saved' };
  const params = new URLSearchParams(window.location.search);
  const tab = (params.get('tab') || 'all').trim().toLowerCase() || 'all';
  const rawStatus = (params.get('status') || '').trim().toLowerCase();
  const status: 'active' | 'expired' | 'saved' = rawStatus === 'expired' ? 'expired' : rawStatus === 'saved' ? 'saved' : 'active';
  return { tab, status };
}

export const LisJobsPage: React.FC<LisJobsPageProps> = ({
  initialSlug,
  quizzes,
  onSelectQuiz,
  onSyncJobUrl,
  onRequireAuth,
}) => {
  const { currentUser } = useAuth();
  const initialQuery = useMemo(() => readInitialQueryParams(), []);
  const lastTrackedViewRef = useRef<string | null>(null);

  const [categories, setCategories] = useState<LisJobCategoryRecord[]>(DEFAULT_JOB_CATEGORIES);
  const [jobs, setJobs] = useState<LisJob[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedJob, setSelectedJob] = useState<LisJob | null>(null);
  const [loadingDetail, setLoadingDetail] = useState<boolean>(false);

  const [activeCategory, setActiveCategory] = useState<string>(initialQuery.tab);
  const [statusMode, setStatusMode] = useState<'active' | 'expired' | 'saved'>(initialQuery.status);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [selectedState, setSelectedState] = useState<string>('All');
  const [selectedQualification, setSelectedQualification] = useState<string>('All');
  const [selectedMode, setSelectedMode] = useState<string>('All');
  const [sortBy, setSortBy] = useState<'newest' | 'closing_soon'>('newest');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState<boolean>(false);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [savedJobIds, setSavedJobIds] = useState<string[]>([]);

  const trackJobEvent = (jobId: string, eventType: 'view' | 'click_apply' | 'click_pdf' | 'click_website' | 'click_form' | 'share') => {
    if (!jobId) return;
    fetch(`/api/jobs/${encodeURIComponent(jobId)}/track`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      keepalive: true,
      body: JSON.stringify({ eventType }),
    }).catch(() => {});
  };

  // Load account-synced MySQL bookmarks when signed in; clear when signed out
  useEffect(() => {
    if (!currentUser) {
      setSavedJobIds([]);
      return;
    }
    let active = true;
    fetch('/api/jobs/bookmarks/me', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.authenticated || !Array.isArray(data.jobIds)) return;
        setSavedJobIds(data.jobIds);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [currentUser]);

  const toggleSaveJob = (e: React.MouseEvent, jobId: string) => {
    e.stopPropagation();
    if (!currentUser) {
      if (onRequireAuth) {
        onRequireAuth();
      } else {
        alert('Please sign in to save jobs to your Evalnium account.');
      }
      return;
    }
    const alreadySaved = savedJobIds.includes(jobId);
    const next = alreadySaved ? savedJobIds.filter((id) => id !== jobId) : [...savedJobIds, jobId];
    setSavedJobIds(next);

    fetch(`/api/jobs/${encodeURIComponent(jobId)}/bookmark`, {
      method: alreadySaved ? 'DELETE' : 'POST',
      credentials: 'include',
    }).catch(() => {});
  };

  // Sync ?tab= and ?status= in browser URL when on list view
  const syncListQueryUrl = (nextCategory: string, nextStatus: 'active' | 'expired' | 'saved') => {
    if (typeof window === 'undefined' || selectedJob) return;
    const params = new URLSearchParams();
    if (nextCategory && nextCategory !== 'all') params.set('tab', nextCategory);
    if (nextStatus !== 'active') params.set('status', nextStatus);
    const qs = params.toString();
    const target = qs ? `/jobs?${qs}` : '/jobs';
    if (window.location.pathname + window.location.search !== target) {
      window.history.replaceState({ path: target }, '', target);
    }
  };

  // Fetch dynamic categories + published jobs
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([
      fetch('/api/job-categories').then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch('/api/jobs?status=all').then((r) => {
        if (!r.ok) throw new Error('Failed to load listings');
        return r.json();
      }),
    ])
      .then(([catData, jobsData]) => {
        if (!active) return;
        if (catData?.categories && Array.isArray(catData.categories) && catData.categories.length > 0) {
          setCategories(catData.categories);
        }
        setJobs(Array.isArray(jobsData.jobs) ? jobsData.jobs : []);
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

  // Resolve initialSlug (/jobs/:slug) and track view ONCE per job open
  useEffect(() => {
    if (!initialSlug) {
      setSelectedJob((prev) => {
        if (prev) {
          const restoreY = listScrollYRef.current;
          window.requestAnimationFrame(() => {
            window.scrollTo({ top: restoreY, left: 0, behavior: 'instant' as ScrollBehavior });
          });
        }
        return null;
      });
      lastTrackedViewRef.current = null;
      return;
    }
    const existing = jobs.find((j) => j.slug === initialSlug || j.id === initialSlug);
    if (existing) {
      setSelectedJob(existing);
      if (lastTrackedViewRef.current !== existing.id) {
        lastTrackedViewRef.current = existing.id;
        trackJobEvent(existing.id, 'view');
      }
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
          if (lastTrackedViewRef.current !== data.job.id) {
            lastTrackedViewRef.current = data.job.id;
            trackJobEvent(data.job.id, 'view');
          }
        }
      })
      .finally(() => {
        if (active) setLoadingDetail(false);
      });
    return () => {
      active = false;
    };
  }, [initialSlug, jobs]);

  // Reset pagination whenever filters/tabs change
  useEffect(() => {
    setCurrentPage(1);
  }, [activeCategory, statusMode, searchTerm, selectedState, selectedQualification, selectedMode, sortBy]);

  const handleSelectCategory = (catSlug: string) => {
    setActiveCategory(catSlug);
    syncListQueryUrl(catSlug, statusMode);
  };

  const handleSelectStatus = (nextStatus: 'active' | 'expired' | 'saved') => {
    setStatusMode(nextStatus);
    syncListQueryUrl(activeCategory, nextStatus);
  };

  const listScrollYRef = useRef<number>(0);

  const handleOpenJob = (job: LisJob) => {
    listScrollYRef.current = window.scrollY;
    setSelectedJob(job);
    if (lastTrackedViewRef.current !== job.id) {
      lastTrackedViewRef.current = job.id;
      trackJobEvent(job.id, 'view');
    }
    onSyncJobUrl(job.slug || job.id);
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
    });
  };

  const handleBackToList = () => {
    setSelectedJob(null);
    lastTrackedViewRef.current = null;
    onSyncJobUrl(null);
    const restoreY = listScrollYRef.current;
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: restoreY, left: 0, behavior: 'instant' as ScrollBehavior });
    });
    setTimeout(() => syncListQueryUrl(activeCategory, statusMode), 0);
  };

  const handleShareJob = async (e: React.MouseEvent, job: LisJob) => {
    e.stopPropagation();
    trackJobEvent(job.id, 'share');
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
  const savedValidCount = useMemo(() => jobs.filter((j) => savedJobIds.includes(j.id)).length, [jobs, savedJobIds]);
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
    return Array.from(set).sort((a, b) => {
      if (a === 'All India') return -1;
      if (b === 'All India') return 1;
      if (a === 'International / Abroad') return -1;
      if (b === 'International / Abroad') return 1;
      return a.localeCompare(b);
    });
  }, [jobs]);

  const availableModes = useMemo(() => {
    const set = new Set<string>(APPLICATION_MODES);
    jobs.forEach((j) => {
      if (j.applicationMode && j.applicationMode.trim()) set.add(j.applicationMode.trim());
    });
    return Array.from(set);
  }, [jobs]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: 0 };
    categories.forEach((c) => {
      counts[c.slug] = 0;
    });
    jobs.forEach((j) => {
      const matchesStatus =
        statusMode === 'saved'
          ? savedJobIds.includes(j.id)
          : statusMode === 'expired'
            ? j.isExpired
            : !j.isExpired;
      if (matchesStatus) {
        counts.all++;
        counts[j.category] = (counts[j.category] || 0) + 1;
      }
    });
    return counts;
  }, [jobs, categories, statusMode, savedJobIds]);

  const activeFiltersCount = useMemo(() => {
    let n = 0;
    if (selectedState !== 'All') n++;
    if (selectedQualification !== 'All') n++;
    if (selectedMode !== 'All') n++;
    if (sortBy !== 'newest') n++;
    return n;
  }, [selectedState, selectedQualification, selectedMode, sortBy]);

  const filteredJobs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = jobs.filter((job) => {
      if (statusMode === 'saved') {
        if (!savedJobIds.includes(job.id)) return false;
      } else if (statusMode === 'expired') {
        if (!job.isExpired) return false;
      } else if (job.isExpired) {
        return false;
      }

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
        const hay = `${job.title} ${job.organization} ${job.location} ${job.state} ${job.country || ''} ${job.advtNumber} ${job.qualification} ${job.summary}`.toLowerCase();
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
  }, [jobs, statusMode, savedJobIds, activeCategory, selectedState, selectedQualification, selectedMode, searchTerm, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredJobs.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedJobs = useMemo(() => {
    const start = (safePage - 1) * ITEMS_PER_PAGE;
    return filteredJobs.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredJobs, safePage]);

  const goToPage = (page: number) => {
    const clamped = Math.max(1, Math.min(page, totalPages));
    setCurrentPage(clamped);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const renderDeadlineBadge = (job: LisJob) => {
    const refDate = job.lastDate || job.eventDate;
    if (!refDate) {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-[11px] font-medium text-slate-500">
          Open / Rolling
        </span>
      );
    }
    const days = getDaysRemaining(refDate);
    if (job.isExpired || (days !== null && days < 0)) {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-medium text-slate-500">
          Closed · {formatJobDateLabel(refDate)}
        </span>
      );
    }
    if (days === 0) {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-[11px] font-semibold text-rose-700">
          Closes Today
        </span>
      );
    }
    if (days !== null && days <= 5) {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-800">
          {days} {days === 1 ? 'day' : 'days'} left · {formatJobDateLabel(refDate)}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-[11px] font-medium text-slate-600 font-mono">
        {formatJobDateLabel(refDate)}
      </span>
    );
  };

  // =========================================================================
  // DEDICATED DETAIL VIEW (/jobs/:slug)
  // =========================================================================
  if (selectedJob) {
    const catMeta = resolveJobCategoryMeta(selectedJob.category, categories);
    const linkedQuiz = selectedJob.linkedQuizId
      ? quizzes.find((q) => q.id === selectedJob.linkedQuizId || q.slug === selectedJob.linkedQuizId)
      : undefined;
    const isConference = catMeta.schemaType === 'Event' || selectedJob.category === 'conference_event';
    const isSaved = savedJobIds.includes(selectedJob.id);

    const displayLocation =
      selectedJob.state === 'International / Abroad'
        ? [selectedJob.location, selectedJob.country || 'International'].filter(Boolean).join(', ')
        : [selectedJob.location, selectedJob.state].filter(Boolean).join(', ') || 'All India';

    const specRows = [
      { label: 'Organization', value: selectedJob.organization },
      { label: 'Category', value: catMeta.label },
      selectedJob.advtNumber ? { label: 'Advertisement No.', value: selectedJob.advtNumber, mono: true } : null,
      { label: selectedJob.state === 'International / Abroad' ? 'Location / Country' : 'Location / State', value: displayLocation },
      selectedJob.vacanciesCount ? { label: 'Total Posts', value: selectedJob.vacanciesCount } : null,
      selectedJob.qualification ? { label: 'Qualification', value: selectedJob.qualification } : null,
      selectedJob.payScale ? { label: 'Pay Scale / Stipend', value: selectedJob.payScale } : null,
      selectedJob.applicationFee ? { label: 'Application Fee', value: selectedJob.applicationFee } : null,
      selectedJob.ageLimit ? { label: 'Age Limit', value: selectedJob.ageLimit } : null,
      selectedJob.applicationMode ? { label: 'Application Mode', value: selectedJob.applicationMode } : null,
      selectedJob.postedDate ? { label: 'Published Date', value: formatJobDateLabel(selectedJob.postedDate), mono: true } : null,
      selectedJob.lastDate ? { label: isConference ? 'Registration / Paper Last Date' : 'Online / Application Last Date', value: formatJobDateLabel(selectedJob.lastDate), mono: true, emphasize: true } : null,
      selectedJob.hardCopyLastDate ? { label: 'Hard Copy / Postal Last Date', value: formatJobDateLabel(selectedJob.hardCopyLastDate), mono: true } : null,
      selectedJob.eventDate ? { label: isConference ? 'Event / Conference Date' : 'Walk-in / Interview Date', value: formatJobDateLabel(selectedJob.eventDate), mono: true } : null,
    ].filter(Boolean) as { label: string; value: string; mono?: boolean; emphasize?: boolean }[];

    const relatedJobs = jobs
      .filter((j) => j.id !== selectedJob.id && !j.isExpired)
      .sort((a, b) => {
        const scoreA = (a.category === selectedJob.category ? 2 : 0) + (a.state === selectedJob.state ? 1 : 0);
        const scoreB = (b.category === selectedJob.category ? 2 : 0) + (b.state === selectedJob.state ? 1 : 0);
        return scoreB - scoreA;
      })
      .slice(0, 3);

    return (
      <div className="space-y-4 sm:space-y-5 pb-10 animate-in fade-in duration-150">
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
            <h1 className="text-base sm:text-xl font-bold text-slate-900 tracking-tight leading-snug">
              {selectedJob.title}
            </h1>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 pt-1">
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-slate-400" />
                {displayLocation}
              </span>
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
          <div className="lg:col-span-8 space-y-4">
            {/* Key Details Table */}
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 sm:px-5 py-2.5 border-b border-slate-100 bg-slate-50/60">
                <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Key Recruitment Details
                </h2>
              </div>
              <div className="divide-y divide-slate-100">
                {specRows.map((row) => (
                  <div key={row.label} className="px-4 sm:px-5 py-2.5 grid grid-cols-1 sm:grid-cols-12 gap-0.5 sm:gap-4 text-xs">
                    <dt className="sm:col-span-4 font-medium text-slate-500">{row.label}</dt>
                    <dd className={`sm:col-span-8 ${row.mono ? 'font-mono' : ''} ${row.emphasize ? 'font-bold text-slate-900' : 'font-semibold text-slate-800'}`}>
                      {row.value}
                    </dd>
                  </div>
                ))}
              </div>
            </section>

            {/* Category-wise Post Breakdown Table */}
            {selectedJob.postsBreakdown && selectedJob.postsBreakdown.length > 0 && (
              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 sm:px-5 py-2.5 border-b border-slate-100 bg-slate-50/60">
                  <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Category-wise Vacancy Breakdown
                  </h2>
                </div>
                <div className="p-4 sm:p-5 grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2.5">
                  {selectedJob.postsBreakdown.map((row, idx) => (
                    <div key={`${row.label}-${idx}`} className="p-2.5 rounded-lg border border-slate-200/80 bg-slate-50/60 text-center">
                      <span className="block text-[10.5px] font-semibold text-slate-500 uppercase">{row.label}</span>
                      <span className="block text-sm font-bold font-mono text-slate-900 mt-0.5">{row.count}</span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Category-wise Application Fee Table */}
            {selectedJob.feeBreakdown && selectedJob.feeBreakdown.length > 0 && (
              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 sm:px-5 py-2.5 border-b border-slate-100 bg-slate-50/60">
                  <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Application Fee Structure
                  </h2>
                </div>
                <div className="divide-y divide-slate-100">
                  {selectedJob.feeBreakdown.map((row, idx) => (
                    <div key={`${row.label}-${idx}`} className="px-4 sm:px-5 py-2.5 flex items-center justify-between gap-4 text-xs">
                      <span className="font-medium text-slate-600">{row.label}</span>
                      <span className="font-mono font-bold text-slate-900">{row.amount}</span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {selectedJob.summary && (
              <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-2">
                <h2 className="text-sm font-bold text-slate-900">Overview</h2>
                <div className="text-xs sm:text-[13.5px] text-slate-600 leading-relaxed whitespace-pre-line">
                  {selectedJob.summary}
                </div>
              </section>
            )}

            {selectedJob.eligibilityDetails && (
              <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-2">
                <h2 className="text-sm font-bold text-slate-900">Eligibility &amp; Qualifications</h2>
                <div className="text-xs sm:text-[13.5px] text-slate-600 leading-relaxed whitespace-pre-line">
                  {selectedJob.eligibilityDetails}
                </div>
              </section>
            )}

            {(selectedJob.selectionProcess || selectedJob.appointmentPeriod) && (
              <section
                className={`bg-white border border-slate-200 rounded-xl p-4 sm:p-5 grid grid-cols-1 ${
                  selectedJob.selectionProcess && selectedJob.appointmentPeriod ? 'sm:grid-cols-2' : ''
                } gap-4`}
              >
                {selectedJob.selectionProcess && (
                  <div className="space-y-1">
                    <h2 className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">Selection Process</h2>
                    <p className="text-xs sm:text-[13.5px] font-semibold text-slate-800 leading-relaxed">
                      {selectedJob.selectionProcess}
                    </p>
                  </div>
                )}
                {selectedJob.appointmentPeriod && (
                  <div className="space-y-1">
                    <h2 className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Appointment Period / Tenure</h2>
                    <p className="text-xs sm:text-[13.5px] font-semibold text-slate-800 leading-relaxed">
                      {selectedJob.appointmentPeriod}
                    </p>
                  </div>
                )}
              </section>
            )}

            {selectedJob.requiredDocuments && (
              <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-2">
                <h2 className="text-sm font-bold text-slate-900">Required Documents</h2>
                <ul className="space-y-1.5 text-xs sm:text-[13.5px] text-slate-600 leading-relaxed">
                  {selectedJob.requiredDocuments
                    .split('\n')
                    .map((line) => line.trim())
                    .filter(Boolean)
                    .map((doc, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0" />
                        <span>{doc}</span>
                      </li>
                    ))}
                </ul>
              </section>
            )}

            {selectedJob.howToApply && (
              <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-2">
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
              <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Official Links &amp; Actions
              </h2>

              <div className="space-y-2">
                {selectedJob.applyUrl && (
                  <a
                    href={selectedJob.applyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => trackJobEvent(selectedJob.id, 'click_apply')}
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
                    onClick={() => trackJobEvent(selectedJob.id, 'click_pdf')}
                    className="w-full px-4 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors shadow-2xs"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Official Notification PDF</span>
                    <ExternalLink className="w-3 h-3 opacity-85" />
                  </a>
                )}

                {selectedJob.officialWebsiteUrl && (
                  <a
                    href={selectedJob.officialWebsiteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => trackJobEvent(selectedJob.id, 'click_website')}
                    className="w-full px-4 py-2 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                  >
                    <Globe className="w-3.5 h-3.5 text-sky-600" />
                    <span>Official Website</span>
                    <ExternalLink className="w-3 h-3 text-sky-500" />
                  </a>
                )}

                {selectedJob.applicationFormUrl && (
                  <a
                    href={selectedJob.applicationFormUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => trackJobEvent(selectedJob.id, 'click_form')}
                    className="w-full px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors shadow-2xs"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{isConference ? 'Download Brochure' : 'Download Application Form'}</span>
                  </a>
                )}

                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={(e) => toggleSaveJob(e, selectedJob.id)}
                    className={`px-3 py-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      isSaved
                        ? 'bg-amber-500 border-amber-500 text-white shadow-2xs'
                        : 'bg-amber-50 hover:bg-amber-100 border-amber-200 text-amber-800'
                    }`}
                  >
                    <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-white text-white' : 'text-amber-600'}`} />
                    <span>{isSaved ? 'Saved' : 'Save Job'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => handleShareJob(e, selectedJob)}
                    className={`px-3 py-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      copiedId === selectedJob.id
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                        : 'bg-violet-50 hover:bg-violet-100 border-violet-200 text-violet-800'
                    }`}
                  >
                    {copiedId === selectedJob.id ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Share2 className="w-3.5 h-3.5 text-violet-600" />}
                    <span>{copiedId === selectedJob.id ? 'Copied' : 'Share'}</span>
                  </button>
                </div>
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed pt-2 border-t border-slate-100">
                Verify final dates, fee details, and corrigenda directly from the official notification PDF before applying.
              </p>
            </div>

            {linkedQuiz ? (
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
            ) : quizzes.filter((q) => q.isPublished).length > 0 ? (() => {
              const recommended = quizzes.filter((q) => q.isPublished).slice(0, 2);
              return (
                <div className="bg-white border border-indigo-200/80 rounded-xl p-4 sm:p-5 space-y-3">
                  <div className="space-y-1">
                    <span className="text-[10.5px] font-bold uppercase tracking-wider text-indigo-600">
                      Prepare for This LIS Post
                    </span>
                    <h3 className="text-sm font-bold text-slate-900 leading-snug">
                      Practice Free NTA-Style LIS CBT Mock Tests
                    </h3>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      Test your readiness with timed PYQs, instant scorecards &amp; Mistake Notebook.
                    </p>
                  </div>
                  <div className="space-y-2">
                    {recommended.map((rq) => (
                      <button
                        key={rq.id}
                        type="button"
                        onClick={() => onSelectQuiz(rq)}
                        className="w-full text-left px-3 py-2 rounded-lg bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 truncate">{rq.title}</div>
                          <div className="text-[10.5px] text-slate-500 font-mono">
                            {rq.questionCount ?? rq.questions.length} Qs · {rq.timeLimitMinutes > 0 ? `${rq.timeLimitMinutes} min` : 'Untimed'}
                          </div>
                        </div>
                        <ChevronRight className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              );
            })() : null}
          </aside>
        </div>

        {/* Related Active Jobs Strip */}
        {relatedJobs.length > 0 && (
          <section className="space-y-2.5 pt-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Related Active Openings
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {relatedJobs.map((rj) => {
                const rMeta = resolveJobCategoryMeta(rj.category, categories);
                return (
                  <button
                    key={rj.id}
                    type="button"
                    onClick={() => handleOpenJob(rj)}
                    className="bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-3.5 text-left space-y-1.5 transition-all hover:shadow-xs cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2 text-[10.5px]">
                      <span className="font-semibold text-slate-500 truncate">{rj.organization}</span>
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${rMeta.dotClass}`} />
                    </div>
                    <h3 className="text-xs font-bold text-slate-900 line-clamp-2 leading-snug">{rj.title}</h3>
                    <div className="flex items-center justify-between gap-2 pt-1 text-[11px] font-mono text-slate-500">
                      <span className="truncate">{rj.location || rj.state}</span>
                      <span className="shrink-0">{rj.lastDate ? formatJobDateLabel(rj.lastDate) : 'Open'}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>
    );
  }

  // =========================================================================
  // MAIN JOBS BOARD (/jobs)
  // =========================================================================
  return (
    <div className="space-y-3.5 sm:space-y-4 pb-10">
      {/* Compact Unified Header Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div className="p-2 rounded-lg border border-slate-200 bg-slate-50 text-indigo-600 shrink-0">
            <Briefcase className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-lg font-bold text-slate-900 tracking-tight truncate">
              LIS Jobs, Notifications &amp; Events
            </h1>
            <p className="text-[11px] sm:text-xs text-slate-500 truncate">
              Librarian vacancies, IIT/NIT traineeships, admissions &amp; LIS conferences
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0 text-[11px] font-mono">
          <button
            type="button"
            onClick={() => handleSelectStatus('active')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border font-semibold transition-colors cursor-pointer ${
              statusMode === 'active'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            {activeJobsCount} Active
          </button>
          {closingSoonCount > 0 && statusMode === 'active' && (
            <button
              type="button"
              onClick={() => setSortBy('closing_soon')}
              className="inline-flex items-center px-2.5 py-1 rounded-full bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200/80 font-semibold cursor-pointer transition-colors"
            >
              {closingSoonCount} Closing Soon
            </button>
          )}
          {savedValidCount > 0 && (
            <button
              type="button"
              onClick={() => handleSelectStatus(statusMode === 'saved' ? 'active' : 'saved')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border font-semibold transition-colors cursor-pointer ${
                statusMode === 'saved'
                  ? 'bg-amber-50 text-amber-800 border-amber-300'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Bookmark className="w-3 h-3" />
              Saved ({savedValidCount})
            </button>
          )}
          {expiredJobsCount > 0 && (
            <button
              type="button"
              onClick={() => handleSelectStatus(statusMode === 'expired' ? 'active' : 'expired')}
              className={`inline-flex items-center px-2.5 py-1 rounded-full border font-semibold transition-colors cursor-pointer ${
                statusMode === 'expired'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              Archive ({expiredJobsCount})
            </button>
          )}
        </div>
      </div>

      {/* Category Tabs + Compact Collapsible Mobile Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 space-y-2.5">
        {/* Category Strip — wraps cleanly so ALL categories are visible (zero clipped/hidden options) */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleSelectCategory('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              activeCategory === 'all'
                ? 'bg-slate-900 text-white shadow-2xs'
                : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200/80'
            }`}
          >
            All <span className={`ml-1 text-[11px] font-mono ${activeCategory === 'all' ? 'text-slate-300' : 'text-slate-400'}`}>{categoryCounts.all || 0}</span>
          </button>
          {[...categories]
            .sort((a, b) => {
              const ca = categoryCounts[a.slug] || 0;
              const cb = categoryCounts[b.slug] || 0;
              if (ca > 0 && cb === 0) return -1;
              if (ca === 0 && cb > 0) return 1;
              return 0;
            })
            .map((cat) => {
              const meta = resolveJobCategoryMeta(cat.slug, categories);
              const count = categoryCounts[cat.slug] || 0;
              const isActive = activeCategory === cat.slug;
              const displayLabel = cat.label ? cat.label.charAt(0).toUpperCase() + cat.label.slice(1) : cat.label;
              return (
                <button
                  key={cat.slug}
                  type="button"
                  onClick={() => handleSelectCategory(cat.slug)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                    isActive
                      ? 'bg-slate-900 text-white shadow-2xs'
                      : count > 0
                      ? 'bg-white hover:bg-slate-50 text-slate-800 border border-slate-200'
                      : 'bg-slate-50/70 hover:bg-slate-100 text-slate-400 border border-slate-200/60'
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isActive ? 'bg-white' : meta.dotClass}`} />
                  <span>{displayLabel}</span>
                  <span className={`text-[10.5px] font-mono ${isActive ? 'text-slate-300' : count > 0 ? 'text-slate-500' : 'text-slate-400'}`}>
                    {count}
                  </span>
                </button>
              );
            })}
        </div>

        {/* Search + Collapsible Filter Trigger (Mobile: 1 row; Desktop: full 5-way strip) */}
        <div className="pt-2 border-t border-slate-100 space-y-2">
          <div className="flex items-center gap-2 lg:grid lg:grid-cols-12">
            {/* Search */}
            <div className="relative flex-1 lg:col-span-4">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search post, institute, city, advt no..."
                aria-label="Search LIS jobs"
                className="w-full pl-8 pr-8 py-1.5 sm:py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:bg-white focus:border-indigo-500"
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

            {/* Mobile Filter Toggle Button */}
            <button
              type="button"
              onClick={() => setMobileFiltersOpen((prev) => !prev)}
              className={`lg:hidden px-3 py-1.5 sm:py-2 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors ${
                mobileFiltersOpen || activeFiltersCount > 0
                  ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Filters{activeFiltersCount > 0 ? ` (${activeFiltersCount})` : ''}</span>
            </button>

            {/* Desktop Inline Selects */}
            <select
              value={selectedState}
              onChange={(e) => setSelectedState(e.target.value)}
              aria-label="Filter by state"
              className="hidden lg:block lg:col-span-2 px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none focus:bg-white focus:border-indigo-500 cursor-pointer"
            >
              <option value="All">All Regions / States</option>
              {availableStates.map((st) => (
                <option key={st} value={st}>{st}</option>
              ))}
            </select>

            <select
              value={selectedQualification}
              onChange={(e) => setSelectedQualification(e.target.value)}
              aria-label="Filter by qualification"
              className="hidden lg:block lg:col-span-2 px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none focus:bg-white focus:border-indigo-500 cursor-pointer"
            >
              <option value="All">All Qualifications</option>
              {QUALIFICATION_OPTIONS.map((q) => (
                <option key={q} value={q}>{q}</option>
              ))}
            </select>

            <select
              value={selectedMode}
              onChange={(e) => setSelectedMode(e.target.value)}
              aria-label="Filter by mode"
              className="hidden lg:block lg:col-span-2 px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none focus:bg-white focus:border-indigo-500 cursor-pointer"
            >
              <option value="All">All Modes</option>
              {availableModes.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'newest' | 'closing_soon')}
              aria-label="Sort listings"
              className="hidden lg:block lg:col-span-2 px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none focus:bg-white focus:border-indigo-500 cursor-pointer"
            >
              <option value="newest">Newest First</option>
              <option value="closing_soon">Closing Soonest</option>
            </select>
          </div>

          {/* Mobile Expanded 2x2 Compact Filter Grid */}
          {mobileFiltersOpen && (
            <div className="lg:hidden grid grid-cols-2 gap-2 pt-1">
              <select
                value={selectedState}
                onChange={(e) => setSelectedState(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700"
              >
                <option value="All">All Regions</option>
                {availableStates.map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>

              <select
                value={selectedQualification}
                onChange={(e) => setSelectedQualification(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700"
              >
                <option value="All">Qualification</option>
                {QUALIFICATION_OPTIONS.map((q) => (
                  <option key={q} value={q}>{q}</option>
                ))}
              </select>

              <select
                value={selectedMode}
                onChange={(e) => setSelectedMode(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700"
              >
                <option value="All">Apply Mode</option>
                {availableModes.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'newest' | 'closing_soon')}
                className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700"
              >
                <option value="newest">Newest First</option>
                <option value="closing_soon">Closing Soonest</option>
              </select>

              {activeFiltersCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedState('All');
                    setSelectedQualification('All');
                    setSelectedMode('All');
                    setSortBy('newest');
                  }}
                  className="col-span-2 py-1 text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                >
                  Reset all filters
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Listings Body — Individual Spaced Cards */}
      {loading || loadingDetail ? (
        <div className="space-y-2.5">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="bg-white border border-slate-200 rounded-xl p-4 animate-pulse flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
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
        <>
          <div className="space-y-3">
            {paginatedJobs.map((job) => {
              const catMeta = resolveJobCategoryMeta(job.category, categories);
              const isSaved = savedJobIds.includes(job.id);
              const showNew = !job.isExpired && isRecentlyPosted(job.postedDate, job.createdAt);
              const daysLeft = getDaysRemaining(job.lastDate);
              const isClosingSoon = !job.isExpired && daysLeft !== null && daysLeft >= 0 && daysLeft <= 7;
              const locLabel =
                job.state === 'International / Abroad'
                  ? [job.location, job.country || 'International'].filter(Boolean).join(', ')
                  : job.location || job.state;
              const cleanCatLabel = catMeta.shortLabel
                ? catMeta.shortLabel.charAt(0).toUpperCase() + catMeta.shortLabel.slice(1)
                : catMeta.shortLabel;

              return (
                <article
                  key={job.id}
                  onClick={() => handleOpenJob(job)}
                  className={`bg-white border rounded-xl p-4 sm:px-5 sm:py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 transition-all hover:shadow-sm cursor-pointer group ${
                    job.isFeatured
                      ? 'border-indigo-200 border-l-[3px] border-l-indigo-600'
                      : isClosingSoon
                      ? 'border-slate-200 border-l-[3px] border-l-amber-500 hover:border-slate-300'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-2">
                    {/* Top row: Organization + Location + Category */}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                      {job.isFeatured && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold text-[10.5px]">
                          <Pin className="w-2.5 h-2.5" />
                          Featured
                        </span>
                      )}
                      {showNew && !job.isFeatured && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold text-[10.5px]">
                          New
                        </span>
                      )}
                      <span className="font-semibold text-slate-700 truncate max-w-[240px] sm:max-w-none">{job.organization}</span>
                      {locLabel && (
                        <>
                          <span className="text-slate-300">•</span>
                          <span className="inline-flex items-center gap-1 text-slate-500">
                            <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                            {locLabel}
                          </span>
                        </>
                      )}
                      <span className="text-slate-300 hidden sm:inline">•</span>
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border ${catMeta.badgeClass}`}>
                        {cleanCatLabel}
                      </span>
                    </div>

                    {/* Title */}
                    <h2 className="text-[15px] sm:text-base font-bold text-slate-900 group-hover:text-indigo-700 transition-colors leading-snug">
                      {job.title}
                    </h2>

                    {/* Clean Editorial Metadata Row (No Box/Pill Soup) */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
                      {job.payScale && (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                          <Banknote className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span>{job.payScale}</span>
                        </span>
                      )}
                      {job.vacanciesCount && (
                        <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                          <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{/^\d+$/.test(job.vacanciesCount.trim()) ? `${job.vacanciesCount.trim()} Post${Number(job.vacanciesCount.trim()) > 1 ? 's' : ''}` : job.vacanciesCount}</span>
                        </span>
                      )}
                      {job.applicationMode && (
                        <span className="inline-flex items-center gap-1.5 text-slate-500 max-w-xs truncate">
                          <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">{job.applicationMode}</span>
                        </span>
                      )}
                      {job.eventDate && (
                        <span className="inline-flex items-center gap-1.5 text-slate-600 font-medium">
                          <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{formatJobDateLabel(job.eventDate)}</span>
                        </span>
                      )}
                    </div>

                    {/* Eligibility Line */}
                    {job.qualification && (
                      <div className="flex items-start gap-1.5 text-xs text-slate-500">
                        <GraduationCap className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                        <span className="line-clamp-1">{job.qualification}</span>
                      </div>
                    )}
                  </div>

                  {/* Right: Deadline + Clean Actions */}
                  <div className="flex items-center justify-between md:flex-col md:items-end gap-2.5 pt-3 border-t border-slate-100 md:pt-0 md:border-t-0 shrink-0">
                    {renderDeadlineBadge(job)}

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => toggleSaveJob(e, job.id)}
                        title={isSaved ? 'Remove from Saved Jobs' : 'Save Job'}
                        className={`p-1.5 sm:p-2 rounded-lg border transition-colors cursor-pointer ${
                          isSaved
                            ? 'bg-amber-50 border-amber-300 text-amber-700'
                            : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-400 hover:text-slate-700'
                        }`}
                        aria-label="Save job"
                      >
                        <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-amber-500 text-amber-600' : ''}`} />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => handleShareJob(e, job)}
                        title="Copy formatted WhatsApp/Telegram job alert"
                        className={`p-1.5 sm:p-2 rounded-lg border transition-colors cursor-pointer ${
                          copiedId === job.id
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                            : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-500 hover:text-slate-800'
                        }`}
                        aria-label="Share job"
                      >
                        {copiedId === job.id ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
                      </button>

                      <span className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white group-hover:bg-slate-900 group-hover:border-slate-900 group-hover:text-white text-slate-800 text-xs font-semibold inline-flex items-center gap-1 transition-colors">
                        <span>View Details</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Pagination Bar */}
          {totalPages > 1 && (
            <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
              <span className="text-slate-500 font-mono text-[11px]">
                Showing {(safePage - 1) * ITEMS_PER_PAGE + 1}–{Math.min(safePage * ITEMS_PER_PAGE, filteredJobs.length)} of {filteredJobs.length} listings
              </span>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => goToPage(safePage - 1)}
                  disabled={safePage === 1}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Prev</span>
                </button>

                {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
                  <button
                    key={pageNum}
                    type="button"
                    onClick={() => goToPage(pageNum)}
                    className={`w-8 h-8 rounded-lg font-mono text-xs font-semibold transition-colors cursor-pointer ${
                      pageNum === safePage
                        ? 'bg-slate-900 text-white'
                        : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {pageNum}
                  </button>
                ))}

                <button
                  type="button"
                  onClick={() => goToPage(safePage + 1)}
                  disabled={safePage === totalPages}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
