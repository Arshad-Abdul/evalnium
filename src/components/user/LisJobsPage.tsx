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
  CheckCircle2,
  MessageCircle,
  UserCheck,
  Plus,
  Rss,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { AiJobEligibilityCard } from './AiHelpers';
import { SubmitJobModal } from './SubmitJobModal';
import { EditorialReviewerStrip } from '../common/EditorialReviewerStrip';
import { MobileBottomSheet } from '../common/MobileBottomSheet';
import { promptDialog, toast } from '../../utils/feedback';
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
  initialStateFilter?: string | null;
  initialQualificationFilter?: string | null;
  quizzes: Quiz[];
  onSelectQuiz: (quiz: Quiz) => void;
  onSyncJobUrl: (slug: string | null) => void;
  onRequireAuth?: () => void;
  onPracticeMockInterview?: (postLabel: string) => void;
}

const ITEMS_PER_PAGE = 10;

// Extract compact, scannable degree tags (e.g. "MLIS", "BLIS", "NET") from verbose qualification strings
function extractCompactQualification(qual?: string | null): string | null {
  if (!qual) return null;
  const s = qual.toUpperCase();
  const tags: string[] = [];
  if (/\bM\.?\s*L\.?\s*I\.?\s*S\.?C?\b|\bMASTER.*LIBRARY/.test(s)) tags.push('MLIS');
  if (/\bB\.?\s*L\.?\s*I\.?\s*S\.?C?\b|\bBACHELOR.*LIBRARY/.test(s)) tags.push('BLIS');
  if (/\bD\.?\s*L\.?\s*I\.?\s*S\b|\bC\.?\s*L\.?\s*I\.?\s*S\b|\bDIPLOMA/.test(s)) tags.push('DLIS');
  if (/\bNET\b|\bSET\b|\bSLET\b/.test(s)) tags.push('NET');
  if (/\bPH\.?\s*D\b/.test(s)) tags.push('PhD');
  if (tags.length > 0) return tags.slice(0, 2).join(' / ');
  const trimmed = qual.trim();
  return trimmed.length <= 24 ? trimmed : `${trimmed.slice(0, 22).trim()}…`;
}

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
  initialStateFilter,
  initialQualificationFilter,
  quizzes,
  onSelectQuiz,
  onSyncJobUrl,
  onRequireAuth,
  onPracticeMockInterview,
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
  const [selectedState, setSelectedState] = useState<string>(initialStateFilter || 'All');
  const [selectedQualification, setSelectedQualification] = useState<string>(initialQualificationFilter || 'All');
  const [selectedMode, setSelectedMode] = useState<string>('All');
  const [sortBy, setSortBy] = useState<'newest' | 'closing_soon'>('newest');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState<boolean>(false);
  const [showEmptyCategories, setShowEmptyCategories] = useState<boolean>(false);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showSubmitModal, setShowSubmitModal] = useState<boolean>(false);
  const [submissionConfig, setSubmissionConfig] = useState<{ enabled: boolean; requireSignIn: boolean }>({
    enabled: true,
    requireSignIn: false,
  });

  useEffect(() => {
    if (initialStateFilter) {
      setSelectedState(initialStateFilter);
      setCurrentPage(1);
    }
  }, [initialStateFilter]);

  useEffect(() => {
    if (initialQualificationFilter) {
      setSelectedQualification(initialQualificationFilter);
      setCurrentPage(1);
    }
  }, [initialQualificationFilter]);

  useEffect(() => {
    fetch('/api/jobs/submission-config')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.success) {
          setSubmissionConfig({ enabled: d.enabled !== false, requireSignIn: Boolean(d.requireSignIn) });
        }
      })
      .catch(() => {});
  }, []);

  const [savedJobIds, setSavedJobIds] = useState<string[]>([]);
  const [appliedJobIds, setAppliedJobIds] = useState<string[]>([]);
  const [profileDegree, setProfileDegree] = useState<string | null>(null);
  const [profileMatchOnly, setProfileMatchOnly] = useState<boolean>(false);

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

  // Load account-synced MySQL bookmarks, applied tracker & saved degree when signed in
  useEffect(() => {
    if (!currentUser) {
      setSavedJobIds([]);
      setAppliedJobIds([]);
      setProfileDegree(null);
      setProfileMatchOnly(false);
      return;
    }
    let active = true;
    fetch('/api/jobs/bookmarks/me', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.authenticated) return;
        if (Array.isArray(data.jobIds)) setSavedJobIds(data.jobIds);
        if (Array.isArray(data.appliedJobIds)) setAppliedJobIds(data.appliedJobIds);
      })
      .catch(() => {});
    fetch('/api/ai/career-profile', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.profile?.degree) return;
        setProfileDegree(String(data.profile.degree).trim());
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
        toast.info('Please sign in to save jobs to your Evalnium account.');
      }
      return;
    }
    const alreadySaved = savedJobIds.includes(jobId);
    const next = alreadySaved ? savedJobIds.filter((id) => id !== jobId) : [...savedJobIds, jobId];
    setSavedJobIds(next);
    if (alreadySaved) {
      setAppliedJobIds((prev) => prev.filter((id) => id !== jobId));
    }

    fetch(`/api/jobs/${encodeURIComponent(jobId)}/bookmark`, {
      method: alreadySaved ? 'DELETE' : 'POST',
      credentials: 'include',
    }).catch(() => {});
  };

  const toggleAppliedJob = (e: React.MouseEvent, jobId: string) => {
    e.stopPropagation();
    if (!currentUser) {
      if (onRequireAuth) {
        onRequireAuth();
      } else {
        toast.info('Please sign in to track your applied jobs.');
      }
      return;
    }
    const isCurrentlyApplied = appliedJobIds.includes(jobId);
    const nextApplied = !isCurrentlyApplied;
    setAppliedJobIds((prev) => (nextApplied ? [...new Set([...prev, jobId])] : prev.filter((id) => id !== jobId)));
    if (nextApplied && !savedJobIds.includes(jobId)) {
      setSavedJobIds((prev) => [...prev, jobId]);
    }
    fetch(`/api/jobs/${encodeURIComponent(jobId)}/applied`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ applied: nextApplied }),
    }).catch(() => {});
  };

  const handleWhatsAppShare = (e: React.MouseEvent, job: LisJob) => {
    e.stopPropagation();
    trackJobEvent(job.id, 'share');
    const text = buildJobShareText(job);
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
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
  }, [activeCategory, statusMode, searchTerm, selectedState, selectedQualification, selectedMode, sortBy, profileMatchOnly]);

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
      toast.success('Job link copied to clipboard.');
      setTimeout(() => setCopiedId((curr) => (curr === job.id ? null : curr)), 2200);
    } catch {
      const url = `https://evalnium.com/jobs/${encodeURIComponent(job.slug || job.id)}`;
      await promptDialog({
        title: 'Copy Job Link',
        message: 'Copy the link below to share this vacancy:',
        defaultValue: url,
        confirmText: 'Done',
      });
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
      if (profileMatchOnly && profileDegree) {
        const qual = `${job.qualification || ''} ${job.title || ''} ${job.summary || ''}`.toLowerCase();
        const deg = profileDegree.toLowerCase();
        if (deg.includes('mlis')) {
          if (!qual.includes('mlis') && !qual.includes('m.l.i.s') && !qual.includes('master') && !qual.includes('blis') && !qual.includes('library')) return false;
        } else if (deg.includes('blis')) {
          if (!qual.includes('blis') && !qual.includes('b.l.i.s') && !qual.includes('bachelor') && !qual.includes('graduate') && !qual.includes('trainee')) return false;
        } else if (deg.includes('dlis') || deg.includes('clis')) {
          if (!qual.includes('dlis') && !qual.includes('clis') && !qual.includes('diploma') && !qual.includes('certificate')) return false;
        } else if (!qual.includes(deg.split(' ')[0])) {
          return false;
        }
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
  }, [jobs, statusMode, savedJobIds, activeCategory, selectedState, selectedQualification, selectedMode, searchTerm, sortBy, profileMatchOnly, profileDegree]);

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
      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-[11px] font-medium text-slate-600 font-mono whitespace-nowrap shrink-0">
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
      <div className="space-y-4 sm:space-y-5 animate-in fade-in duration-150">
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
                    className="w-full px-4 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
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
                    <span>{isSaved ? 'Saved' : 'Save'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => toggleAppliedJob(e, selectedJob.id)}
                    className={`px-3 py-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      appliedJobIds.includes(selectedJob.id)
                        ? 'bg-emerald-600 border-emerald-600 text-white shadow-2xs'
                        : 'bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-emerald-800'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{appliedJobIds.includes(selectedJob.id) ? 'Applied' : 'Mark Applied'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => handleWhatsAppShare(e, selectedJob)}
                    className="px-3 py-2 rounded-lg border bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                    <span>WhatsApp</span>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => handleShareJob(e, selectedJob)}
                    className={`px-3 py-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      copiedId === selectedJob.id
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                        : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'
                    }`}
                  >
                    {copiedId === selectedJob.id ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Share2 className="w-3.5 h-3.5 text-slate-500" />}
                    <span>{copiedId === selectedJob.id ? 'Copied' : 'Copy Link'}</span>
                  </button>
                </div>
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed pt-2 border-t border-slate-100">
                Verify final dates, fee details, and corrigenda directly from the official notification PDF before applying.
              </p>
            </div>

            {/* AI Job Eligibility & Interview Prep Advisor (Preview for guests, full access for logged-in users) */}
            <AiJobEligibilityCard
              jobId={selectedJob.id}
              jobTitle={selectedJob.title}
              jobOrganization={selectedJob.organization}
              isAuthenticated={Boolean(currentUser?.email)}
              onRequireAuth={onRequireAuth}
              onPracticeMockInterview={onPracticeMockInterview}
            />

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
          <section className="space-y-2.5 pt-2 pb-14 lg:pb-0">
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

        {/* Mobile Sticky Quick-Action Bar — positioned cleanly above the mobile bottom navigation bar */}
        <div className="lg:hidden fixed bottom-[56px] md:bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 px-3 py-2 flex items-center gap-2 shadow-lg">
          {selectedJob.applyUrl ? (
            <a
              href={selectedJob.applyUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackJobEvent(selectedJob.id, 'click_apply')}
              className="flex-1 py-2.5 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <span>{isConference ? 'Register' : 'Apply Online'}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          ) : selectedJob.officialPdfUrl ? (
            <a
              href={selectedJob.officialPdfUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackJobEvent(selectedJob.id, 'click_pdf')}
              className="flex-1 py-2.5 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Notification PDF</span>
            </a>
          ) : null}
          {selectedJob.applyUrl && selectedJob.officialPdfUrl && (
            <a
              href={selectedJob.officialPdfUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackJobEvent(selectedJob.id, 'click_pdf')}
              className="py-2.5 px-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center justify-center gap-1 shrink-0"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>PDF</span>
            </a>
          )}
          <button
            type="button"
            onClick={(e) => toggleAppliedJob(e, selectedJob.id)}
            className={`py-2.5 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1 shrink-0 cursor-pointer ${
              appliedJobIds.includes(selectedJob.id)
                ? 'bg-emerald-600 border-emerald-600 text-white'
                : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{appliedJobIds.includes(selectedJob.id) ? 'Applied' : 'Track'}</span>
          </button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // MAIN JOBS BOARD (/jobs) — Editorial 2-Column Recruitment Directory
  // =========================================================================
  const sortedCategories = [...categories].sort((a, b) => {
    const ca = categoryCounts[a.slug] || 0;
    const cb = categoryCounts[b.slug] || 0;
    if (ca > 0 && cb === 0) return -1;
    if (ca === 0 && cb > 0) return 1;
    return 0;
  });

  const hasAnyFilter =
    activeCategory !== 'all' ||
    selectedState !== 'All' ||
    selectedQualification !== 'All' ||
    selectedMode !== 'All' ||
    searchTerm.trim().length > 0;

  const nonEmptyCategories = sortedCategories.filter((c) => (categoryCounts[c.slug] || 0) > 0 || activeCategory === c.slug);
  const emptyCategoriesCount = sortedCategories.length - nonEmptyCategories.length;
  const visibleSidebarCategories = showEmptyCategories ? sortedCategories : nonEmptyCategories;

  return (
    <div className="space-y-4 sm:space-y-7">
      {/* Editorial Masthead — Airy Typography, No Floating Box */}
      <header className="pb-4 sm:pb-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-end justify-between gap-3 sm:gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl sm:text-[26px] font-bold text-slate-900 tracking-tight">
              LIS Jobs &amp; Opportunities
            </h1>
            <div className="flex items-center gap-1.5">
              {submissionConfig.enabled && (
                <button
                  type="button"
                  onClick={() => {
                    if (submissionConfig.requireSignIn && !currentUser) {
                      if (onRequireAuth) onRequireAuth();
                      else toast.info('Please sign in to submit a vacancy or LIS event.');
                      return;
                    }
                    setShowSubmitModal(true);
                  }}
                  className="px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Submit Vacancy</span>
                </button>
              )}
              <a
                href="/jobs/rss.xml"
                target="_blank"
                rel="noopener noreferrer"
                title="Subscribe via RSS Feed (Telegram bots, Feedly, News readers)"
                className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-500 hover:text-amber-600 transition-colors"
                aria-label="LIS Jobs RSS Feed"
              >
                <Rss className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
          <p className="hidden sm:block text-sm text-slate-500">
            Curated Librarian vacancies, IIT/NIT traineeships, admit cards, results &amp; LIS conferences across India
          </p>
        </div>

        {/* Clean Underline Status Tabs */}
        <nav aria-label="Listing status" className="flex items-center gap-5 sm:gap-6 text-[13px] font-semibold shrink-0 -mb-[17px] sm:-mb-[21px] overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => handleSelectStatus('active')}
            className={`pb-3 border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              statusMode === 'active'
                ? 'border-blue-700 text-blue-700'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            Active <span className="ml-1 font-mono text-[11px] text-slate-400">{activeJobsCount}</span>
          </button>
          {closingSoonCount > 0 && (
            <button
              type="button"
              onClick={() => {
                handleSelectStatus('active');
                setSortBy('closing_soon');
              }}
              className={`pb-3 border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                statusMode === 'active' && sortBy === 'closing_soon'
                  ? 'border-amber-600 text-amber-700'
                  : 'border-transparent text-slate-500 hover:text-amber-700'
              }`}
            >
              Closing Soon <span className="ml-1 font-mono text-[11px] text-amber-600">{closingSoonCount}</span>
            </button>
          )}
          {savedValidCount > 0 && (
            <button
              type="button"
              onClick={() => handleSelectStatus(statusMode === 'saved' ? 'active' : 'saved')}
              className={`pb-3 border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                statusMode === 'saved'
                  ? 'border-blue-700 text-blue-700'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              Saved <span className="ml-1 font-mono text-[11px] text-slate-400">{savedValidCount}</span>
            </button>
          )}
          {expiredJobsCount > 0 && (
            <button
              type="button"
              onClick={() => handleSelectStatus(statusMode === 'expired' ? 'active' : 'expired')}
              className={`pb-3 border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                statusMode === 'expired'
                  ? 'border-blue-700 text-blue-700'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              Archive <span className="ml-1 font-mono text-[11px] text-slate-400">{expiredJobsCount}</span>
            </button>
          )}
        </nav>
      </header>

      {/* 2-Column Editorial Layout: Spacious Left Filter Rail + Airy Main Directory */}
      <div className="grid grid-cols-1 lg:grid-cols-[230px_1fr] gap-8 items-start">
        {/* Desktop Sticky Filter Rail */}
        <aside className="hidden lg:block sticky top-20 space-y-6">
          {/* Categories List — Shows Active Categories Cleanly */}
          <div className="space-y-2">
            <div className="flex items-center justify-between px-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Category</span>
              {hasAnyFilter && (
                <button
                  type="button"
                  onClick={() => {
                    handleSelectCategory('all');
                    setSelectedState('All');
                    setSelectedQualification('All');
                    setSelectedMode('All');
                    setSearchTerm('');
                  }}
                  className="text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => handleSelectCategory('all')}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] transition-colors cursor-pointer ${
                  activeCategory === 'all'
                    ? 'bg-slate-900 text-white font-semibold'
                    : 'text-slate-700 hover:bg-slate-100 font-medium'
                }`}
              >
                <span className="truncate">All Openings</span>
                <span className={`font-mono text-xs ${activeCategory === 'all' ? 'text-slate-300' : 'text-slate-400'}`}>
                  {categoryCounts.all || 0}
                </span>
              </button>
              {visibleSidebarCategories.map((cat) => {
                const count = categoryCounts[cat.slug] || 0;
                const isActive = activeCategory === cat.slug;
                const displayLabel = cat.label ? cat.label.charAt(0).toUpperCase() + cat.label.slice(1) : cat.label;
                return (
                  <button
                    key={cat.slug}
                    type="button"
                    onClick={() => handleSelectCategory(cat.slug)}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-slate-900 text-white font-semibold'
                        : count > 0
                        ? 'text-slate-700 hover:bg-slate-100 font-medium'
                        : 'text-slate-400 hover:bg-slate-100/70 font-normal'
                    }`}
                  >
                    <span className="truncate pr-2">{displayLabel}</span>
                    <span className={`font-mono text-xs shrink-0 ${isActive ? 'text-slate-300' : 'text-slate-400'}`}>
                      {count}
                    </span>
                  </button>
                );
              })}
              {emptyCategoriesCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowEmptyCategories((v) => !v)}
                  className="w-full text-left px-3 py-1.5 text-[11px] font-medium text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
                >
                  {showEmptyCategories ? 'Hide empty categories' : `+ ${emptyCategoriesCount} more categories`}
                </button>
              )}
            </div>
          </div>

          <div className="border-t border-slate-200 pt-5 space-y-4 px-1">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                Region / State
              </label>
              <select
                value={selectedState}
                onChange={(e) => setSelectedState(e.target.value)}
                aria-label="Filter by state"
                className="w-full px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none focus:border-slate-400 cursor-pointer"
              >
                <option value="All">All Regions / States</option>
                {availableStates.map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                Qualification
              </label>
              <select
                value={selectedQualification}
                onChange={(e) => setSelectedQualification(e.target.value)}
                aria-label="Filter by qualification"
                className="w-full px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none focus:border-slate-400 cursor-pointer"
              >
                <option value="All">All Qualifications</option>
                {QUALIFICATION_OPTIONS.map((q) => (
                  <option key={q} value={q}>{q}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                Application Mode
              </label>
              <select
                value={selectedMode}
                onChange={(e) => setSelectedMode(e.target.value)}
                aria-label="Filter by mode"
                className="w-full px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none focus:border-slate-400 cursor-pointer"
              >
                <option value="All">All Modes</option>
                {availableModes.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>
          </div>
        </aside>

        {/* Right Main Column: Search + Quick Filter Chips + Closing Spotlight + Elevated Directory */}
        <div className="min-w-0 space-y-3.5">
          {/* Search + Sort Bar */}
          <div className="flex items-center gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search post, institute, city, or advt no..."
                aria-label="Search LIS jobs"
                className="w-full pl-10 pr-8 py-2.5 rounded-lg bg-white border border-slate-200 text-[13px] text-slate-900 placeholder-slate-400 focus:outline-none focus:border-slate-400"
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

            {/* Mobile Filter Drawer Trigger */}
            <button
              type="button"
              onClick={() => setMobileFiltersOpen((prev) => !prev)}
              className={`lg:hidden px-3 py-2 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors ${
                mobileFiltersOpen || activeFiltersCount > 0 || activeCategory !== 'all'
                  ? 'bg-slate-900 border-slate-900 text-white'
                  : 'bg-white border-slate-200 text-slate-700'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Filters{activeFiltersCount + (activeCategory !== 'all' ? 1 : 0) > 0 ? ` (${activeFiltersCount + (activeCategory !== 'all' ? 1 : 0)})` : ''}</span>
            </button>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'newest' | 'closing_soon')}
              aria-label="Sort listings"
              className="hidden sm:block px-3 py-2.5 rounded-lg bg-white border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none focus:border-slate-400 cursor-pointer shrink-0"
            >
              <option value="newest">Newest First</option>
              <option value="closing_soon">Closing Soonest</option>
            </select>
          </div>

          {/* 1-Click Qualification & Profile Chips (Compact, Zero Clutter) */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {profileDegree && (
              <button
                type="button"
                onClick={() => setProfileMatchOnly((v) => !v)}
                className={`px-2.5 py-1 rounded-md border text-[11.5px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  profileMatchOnly
                    ? 'bg-blue-700 border-blue-700 text-white'
                    : 'bg-blue-50 border-blue-200 text-blue-700 hover:bg-blue-100'
                }`}
              >
                <UserCheck className="w-3 h-3" />
                <span>My Profile ({profileDegree.split(' ')[0]})</span>
              </button>
            )}
            {[
              { label: 'MLIS', type: 'qual' as const, value: 'MLIS' },
              { label: 'BLIS', type: 'qual' as const, value: 'BLIS' },
              { label: 'UGC NET', type: 'qual' as const, value: 'UGC NET / SET' },
              { label: 'Trainee', type: 'cat' as const, value: 'trainee' },
              { label: 'Walk-in', type: 'mode' as const, value: 'Walk-in' },
            ].map((chip) => {
              const isActive =
                (chip.type === 'qual' && selectedQualification === chip.value) ||
                (chip.type === 'cat' && activeCategory === chip.value) ||
                (chip.type === 'mode' && selectedMode.toLowerCase().includes('walk'));
              return (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => {
                    if (chip.type === 'qual') {
                      setSelectedQualification(isActive ? 'All' : chip.value);
                    } else if (chip.type === 'cat') {
                      handleSelectCategory(isActive ? 'all' : chip.value);
                    } else {
                      setSelectedMode(isActive ? 'All' : 'Walk-in Interview');
                    }
                  }}
                  className={`px-2.5 py-1 rounded-md border text-[11.5px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-slate-900 border-slate-900 text-white font-semibold'
                      : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
            {(selectedQualification !== 'All' || selectedMode !== 'All' || profileMatchOnly || activeCategory !== 'all' || selectedState !== 'All') && (
              <button
                type="button"
                onClick={() => {
                  handleSelectCategory('all');
                  setSelectedState('All');
                  setSelectedQualification('All');
                  setSelectedMode('All');
                  setProfileMatchOnly(false);
                  setSearchTerm('');
                }}
                className="px-2 py-1 text-[11px] font-semibold text-slate-500 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>

          {/* Compact "Closing This Week" Direct-Jump Strip (Only if urgent openings exist) */}
          {!loading && statusMode === 'active' && (() => {
            const urgent = jobs
              .filter((j) => {
                if (j.isExpired) return false;
                const d = getDaysRemaining(j.lastDate || j.eventDate);
                return d !== null && d >= 0 && d <= 7;
              })
              .sort((a, b) => (getDaysRemaining(a.lastDate || a.eventDate) ?? 99) - (getDaysRemaining(b.lastDate || b.eventDate) ?? 99))
              .slice(0, 3);
            if (urgent.length === 0) return null;
            return (
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 px-3.5 py-2 rounded-lg bg-amber-50/70 border border-amber-200/80 text-xs">
                <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800 shrink-0">
                  Closing Soon
                </span>
                <span className="text-amber-300 hidden sm:inline">|</span>
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  {urgent.map((uj) => {
                    const d = getDaysRemaining(uj.lastDate || uj.eventDate);
                    return (
                      <button
                        key={uj.id}
                        type="button"
                        onClick={() => handleOpenJob(uj)}
                        className="inline-flex items-center gap-1.5 text-left text-xs font-semibold text-slate-800 hover:text-blue-700 transition-colors cursor-pointer"
                      >
                        <span className="truncate max-w-[190px]">{uj.organization || uj.title}</span>
                        <span className="font-mono text-[10.5px] font-bold text-amber-800">
                          {d === 0 ? 'Today' : `${d}d`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {/* Mobile Slide-Up Bottom Sheet Filter Panel */}
          <MobileBottomSheet
            open={mobileFiltersOpen}
            title="Filter LIS Jobs & Updates"
            subtitle="Choose category, region, qualification, or apply mode"
            onClose={() => setMobileFiltersOpen(false)}
            footer={
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    handleSelectCategory('all');
                    setSelectedState('All');
                    setSelectedQualification('All');
                    setSelectedMode('All');
                    setProfileMatchOnly(false);
                    setSortBy('newest');
                  }}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700"
                >
                  Reset All
                </button>
                <button
                  type="button"
                  onClick={() => setMobileFiltersOpen(false)}
                  className="flex-1 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold"
                >
                  Show {filteredJobs.length} Listing{filteredJobs.length === 1 ? '' : 's'}
                </button>
              </div>
            }
          >
            <div className="space-y-4">
              <div>
                <div className="text-xs font-bold text-slate-700 mb-2">Category</div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleSelectCategory('all')}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      activeCategory === 'all' ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    All ({categoryCounts.all || 0})
                  </button>
                  {sortedCategories.map((cat) => {
                    const count = categoryCounts[cat.slug] || 0;
                    const isActive = activeCategory === cat.slug;
                    const displayLabel = cat.label ? cat.label.charAt(0).toUpperCase() + cat.label.slice(1) : cat.label;
                    return (
                      <button
                        key={cat.slug}
                        type="button"
                        onClick={() => handleSelectCategory(cat.slug)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                          isActive ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {displayLabel} ({count})
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Region / State</span>
                  <select
                    value={selectedState}
                    onChange={(e) => setSelectedState(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-800"
                  >
                    <option value="All">All Regions</option>
                    {availableStates.map((st) => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Qualification</span>
                  <select
                    value={selectedQualification}
                    onChange={(e) => setSelectedQualification(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-800"
                  >
                    <option value="All">All Qualifications</option>
                    {QUALIFICATION_OPTIONS.map((q) => (
                      <option key={q} value={q}>{q}</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Apply Mode</span>
                  <select
                    value={selectedMode}
                    onChange={(e) => setSelectedMode(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-800"
                  >
                    <option value="All">All Modes</option>
                    {availableModes.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Sort By</span>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as 'newest' | 'closing_soon')}
                    className="w-full px-3 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-800"
                  >
                    <option value="newest">Newest First</option>
                    <option value="closing_soon">Closing Soonest</option>
                  </select>
                </label>
              </div>
            </div>
          </MobileBottomSheet>

          {/* Unified Directory Container */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            {loading || loadingDetail ? (
              <div className="divide-y divide-slate-100">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="p-4 sm:px-5 animate-pulse flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-2 flex-1">
                      <div className="h-3 w-44 bg-slate-100 rounded" />
                      <div className="h-4 w-72 bg-slate-200/80 rounded" />
                      <div className="h-3 w-56 bg-slate-100 rounded" />
                    </div>
                    <div className="h-6 w-24 bg-slate-100 rounded" />
                  </div>
                ))}
              </div>
            ) : error ? (
              <div className="p-8 text-center text-xs text-rose-700 font-medium">{error}</div>
            ) : filteredJobs.length === 0 ? (
              <div className="p-10 text-center space-y-2">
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
                <div className="divide-y divide-slate-200/80">
                  {paginatedJobs.map((job) => {
                    const catMeta = resolveJobCategoryMeta(job.category, categories);
                    const isSaved = savedJobIds.includes(job.id);
                    const isApplied = appliedJobIds.includes(job.id);
                    const showNew = !job.isExpired && isRecentlyPosted(job.postedDate, job.createdAt);
                    const daysLeft = getDaysRemaining(job.lastDate || job.eventDate);
                    const isUrgent = !job.isExpired && daysLeft !== null && daysLeft >= 0 && daysLeft <= 5;
                    const locLabel =
                      job.state === 'International / Abroad'
                        ? [job.location, job.country || 'International'].filter(Boolean).join(', ')
                        : job.location || job.state;
                    const cleanCatLabel = catMeta.shortLabel
                      ? catMeta.shortLabel.charAt(0).toUpperCase() + catMeta.shortLabel.slice(1)
                      : catMeta.shortLabel;
                    const compactQual = extractCompactQualification(job.qualification);
                    const compactMode = job.applicationMode ? job.applicationMode.split('/')[0].split('(')[0].trim() : null;

                    const leftAccentClass = isApplied
                      ? 'border-l-emerald-600'
                      : isUrgent
                        ? 'border-l-amber-500'
                        : job.isFeatured
                          ? 'border-l-blue-600'
                          : 'border-l-transparent hover:border-l-slate-300';

                    return (
                      <article
                        key={job.id}
                        onClick={() => handleOpenJob(job)}
                        className={`px-4 py-4 sm:px-6 sm:py-5 border-l-[3px] ${leftAccentClass} hover:bg-slate-50/90 transition-all cursor-pointer group flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-5`}
                      >
                        <div className="min-w-0 flex-1 space-y-1.5">
                          {/* Line 1: Crisp Job Title + Minimal Status Pill */}
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <h2 className="text-[15.5px] sm:text-[16.5px] font-bold text-slate-900 group-hover:text-blue-700 transition-colors leading-snug tracking-[-0.01em]">
                              {job.title}
                            </h2>
                            {isApplied && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                                <CheckCircle2 className="w-2.5 h-2.5" />
                                Applied
                              </span>
                            )}
                            {job.isFeatured && !isApplied && (
                              <span className="px-1.5 py-0.5 rounded bg-blue-50 border border-blue-200 text-[11px] font-bold uppercase tracking-wider text-blue-700">
                                Featured
                              </span>
                            )}
                            {showNew && !job.isFeatured && !isApplied && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                                New
                              </span>
                            )}
                          </div>

                          {/* Line 2: Organization & Location */}
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-slate-600">
                            <span className="font-semibold text-slate-800">{job.organization}</span>
                            {locLabel && (
                              <>
                                <span className="text-slate-300">·</span>
                                <span className="inline-flex items-center gap-1">
                                  <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                                  {locLabel}
                                </span>
                              </>
                            )}
                          </div>

                          {/* Line 3: Compact Scannable Fact Tokens (Category · Degree · Mode · Posts) */}
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {cleanCatLabel && (
                              <span className="px-2 py-0.5 rounded bg-slate-100 text-[11px] font-medium text-slate-700">
                                {cleanCatLabel}
                              </span>
                            )}
                            {compactQual && (
                              <span className="px-2 py-0.5 rounded bg-slate-50 border border-slate-200/90 text-[11px] font-semibold text-slate-700">
                                {compactQual}
                              </span>
                            )}
                            {compactMode && (
                              <span className="px-2 py-0.5 rounded bg-slate-50 border border-slate-200/90 text-[11px] font-medium text-slate-600">
                                {compactMode}
                              </span>
                            )}
                            {job.vacanciesCount && (
                              <span className="px-2 py-0.5 rounded bg-slate-50 border border-slate-200/90 text-[11px] font-mono font-medium text-slate-600">
                                {/^\d+$/.test(job.vacanciesCount.trim())
                                  ? `${job.vacanciesCount.trim()} Post${Number(job.vacanciesCount.trim()) > 1 ? 's' : ''}`
                                  : job.vacanciesCount}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Right: Structured Pay Scale + Deadline + Quick Actions */}
                        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                          <div className="flex flex-row sm:flex-col items-center sm:items-end gap-2 sm:gap-1.5 text-left sm:text-right">
                            {job.payScale && (
                              <span className="text-xs font-mono font-semibold text-slate-900 max-w-[175px] truncate">
                                {job.payScale}
                              </span>
                            )}
                            {renderDeadlineBadge(job)}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => handleWhatsAppShare(e, job)}
                              title="Share on WhatsApp"
                              className="p-1.5 rounded-md text-slate-400 hover:text-emerald-700 hover:bg-emerald-50 transition-colors cursor-pointer sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100"
                              aria-label="Share on WhatsApp"
                            >
                              <MessageCircle className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => toggleSaveJob(e, job.id)}
                              title={isSaved ? 'Remove from Saved Jobs' : 'Save Job'}
                              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                                isSaved
                                  ? 'text-amber-600 bg-amber-50'
                                  : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
                              }`}
                              aria-label="Save job"
                            >
                              <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-amber-500 text-amber-600' : ''}`} />
                            </button>
                            <ChevronRight className="hidden sm:block w-4 h-4 text-slate-300 group-hover:text-blue-600 group-hover:translate-x-0.5 transition-all shrink-0" />
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>

                {/* Integrated Directory Footer / Pagination */}
                {totalPages > 1 && (
                  <div className="border-t border-slate-200 bg-slate-50/60 px-4 sm:px-5 py-3 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
                    <span className="text-slate-500 font-mono text-[11px]">
                      Showing {(safePage - 1) * ITEMS_PER_PAGE + 1}–{Math.min(safePage * ITEMS_PER_PAGE, filteredJobs.length)} of {filteredJobs.length} listings
                    </span>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => goToPage(safePage - 1)}
                        disabled={safePage === 1}
                        className="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        <span>Prev</span>
                      </button>

                      {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
                        <button
                          key={pageNum}
                          type="button"
                          onClick={() => goToPage(pageNum)}
                          className={`w-7 h-7 rounded-md font-mono text-xs font-semibold transition-colors cursor-pointer ${
                            pageNum === safePage
                              ? 'bg-blue-700 text-white'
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
                        className="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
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
        </div>
      </div>

      {/* Programmatic State & Qualification Directory Links (SEO + Quick Jump) */}
      <section className="pt-4 border-t border-slate-200 space-y-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-bold text-slate-600 mr-1">By Qualification:</span>
          {[
            { slug: 'mlis', label: 'MLIS Jobs', filter: 'MLIS' },
            { slug: 'blis', label: 'BLIS Jobs', filter: 'BLIS' },
            { slug: 'ugc-net', label: 'UGC NET / SET', filter: 'UGC NET / SET' },
            { slug: 'phd', label: 'PhD Jobs', filter: 'PhD' },
            { slug: 'dlis-clis', label: 'CLIS / Diploma', filter: 'CLIS / Diploma' },
          ].map((ql) => (
            <a
              key={ql.slug}
              href={`/jobs/qualification/${ql.slug}`}
              onClick={(e) => {
                e.preventDefault();
                setSelectedQualification(ql.filter);
                setSelectedState('All');
                setCurrentPage(1);
                window.history.pushState({}, '', `/jobs/qualification/${ql.slug}`);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`px-2.5 py-1 rounded-full border font-semibold transition-colors ${
                selectedQualification === ql.filter
                  ? 'bg-blue-700 text-white border-blue-700'
                  : 'bg-white text-slate-600 border-slate-200 hover:border-blue-400 hover:text-blue-700'
              }`}
            >
              {ql.label}
            </a>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-bold text-slate-600 mr-1">By State:</span>
          {[
            { slug: 'delhi', label: 'Delhi' },
            { slug: 'maharashtra', label: 'Maharashtra' },
            { slug: 'telangana', label: 'Telangana' },
            { slug: 'uttar-pradesh', label: 'Uttar Pradesh' },
            { slug: 'rajasthan', label: 'Rajasthan' },
            { slug: 'karnataka', label: 'Karnataka' },
            { slug: 'tamil-nadu', label: 'Tamil Nadu' },
            { slug: 'west-bengal', label: 'West Bengal' },
            { slug: 'bihar', label: 'Bihar' },
            { slug: 'kerala', label: 'Kerala' },
            { slug: 'all-india', label: 'All India' },
          ].map((st) => (
            <a
              key={st.slug}
              href={`/jobs/state/${st.slug}`}
              onClick={(e) => {
                e.preventDefault();
                setSelectedState(st.label);
                setSelectedQualification('All');
                setCurrentPage(1);
                window.history.pushState({}, '', `/jobs/state/${st.slug}`);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`px-2.5 py-1 rounded-full border font-medium transition-colors ${
                selectedState === st.label
                  ? 'bg-blue-700 text-white border-blue-700'
                  : 'bg-white text-slate-600 border-slate-200 hover:border-blue-400 hover:text-blue-700'
              }`}
            >
              {st.label}
            </a>
          ))}
        </div>
      </section>

      <EditorialReviewerStrip scopeLabel="verified Librarian vacancies, recruitment PDFs & LIS events" />

      <SubmitJobModal
        isOpen={showSubmitModal}
        onClose={() => setShowSubmitModal(false)}
        categories={categories}
        defaultName={currentUser?.name || ''}
        defaultEmail={currentUser?.email || ''}
      />
    </div>
  );
};
