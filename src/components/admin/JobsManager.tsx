import React, { useEffect, useMemo, useState } from 'react';
import { confirmDialog, promptDialog, toast } from '../../utils/feedback';
import {
  Briefcase,
  Plus,
  Search,
  X,
  Edit,
  Trash2,
  Eye,
  EyeOff,
  Share2,
  Check,
  Copy,
  Pin,
  ExternalLink,
  SlidersHorizontal,
  BarChart2,
  Bookmark,
  Inbox,
  CheckCircle2,
  XCircle,
  Save,
  RefreshCw,
  Mail,
  Send,
} from 'lucide-react';
import type { Quiz } from '../../types/quiz';
import {
  type LisJob,
  type LisJobCategoryRecord,
  type PostBreakdownRow,
  type FeeBreakdownRow,
  type JobInsightsResponse,
  DEFAULT_JOB_CATEGORIES,
  JOB_COLOR_STYLES,
  SELECTION_PROCESS_OPTIONS,
  APPOINTMENT_PERIOD_OPTIONS,
  REQUIRED_DOCUMENTS_PRESETS,
  resolveJobCategoryMeta,
  INDIAN_STATES_LIST,
  APPLICATION_MODES,
  ORG_TYPES,
  formatJobDateLabel,
  buildJobShareText,
} from '../../types/job';

interface JobsManagerProps {
  quizzes: Quiz[];
}

const QUAL_QUICK_CHIPS = ['BLIS', 'MLIS', 'UGC NET', 'SET', 'PhD', 'CLIS / Diploma', 'Final Year Eligible'];
const POST_CAT_PRESETS = ['UR', 'OBC', 'EWS', 'SC', 'ST', 'PwBD'];
const FEE_CAT_PRESETS = [
  { label: 'UR / General', amount: '₹1,000' },
  { label: 'OBC / EWS', amount: '₹800' },
  { label: 'SC / ST / PwBD / Women', amount: 'Nil' },
  { label: 'Students', amount: '₹1,000' },
  { label: 'Faculty / Librarians', amount: '₹2,500' },
  { label: 'International Delegates', amount: '$50' },
];
const COLOR_OPTIONS = Object.keys(JOB_COLOR_STYLES);

const EMPTY_FORM = {
  category: 'govt_permanent',
  title: '',
  organization: '',
  organizationType: 'Central University',
  location: '',
  state: 'All India',
  country: 'India',
  advtNumber: '',
  vacanciesCount: '',
  postsBreakdown: [] as PostBreakdownRow[],
  qualification: '',
  payScale: '',
  applicationFee: '',
  feeBreakdown: [] as FeeBreakdownRow[],
  ageLimit: '',
  applicationMode: 'Online',
  postedDate: new Date().toISOString().split('T')[0],
  lastDate: '',
  hardCopyLastDate: '',
  eventDate: '',
  summary: '',
  eligibilityDetails: '',
  howToApply: '',
  selectionProcess: '',
  appointmentPeriod: '',
  requiredDocuments: '',
  applyUrl: '',
  officialPdfUrl: '',
  officialWebsiteUrl: '',
  applicationFormUrl: '',
  linkedQuizId: '',
  isFeatured: false,
  isPublished: true,
};

export const JobsManager: React.FC<JobsManagerProps> = ({ quizzes }) => {
  const [categories, setCategories] = useState<LisJobCategoryRecord[]>(DEFAULT_JOB_CATEGORIES);
  const [jobs, setJobs] = useState<LisJob[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'expired' | 'draft'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');

  const [showModal, setShowModal] = useState<boolean>(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [useCustomOrgType, setUseCustomOrgType] = useState<boolean>(false);
  const [useCustomMode, setUseCustomMode] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);

  // Community Submissions Moderation Queue State
  const [showCommunityQueue, setShowCommunityQueue] = useState(false);
  const [submissions, setSubmissions] = useState<Array<{
    id: number;
    submitter_name: string;
    submitter_email: string;
    category: string;
    title: string;
    organization: string;
    location: string;
    state: string;
    qualification: string;
    vacancies_count: string;
    last_date: string;
    official_url: string;
    pdf_url: string;
    notes: string | null;
    status: 'pending' | 'approved' | 'rejected';
    published_job_id: string | null;
    created_at: string;
  }>>([]);
  const [submissionCounts, setSubmissionCounts] = useState({ total: 0, pending: 0, approved: 0, rejected: 0 });
  const [submissionSettings, setSubmissionSettings] = useState({ enabled: true, requireSignIn: false, maxPerDay: 5 });
  const [submissionFilter, setSubmissionFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [loadingSubmissions, setLoadingSubmissions] = useState(false);
  const [savingSubSettings, setSavingSubSettings] = useState(false);
  const [activeSubmissionId, setActiveSubmissionId] = useState<number | null>(null);

  // Profile-Matching Job Alert Modal State
  const [matchAlertJob, setMatchAlertJob] = useState<LisJob | null>(null);
  const [matchLoading, setMatchLoading] = useState(false);
  const [matchSending, setMatchSending] = useState(false);
  const [matchIntro, setMatchIntro] = useState('');
  const [matchFallbackAll, setMatchFallbackAll] = useState(false);
  const [matchData, setMatchData] = useState<{
    totalProfilesChecked: number;
    totalUsersCount: number;
    alreadySentCount: number;
    eligiblePendingCount: number;
    criteria?: { state: string; requiresPhd: boolean; requiresNet: boolean; acceptsMlis: boolean; acceptsBlis: boolean; acceptsDlis: boolean };
    sample: Array<{ email: string; name: string; qualification: string; reasons: string[]; alreadySent: boolean }>;
  } | null>(null);

  const openMatchAlertModal = async (job: LisJob) => {
    setMatchAlertJob(job);
    setMatchData(null);
    setMatchIntro('');
    setMatchFallbackAll(false);
    setMatchLoading(true);
    try {
      const res = await fetch(`/api/admin/jobs/${encodeURIComponent(job.id)}/matching-candidates`, { credentials: 'include' });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not load matching profiles.');
      setMatchData(data);
    } catch (err: any) {
      toast.error(err.message || 'Failed to inspect matching profiles.');
    } finally {
      setMatchLoading(false);
    }
  };

  const handleSendMatchAlert = async () => {
    if (!matchAlertJob || matchSending) return;
    const targetCount = matchData?.eligiblePendingCount || 0;
    const confirmed = await confirmDialog({
      title: 'Send Profile-Matching Job Alert?',
      message: targetCount > 0
        ? `Send editorial job alert email for "${matchAlertJob.title}" to up to ${Math.min(40, targetCount)} matched candidate(s)? Already-emailed users are automatically skipped.`
        : `0 saved profiles matched strictly. Send to up to 40 unsent registered LIS aspirants instead?`,
      confirmText: 'Send Email Alert',
    });
    if (!confirmed) return;

    setMatchSending(true);
    try {
      const res = await fetch(`/api/admin/jobs/${encodeURIComponent(matchAlertJob.id)}/send-match-alert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          customIntro: matchIntro.trim() || undefined,
          maxRecipients: 40,
          includeAllRegisteredFallback: targetCount === 0 && matchFallbackAll,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to send alert.');
      toast.success(`Sent ${data.sent} matching job alert(s)${data.failed ? ` (${data.failed} failed)` : ''}.`);
      // Refresh preview counts
      await openMatchAlertModal(matchAlertJob);
    } catch (err: any) {
      toast.error(err.message || 'Email dispatch failed.');
    } finally {
      setMatchSending(false);
    }
  };

  const fetchSubmissions = async (filter = submissionFilter) => {
    setLoadingSubmissions(true);
    try {
      const res = await fetch(`/api/admin/jobs/submissions?status=${encodeURIComponent(filter)}`, { credentials: 'include' });
      const data = await res.json();
      if (data.success) {
        setSubmissions(data.submissions || []);
        if (data.counts) setSubmissionCounts(data.counts);
        if (data.settings) setSubmissionSettings(data.settings);
      }
    } catch { }
    finally {
      setLoadingSubmissions(false);
    }
  };

  const handleSaveSubmissionSettings = async () => {
    setSavingSubSettings(true);
    try {
      const res = await fetch('/api/admin/jobs/submission-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(submissionSettings),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setSubmissionSettings(data.settings);
        showToast('success', 'Community submission controls saved.');
      } else {
        showToast('error', data.error || 'Could not save controls.');
      }
    } catch {
      showToast('error', 'Network error saving controls.');
    } finally {
      setSavingSubSettings(false);
    }
  };

  const handleLoadSubmissionIntoEditor = (sub: (typeof submissions)[number]) => {
    setEditingId(null);
    setActiveSubmissionId(sub.id);
    setForm({
      ...EMPTY_FORM,
      category: sub.category || 'govt_permanent',
      title: sub.title || '',
      organization: sub.organization || '',
      location: sub.location || '',
      state: sub.state || '',
      qualification: sub.qualification || '',
      vacanciesCount: sub.vacancies_count || '',
      lastDate: sub.last_date || '',
      applyUrl: sub.official_url || '',
      officialPdfUrl: sub.pdf_url || '',
      officialWebsiteUrl: sub.official_url || '',
      summary: sub.notes || '',
      isPublished: true,
    });
    setShowModal(true);
  };

  const handleUpdateSubmissionStatus = async (id: number, status: 'approved' | 'rejected' | 'pending') => {
    try {
      const res = await fetch(`/api/admin/jobs/submissions/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ status }),
      });
      if (res.ok) {
        showToast('success', `Submission #${id} marked ${status}.`);
        fetchSubmissions(submissionFilter);
      }
    } catch {
      showToast('error', 'Could not update submission.');
    }
  };

  const handleDeleteSubmission = async (id: number) => {
    const ok = await confirmDialog({
      title: 'Delete Community Submission',
      message: `Permanently delete community submission #${id}?`,
      confirmText: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      const res = await fetch(`/api/admin/jobs/submissions/${id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        showToast('success', `Submission #${id} deleted.`);
        fetchSubmissions(submissionFilter);
      }
    } catch {
      showToast('error', 'Delete failed.');
    }
  };
  const [uploadingFileField, setUploadingFileField] = useState<'officialPdfUrl' | 'applicationFormUrl' | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Manage Categories Modal
  const [showCatModal, setShowCatModal] = useState<boolean>(false);
  const [editingCatSlug, setEditingCatSlug] = useState<string | null>(null);
  const [catForm, setCatForm] = useState({
    label: '',
    shortLabel: '',
    color: 'indigo',
    schemaType: 'JobPosting' as 'JobPosting' | 'Event' | 'Notification',
    sortOrder: 70,
  });
  const [catFeedback, setCatFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Job Insights Modal
  const [insightsData, setInsightsData] = useState<JobInsightsResponse | null>(null);
  const [insightsLoading, setInsightsLoading] = useState<boolean>(false);
  const [insightsTab, setInsightsTab] = useState<'events' | 'saved'>('events');
  const [insightsEventFilter, setInsightsEventFilter] = useState<'all' | 'clicks' | 'views'>('all');

  const openJobInsights = async (job: LisJob) => {
    setInsightsTab('events');
    setInsightsEventFilter('all');
    setInsightsLoading(true);
    setInsightsData({
      job: { id: job.id, title: job.title, organization: job.organization },
      summary: { views: job.viewsCount, applyClicks: 0, pdfClicks: 0, websiteClicks: 0, formClicks: 0, shares: 0, savedCount: job.savedCount || 0 },
      events: [],
      savedBy: [],
    });
    try {
      const res = await fetch(`/api/admin/jobs/${encodeURIComponent(job.id)}/insights`, { credentials: 'include' });
      const data = await res.json();
      if (res.ok && data?.summary) {
        setInsightsData(data);
      }
    } catch {
      showToast('error', 'Failed to load job insights');
    } finally {
      setInsightsLoading(false);
    }
  };

  const showToast = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    if (type === 'success') {
      setTimeout(() => setFeedback((curr) => (curr?.text === text ? null : curr)), 4000);
    }
  };

  const fetchAll = async () => {
    setLoading(true);
    try {
      const [catRes, jobsRes] = await Promise.all([
        fetch('/api/job-categories').then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch('/api/admin/jobs', { credentials: 'include' }).then((r) => r.json()),
      ]);
      if (catRes?.categories && Array.isArray(catRes.categories) && catRes.categories.length > 0) {
        setCategories(catRes.categories);
      }
      if (Array.isArray(jobsRes?.jobs)) {
        setJobs(jobsRes.jobs);
      } else {
        showToast('error', jobsRes?.error || 'Failed to load jobs');
      }
    } catch {
      showToast('error', 'Network error loading jobs');
    } finally {
      setLoading(false);
    }
    fetchSubmissions(submissionFilter);
  };

  useEffect(() => {
    fetchAll();
  }, []);

  const [aiOpen, setAiOpen] = useState(false);
  const [aiRawText, setAiRawText] = useState('');
  const [aiParsing, setAiParsing] = useState(false);
  const [aiFillStatus, setAiFillStatus] = useState<string | null>(null);

  const handleAiAutofillJob = async () => {
    if (aiRawText.trim().length < 30) {
      showToast('error', 'Paste at least 30 characters of the official notification text.');
      return;
    }
    setAiParsing(true);
    try {
      const res = await fetch('/api/admin/ai/parse-job', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ rawText: aiRawText }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'AI parsing failed');
      const rawJob = Array.isArray(json.job) ? (json.job[0] || {}) : (json.job || {});
      const parsed = rawJob && typeof rawJob === 'object' ? rawJob : {};
      const matchedCat = categories.find((c) => c.slug === parsed.category || c.label.toLowerCase().includes(String(parsed.category || '').toLowerCase()));
      const filledKeys = Object.values(parsed).filter((v) => typeof v === 'string' && v.trim().length > 0).length;
      setForm((prev) => ({
        ...prev,
        category: matchedCat ? matchedCat.slug : prev.category,
        title: parsed.title || prev.title,
        organization: parsed.organization || prev.organization,
        state: parsed.state || prev.state,
        location: parsed.location || prev.location,
        advtNumber: parsed.advtNumber || prev.advtNumber,
        vacanciesCount: parsed.vacanciesCount || prev.vacanciesCount,
        payScale: parsed.payScale || prev.payScale,
        qualification: parsed.qualification || prev.qualification,
        ageLimit: parsed.ageLimit || prev.ageLimit,
        applicationFee: parsed.applicationFee || prev.applicationFee,
        applicationMode: parsed.applicationMode || prev.applicationMode,
        appointmentPeriod: parsed.appointmentPeriod || prev.appointmentPeriod,
        selectionProcess: parsed.selectionProcess || prev.selectionProcess,
        requiredDocuments: parsed.requiredDocuments || prev.requiredDocuments,
        lastDate: parsed.lastDate || prev.lastDate,
        officialWebsiteUrl: parsed.officialWebsiteUrl || prev.officialWebsiteUrl,
        officialPdfUrl: parsed.officialNotificationUrl || prev.officialPdfUrl,
        summary: parsed.summary || prev.summary,
      }));
      if (parsed.applicationMode && !APPLICATION_MODES.includes(parsed.applicationMode)) {
        setUseCustomMode(true);
      }
      setAiOpen(false);
      setAiRawText('');
      setAiFillStatus(`✓ AI auto-filled ${filledKeys} fields below! Scroll down to review & click "Publish Job" or "Save as Draft" to save.`);
      showToast('success', `AI auto-filled ${filledKeys} fields! Click "Publish Job" at the bottom to save.`);
    } catch (e) {
      showToast('error', e instanceof Error ? e.message : 'AI Auto-Fill failed');
    } finally {
      setAiParsing(false);
    }
  };

  const openCreateModal = () => {
    setEditingId(null);
    setUseCustomOrgType(false);
    setUseCustomMode(false);
    setForm({
      ...EMPTY_FORM,
      category: categories[0]?.slug || 'govt_permanent',
      postedDate: new Date().toISOString().split('T')[0],
    });
    setShowModal(true);
  };

  const openEditModal = (job: LisJob, duplicate = false) => {
    setEditingId(duplicate ? null : job.id);
    const orgVal = job.organizationType || 'Central University';
    const modeVal = job.applicationMode || 'Online';
    setUseCustomOrgType(!ORG_TYPES.includes(orgVal));
    setUseCustomMode(!APPLICATION_MODES.includes(modeVal));
    setForm({
      category: job.category,
      title: duplicate ? `${job.title} (Copy)` : job.title,
      organization: job.organization,
      organizationType: orgVal,
      location: job.location || '',
      state: job.state || 'All India',
      country: job.country || 'India',
      advtNumber: job.advtNumber || '',
      vacanciesCount: job.vacanciesCount || '',
      postsBreakdown: Array.isArray(job.postsBreakdown) ? job.postsBreakdown : [],
      qualification: job.qualification || '',
      payScale: job.payScale || '',
      applicationFee: job.applicationFee || '',
      feeBreakdown: Array.isArray(job.feeBreakdown) ? job.feeBreakdown : [],
      ageLimit: job.ageLimit || '',
      applicationMode: modeVal,
      postedDate: job.postedDate || new Date().toISOString().split('T')[0],
      lastDate: job.lastDate || '',
      hardCopyLastDate: job.hardCopyLastDate || '',
      eventDate: job.eventDate || '',
      summary: job.summary || '',
      eligibilityDetails: job.eligibilityDetails || '',
      howToApply: job.howToApply || '',
      selectionProcess: job.selectionProcess || '',
      appointmentPeriod: job.appointmentPeriod || '',
      requiredDocuments: job.requiredDocuments || '',
      applyUrl: job.applyUrl || '',
      officialPdfUrl: job.officialPdfUrl || '',
      officialWebsiteUrl: job.officialWebsiteUrl || '',
      applicationFormUrl: job.applicationFormUrl || '',
      linkedQuizId: job.linkedQuizId || '',
      isFeatured: job.isFeatured,
      isPublished: duplicate ? false : job.isPublished,
    });
    setShowModal(true);
  };

  // Posts Breakdown Helpers
  const updatePostsBreakdown = (nextRows: PostBreakdownRow[]) => {
    const numericSum = nextRows.reduce((sum, r) => {
      const n = parseInt(String(r.count || '').replace(/[^\d]/g, ''), 10);
      return sum + (isNaN(n) ? 0 : n);
    }, 0);
    setForm((prev) => ({
      ...prev,
      postsBreakdown: nextRows,
      vacanciesCount: numericSum > 0 ? `${numericSum} ${numericSum === 1 ? 'Post' : 'Posts'}` : prev.vacanciesCount,
    }));
  };

  const addPostPreset = (label: string) => {
    if (form.postsBreakdown.some((r) => r.label.toLowerCase() === label.toLowerCase())) return;
    updatePostsBreakdown([...form.postsBreakdown, { label, count: '1' }]);
  };

  // Fee Breakdown Helpers
  const updateFeeBreakdown = (nextRows: FeeBreakdownRow[]) => {
    const summary = nextRows
      .filter((r) => r.label.trim() && r.amount.trim())
      .map((r) => `${r.label.trim()}: ${r.amount.trim()}`)
      .join(' · ');
    setForm((prev) => ({
      ...prev,
      feeBreakdown: nextRows,
      applicationFee: summary || prev.applicationFee,
    }));
  };

  const addFeePreset = (preset: FeeBreakdownRow) => {
    if (form.feeBreakdown.some((r) => r.label.toLowerCase() === preset.label.toLowerCase())) return;
    updateFeeBreakdown([...form.feeBreakdown, { ...preset }]);
  };

  const submitJobListing = async (overridePublish?: boolean) => {
    if (!form.title.trim() || !form.organization.trim()) {
      showToast('error', 'Title and Organization are required.');
      return;
    }
    const finalIsPublished = overridePublish !== undefined ? overridePublish : form.isPublished;
    const payload = { ...form, isPublished: finalIsPublished };
    setSaving(true);
    try {
      const url = editingId ? `/api/admin/jobs/${encodeURIComponent(editingId)}` : '/api/admin/jobs';
      const method = editingId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast('error', data.error || 'Failed to save listing');
      } else {
        if (activeSubmissionId) {
          fetch(`/api/admin/jobs/submissions/${activeSubmissionId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ status: 'approved', publishedJobId: data.job?.id || data.id || null }),
          }).catch(() => {});
          setActiveSubmissionId(null);
        }
        setShowModal(false);
        showToast(
          'success',
          finalIsPublished
            ? (editingId ? 'Job listing updated & published.' : 'Job listing published live.')
            : (editingId ? 'Job listing saved as draft.' : 'Job saved as draft.')
        );
        fetchAll();
      }
    } catch {
      showToast('error', 'Network error saving listing');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadJobFile = (field: 'officialPdfUrl' | 'applicationFormUrl', file?: File) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      showToast('error', 'File must be under 10 MB.');
      return;
    }
    setUploadingFileField(field);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await fetch('/api/admin/jobs/upload-file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ fileName: file.name, dataUrl: String(reader.result || '') }),
        });
        const data = await res.json();
        if (!res.ok || !data?.url) {
          showToast('error', data?.error || 'Upload failed.');
        } else {
          setForm((prev) => ({ ...prev, [field]: data.url }));
          showToast('success', `Uploaded "${file.name}" successfully.`);
        }
      } catch {
        showToast('error', 'Network error while uploading file.');
      } finally {
        setUploadingFileField(null);
      }
    };
    reader.onerror = () => {
      setUploadingFileField(null);
      showToast('error', 'Failed to read selected file.');
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitJobListing();
  };

  const toggleCommaChip = (currentVal: string, chip: string) => {
    const parts = currentVal
      .split(/\s*\+\s*|\s*,\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
    const exists = parts.some((p) => p.toLowerCase() === chip.toLowerCase());
    const next = exists ? parts.filter((p) => p.toLowerCase() !== chip.toLowerCase()) : [...parts, chip];
    return next.join(' + ');
  };

  const toggleDocChip = (currentVal: string, doc: string) => {
    const lines = currentVal
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const exists = lines.some((l) => l.toLowerCase() === doc.toLowerCase());
    const next = exists ? lines.filter((l) => l.toLowerCase() !== doc.toLowerCase()) : [...lines, doc];
    return next.join('\n');
  };

  const handleTogglePublish = async (job: LisJob) => {
    try {
      const res = await fetch(`/api/admin/jobs/${encodeURIComponent(job.id)}/toggle-publish`, {
        method: 'PATCH',
        credentials: 'include',
      });
      if (res.ok) {
        setJobs((prev) => prev.map((j) => (j.id === job.id ? { ...j, isPublished: !j.isPublished } : j)));
        showToast('success', job.isPublished ? 'Moved to draft.' : 'Published live.');
      }
    } catch {
      showToast('error', 'Failed to toggle publish status');
    }
  };

  const handleDelete = async (job: LisJob) => {
    const ok = await confirmDialog({
      title: 'Delete Job Listing',
      message: `Delete "${job.title}" (${job.organization})? This cannot be undone.`,
      confirmText: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      const res = await fetch(`/api/admin/jobs/${encodeURIComponent(job.id)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        setJobs((prev) => prev.filter((j) => j.id !== job.id));
        showToast('success', 'Listing deleted.');
      }
    } catch {
      showToast('error', 'Failed to delete listing');
    }
  };

  const handleCopyShare = async (job: LisJob) => {
    try {
      await navigator.clipboard.writeText(buildJobShareText(job));
      setCopiedId(job.id);
      setTimeout(() => setCopiedId((curr) => (curr === job.id ? null : curr)), 2000);
    } catch {
      await promptDialog({
        title: 'Copy Job Alert',
        message: 'Copy the formatted alert below:',
        defaultValue: buildJobShareText(job),
        confirmText: 'Done',
      });
    }
  };

  const appendQualificationChip = (chip: string) => {
    setForm((prev) => {
      const existing = prev.qualification.trim();
      if (!existing) return { ...prev, qualification: chip };
      if (existing.toLowerCase().includes(chip.toLowerCase())) return prev;
      return { ...prev, qualification: `${existing}, ${chip}` };
    });
  };

  // Category CRUD Handlers
  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catForm.label.trim()) {
      setCatFeedback({ type: 'error', text: 'Category label is required.' });
      return;
    }
    setCatFeedback(null);
    try {
      const url = editingCatSlug
        ? `/api/admin/job-categories/${encodeURIComponent(editingCatSlug)}`
        : '/api/admin/job-categories';
      const method = editingCatSlug ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(catForm),
      });
      const data = await res.json();
      if (!res.ok) {
        setCatFeedback({ type: 'error', text: data.error || 'Failed to save category' });
      } else {
        setCatFeedback({ type: 'success', text: editingCatSlug ? 'Category updated.' : 'Category created.' });
        setEditingCatSlug(null);
        setCatForm({ label: '', shortLabel: '', color: 'indigo', schemaType: 'JobPosting', sortOrder: 70 });
        fetchAll();
      }
    } catch {
      setCatFeedback({ type: 'error', text: 'Network error saving category.' });
    }
  };

  const handleDeleteCategory = async (cat: LisJobCategoryRecord) => {
    const ok = await confirmDialog({
      title: 'Delete Job Category',
      message: `Delete category "${cat.label}"?`,
      confirmText: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    setCatFeedback(null);
    try {
      const res = await fetch(`/api/admin/job-categories/${encodeURIComponent(cat.slug)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = await res.json();
      if (!res.ok) {
        setCatFeedback({ type: 'error', text: data.error || 'Could not delete category' });
      } else {
        setCatFeedback({ type: 'success', text: `Deleted "${cat.label}".` });
        fetchAll();
      }
    } catch {
      setCatFeedback({ type: 'error', text: 'Network error deleting category.' });
    }
  };

  const stats = useMemo(() => {
    const active = jobs.filter((j) => j.isPublished && !j.isExpired).length;
    const expired = jobs.filter((j) => j.isPublished && j.isExpired).length;
    const drafts = jobs.filter((j) => !j.isPublished).length;
    return { total: jobs.length, active, expired, drafts };
  }, [jobs]);

  const filteredJobs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return jobs.filter((j) => {
      if (statusFilter === 'active' && (!j.isPublished || j.isExpired)) return false;
      if (statusFilter === 'expired' && !j.isExpired) return false;
      if (statusFilter === 'draft' && j.isPublished) return false;
      if (categoryFilter !== 'all' && j.category !== categoryFilter) return false;
      if (q) {
        const hay = `${j.title} ${j.organization} ${j.location} ${j.state} ${j.country || ''} ${j.advtNumber}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [jobs, statusFilter, categoryFilter, searchTerm]);

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2 rounded-lg border border-slate-200 bg-slate-50 text-indigo-600 shrink-0">
            <Briefcase className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
              LIS Jobs, Notifications &amp; Events
            </h2>
            <p className="text-xs text-slate-500">
              Publish Indian or international vacancies, category-wise posts/fees, and manage custom categories.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              const next = !showCommunityQueue;
              setShowCommunityQueue(next);
              if (next) fetchSubmissions(submissionFilter);
            }}
            className={`px-3 py-2 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              showCommunityQueue
                ? 'bg-blue-700 text-white border-blue-700'
                : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
            }`}
          >
            <Inbox className="w-3.5 h-3.5" />
            <span>Community Queue</span>
            {submissionCounts.pending > 0 && (
              <span className={`px-1.5 py-0.5 rounded-full text-[11px] font-mono font-bold ${
                showCommunityQueue ? 'bg-white/20 text-white' : 'bg-rose-600 text-white'
              }`}>
                {submissionCounts.pending}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setCatFeedback(null);
              setEditingCatSlug(null);
              setShowCatModal(true);
            }}
            className="px-3 py-2 rounded-lg bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
            <span>Manage Categories</span>
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Job / Event</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Community Submissions Moderation Queue Panel */}
      {showCommunityQueue && (
        <div className="bg-white border border-blue-200 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Community Vacancy &amp; Event Moderation Queue</h3>
              <p className="text-xs text-slate-500">Verify official links and load directly into the Job Editor to publish live.</p>
            </div>
            <div className="flex flex-wrap items-center gap-3 bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs">
              <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={submissionSettings.enabled}
                  onChange={(e) => setSubmissionSettings((s) => ({ ...s, enabled: e.target.checked }))}
                  className="accent-blue-700"
                />
                <span>Allow Submissions</span>
              </label>
              <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={submissionSettings.requireSignIn}
                  onChange={(e) => setSubmissionSettings((s) => ({ ...s, requireSignIn: e.target.checked }))}
                  className="accent-blue-700"
                />
                <span>Require Sign-In</span>
              </label>
              <div className="inline-flex items-center gap-1 text-slate-600">
                <span>Max/day:</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={submissionSettings.maxPerDay}
                  onChange={(e) => setSubmissionSettings((s) => ({ ...s, maxPerDay: Math.max(1, Number(e.target.value) || 5) }))}
                  className="w-14 px-1.5 py-0.5 rounded border border-slate-200 bg-white font-bold text-slate-900"
                />
              </div>
              <button
                type="button"
                onClick={handleSaveSubmissionSettings}
                disabled={savingSubSettings}
                className="px-2.5 py-1 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3 h-3" />
                <span>{savingSubSettings ? 'Saving...' : 'Save'}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {([
                { id: 'pending', label: `Pending (${submissionCounts.pending})` },
                { id: 'approved', label: `Approved (${submissionCounts.approved})` },
                { id: 'rejected', label: `Rejected (${submissionCounts.rejected})` },
                { id: 'all', label: `All (${submissionCounts.total})` },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setSubmissionFilter(tab.id);
                    fetchSubmissions(tab.id);
                  }}
                  className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                    submissionFilter === tab.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => fetchSubmissions(submissionFilter)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingSubmissions ? 'animate-spin text-blue-700' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          {loadingSubmissions ? (
            <div className="p-6 text-center text-xs text-slate-500">Loading community submissions...</div>
          ) : submissions.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200">
              No community submissions in this filter.
            </div>
          ) : (
            <div className="space-y-2.5">
              {submissions.map((sub) => (
                <div key={sub.id} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-slate-500">#{sub.id}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold uppercase border ${
                          sub.status === 'pending'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : sub.status === 'approved'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}>
                          {sub.status}
                        </span>
                        <span className="font-bold text-slate-900 text-sm">{sub.title}</span>
                      </div>
                      <div className="text-slate-600 font-medium">
                        {sub.organization}
                        {(sub.location || sub.state) && ` · ${[sub.location, sub.state].filter(Boolean).join(', ')}`}
                        {sub.last_date && ` · Last Date: ${sub.last_date}`}
                        {sub.qualification && ` · ${sub.qualification}`}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Submitted by <strong>{sub.submitter_name}</strong> ({sub.submitter_email}) · {new Date(sub.created_at).toLocaleString()}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleLoadSubmissionIntoEditor(sub)}
                        className="px-2.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit className="w-3.5 h-3.5" />
                        <span>Load &amp; Publish</span>
                      </button>
                      {sub.status !== 'approved' && (
                        <button
                          type="button"
                          onClick={() => handleUpdateSubmissionStatus(sub.id, 'approved')}
                          className="px-2 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Approve</span>
                        </button>
                      )}
                      {sub.status !== 'rejected' && (
                        <button
                          type="button"
                          onClick={() => handleUpdateSubmissionStatus(sub.id, 'rejected')}
                          className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteSubmission(sub.id)}
                        className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="Delete submission"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-[11px]">
                    {sub.official_url && (
                      <a href={sub.official_url} target="_blank" rel="noopener noreferrer" className="text-blue-700 hover:underline inline-flex items-center gap-1 font-mono">
                        <ExternalLink className="w-3 h-3" /> Official URL
                      </a>
                    )}
                    {sub.pdf_url && (
                      <a href={sub.pdf_url} target="_blank" rel="noopener noreferrer" className="text-rose-700 hover:underline inline-flex items-center gap-1 font-mono">
                        <ExternalLink className="w-3 h-3" /> Notification PDF
                      </a>
                    )}
                    {sub.notes && <span className="text-slate-600">Note: {sub.notes}</span>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { key: 'all', label: 'Total Listings', value: stats.total },
          { key: 'active', label: 'Active Live', value: stats.active },
          { key: 'expired', label: 'Expired Archive', value: stats.expired },
          { key: 'draft', label: 'Drafts', value: stats.drafts },
        ].map((kpi) => (
          <button
            key={kpi.key}
            type="button"
            onClick={() => setStatusFilter(kpi.key as typeof statusFilter)}
            className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
              statusFilter === kpi.key
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white hover:bg-slate-50 text-slate-900 border-slate-200'
            }`}
          >
            <span className={`text-[11px] font-medium block ${statusFilter === kpi.key ? 'text-slate-300' : 'text-slate-500'}`}>
              {kpi.label}
            </span>
            <span className="text-lg font-bold font-mono tabular-nums">{kpi.value}</span>
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by title, institute, city, country, or advt no..."
            className="w-full pl-8 pr-8 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:bg-white focus:border-indigo-500"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none focus:bg-white focus:border-indigo-500 cursor-pointer"
        >
          <option value="all">All Categories</option>
          {categories.map((cat) => (
            <option key={cat.slug} value={cat.slug}>
              {cat.label}
            </option>
          ))}
        </select>
      </div>

      {/* Listings Table / Rows */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500 font-mono">Loading LIS jobs...</div>
        ) : filteredJobs.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-sm font-bold text-slate-900">No job listings found</p>
            <p className="text-xs text-slate-500">Click "Add Job / Event" to publish your first LIS vacancy or notification.</p>
          </div>
        ) : (
          filteredJobs.map((job) => {
            const catMeta = resolveJobCategoryMeta(job.category, categories);
            return (
              <div
                key={job.id}
                className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {!job.isPublished ? (
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 font-semibold">
                        Draft
                      </span>
                    ) : job.isExpired ? (
                      <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-semibold">
                        Expired
                      </span>
                    ) : (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                        Active
                      </span>
                    )}
                    {job.isFeatured && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold">
                        <Pin className="w-2.5 h-2.5" />
                        Pinned
                      </span>
                    )}
                    <span className={`px-1.5 py-0.5 rounded border font-medium ${catMeta.badgeClass}`}>
                      {catMeta.shortLabel}
                    </span>
                    <span className="text-slate-500 font-medium">{job.organization}</span>
                    <span className="text-slate-300">·</span>
                    <span className="text-slate-500">
                      {job.state === 'International / Abroad' ? (job.country || 'International') : job.state}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900 truncate">{job.title}</h3>
                    <a
                      href={`/jobs/${encodeURIComponent(job.slug || job.id)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-slate-400 hover:text-indigo-600 shrink-0"
                      title="Open public job page"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-slate-500">
                    <span>Last Date: {formatJobDateLabel(job.lastDate)}</span>
                    {job.vacanciesCount && <span>Posts: {job.vacanciesCount}</span>}
                    {job.qualification && <span>Qual: {job.qualification}</span>}
                    <span className="text-slate-700 font-semibold">{job.viewsCount} views</span>
                    <span className="text-indigo-700 font-semibold">{job.clicksCount || 0} link clicks</span>
                    <span className="text-amber-700 font-semibold">{job.savedCount || 0} saved</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => openJobInsights(job)}
                    title="View detailed visitor, link-click & saved-by analytics"
                    className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <BarChart2 className="w-3.5 h-3.5" />
                    <span>Insights</span>
                  </button>
                  {job.isPublished && (
                    <button
                      type="button"
                      onClick={() => openMatchAlertModal(job)}
                      title="Preview & email candidates whose saved career profile matches this vacancy"
                      className="px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>Match Alert</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleCopyShare(job)}
                    title="Copy formatted WhatsApp/Telegram alert"
                    className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                      copiedId === job.id
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                        : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-700'
                    }`}
                  >
                    {copiedId === job.id ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
                    <span>{copiedId === job.id ? 'Copied' : 'Share'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTogglePublish(job)}
                    title={job.isPublished ? 'Move to Draft' : 'Publish Live'}
                    className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
                  >
                    {job.isPublished ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5 text-emerald-600" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(job, true)}
                    title="Duplicate listing"
                    className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(job, false)}
                    title="Edit listing"
                    className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-indigo-600 cursor-pointer"
                  >
                    <Edit className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(job)}
                    title="Delete listing"
                    className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Add / Edit Job Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto">
          <form
            onSubmit={handleSave}
            className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-3xl max-h-[88dvh] sm:max-h-[92dvh] flex flex-col overflow-hidden my-auto"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  {editingId ? 'Edit LIS Job / Notification' : 'Add New LIS Job / Notification'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Only Title &amp; Organization are required — supports International jobs, custom modes, post &amp; fee tables.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {/* AI Auto-Fill from Raw Notification Text */}
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                    <span className="font-bold text-slate-900">AI Notification Auto-Fill</span>
                    <span className="text-[11px] text-slate-500">Paste official PDF/notification text to fill all fields in 1 click</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAiOpen((v) => !v)}
                    className="px-2.5 py-1 rounded-lg bg-white border border-indigo-200 text-indigo-700 font-semibold text-[11px] hover:bg-indigo-50 cursor-pointer"
                  >
                    {aiOpen ? 'Hide' : 'Paste Text'}
                  </button>
                </div>
                {aiFillStatus && (
                  <div className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                    {aiFillStatus}
                  </div>
                )}
                {aiOpen && (
                  <div className="space-y-2 pt-1">
                    <textarea
                      rows={4}
                      value={aiRawText}
                      onChange={(e) => setAiRawText(e.target.value)}
                      placeholder="Paste copied text from the official PDF, university notice, or advertisement..."
                      className="w-full p-2.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-indigo-500"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={handleAiAutofillJob}
                        disabled={aiParsing}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs disabled:opacity-50 cursor-pointer"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        {aiParsing ? 'Extracting Fields...' : 'Auto-Fill Form with AI'}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Row 1: Category + Title */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-4 space-y-1">
                  <label className="font-semibold text-slate-700 block">Category *</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-indigo-500"
                  >
                    {categories.map((cat) => (
                      <option key={cat.slug} value={cat.slug}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-8 space-y-1">
                  <label className="font-semibold text-slate-700 block">Post / Event Title *</label>
                  <input
                    type="text"
                    required
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    placeholder="e.g. Assistant University Librarian / Library Trainee"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* Row 2: Organization + Custom Org Type + Advt No */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-5 space-y-1">
                  <label className="font-semibold text-slate-700 block">Organization / Institute *</label>
                  <input
                    type="text"
                    required
                    value={form.organization}
                    onChange={(e) => setForm({ ...form, organization: e.target.value })}
                    placeholder="e.g. National Sanskrit University, Tirupati"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div className="sm:col-span-4 space-y-1">
                  <label className="font-semibold text-slate-700 block">Organization Type</label>
                  <select
                    value={useCustomOrgType ? '__custom__' : form.organizationType}
                    onChange={(e) => {
                      if (e.target.value === '__custom__') {
                        setUseCustomOrgType(true);
                        setForm({ ...form, organizationType: '' });
                      } else {
                        setUseCustomOrgType(false);
                        setForm({ ...form, organizationType: e.target.value });
                      }
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-indigo-500"
                  >
                    {ORG_TYPES.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                    <option value="__custom__">Custom / Other...</option>
                  </select>
                  {useCustomOrgType && (
                    <input
                      type="text"
                      value={form.organizationType}
                      onChange={(e) => setForm({ ...form, organizationType: e.target.value })}
                      placeholder="Type custom organization type..."
                      className="w-full mt-1.5 px-3 py-1.5 rounded-lg border border-indigo-300 bg-indigo-50/30 focus:outline-none focus:border-indigo-500"
                    />
                  )}
                </div>
                <div className="sm:col-span-3 space-y-1">
                  <label className="font-semibold text-slate-700 block">Advt. No.</label>
                  <input
                    type="text"
                    value={form.advtNumber}
                    onChange={(e) => setForm({ ...form, advtNumber: e.target.value })}
                    placeholder="NSKTU/2026/02"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* Row 3: Location, State / International, Country, Mode */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-4 space-y-1">
                  <label className="font-semibold text-slate-700 block">City / Location</label>
                  <input
                    type="text"
                    value={form.location}
                    onChange={(e) => setForm({ ...form, location: e.target.value })}
                    placeholder="e.g. Tirupati / Dubai / London"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div className="sm:col-span-4 space-y-1">
                  <label className="font-semibold text-slate-700 block">State / Scope</label>
                  <select
                    value={form.state}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        state: e.target.value,
                        country: e.target.value === 'International / Abroad' ? (form.country === 'India' ? '' : form.country) : 'India',
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-indigo-500"
                  >
                    {INDIAN_STATES_LIST.map((st) => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                  {form.state === 'International / Abroad' && (
                    <input
                      type="text"
                      value={form.country}
                      onChange={(e) => setForm({ ...form, country: e.target.value })}
                      placeholder="Country (e.g. UAE, UK, USA, Singapore)"
                      className="w-full mt-1.5 px-3 py-1.5 rounded-lg border border-indigo-300 bg-indigo-50/30 focus:outline-none focus:border-indigo-500"
                    />
                  )}
                </div>
                <div className="sm:col-span-4 space-y-1">
                  <label className="font-semibold text-slate-700 block">Application Mode</label>
                  <select
                    value={useCustomMode ? '__custom__' : form.applicationMode}
                    onChange={(e) => {
                      if (e.target.value === '__custom__') {
                        setUseCustomMode(true);
                        setForm({ ...form, applicationMode: '' });
                      } else {
                        setUseCustomMode(false);
                        setForm({ ...form, applicationMode: e.target.value });
                      }
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-indigo-500"
                  >
                    {APPLICATION_MODES.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                    <option value="__custom__">Custom / Other...</option>
                  </select>
                  {useCustomMode && (
                    <input
                      type="text"
                      value={form.applicationMode}
                      onChange={(e) => setForm({ ...form, applicationMode: e.target.value })}
                      placeholder="e.g. Online + Walk-in / Portal"
                      className="w-full mt-1.5 px-3 py-1.5 rounded-lg border border-indigo-300 bg-indigo-50/30 focus:outline-none focus:border-indigo-500"
                    />
                  )}
                </div>
              </div>

              {/* Row 4: Category-wise Posts Builder */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Vacancies / Category-wise Posts
                  </span>
                  <div className="flex flex-wrap items-center gap-1">
                    {POST_CAT_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => addPostPreset(preset)}
                        className="px-2 py-0.5 rounded bg-white hover:bg-indigo-50 border border-slate-200 text-[10.5px] font-semibold text-slate-600 hover:text-indigo-700 cursor-pointer"
                      >
                        + {preset}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => updatePostsBreakdown([...form.postsBreakdown, { label: '', count: '' }])}
                      className="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-[10.5px] font-semibold text-indigo-700 cursor-pointer"
                    >
                      + Custom
                    </button>
                  </div>
                </div>

                <input
                  type="text"
                  value={form.vacanciesCount}
                  onChange={(e) => setForm({ ...form, vacanciesCount: e.target.value })}
                  placeholder="Total summary (auto-sums breakdown below, or type e.g. 01 (UR) / 05 Posts)"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-indigo-500"
                />

                {form.postsBreakdown.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {form.postsBreakdown.map((row, idx) => (
                      <div key={idx} className="flex items-center gap-1 bg-white p-1.5 rounded-lg border border-slate-200">
                        <input
                          type="text"
                          value={row.label}
                          onChange={(e) => {
                            const next = [...form.postsBreakdown];
                            next[idx] = { ...next[idx], label: e.target.value };
                            updatePostsBreakdown(next);
                          }}
                          placeholder="UR / OBC"
                          className="w-20 px-1.5 py-1 text-[11px] font-semibold border-r border-slate-100 focus:outline-none"
                        />
                        <input
                          type="text"
                          value={row.count}
                          onChange={(e) => {
                            const next = [...form.postsBreakdown];
                            next[idx] = { ...next[idx], count: e.target.value };
                            updatePostsBreakdown(next);
                          }}
                          placeholder="2"
                          className="flex-1 min-w-0 px-1.5 py-1 text-[11px] font-mono focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => updatePostsBreakdown(form.postsBreakdown.filter((_, i) => i !== idx))}
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Row 5: Multi-Row Application Fee Builder */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Application / Registration Fee Structure
                  </span>
                  <div className="flex flex-wrap items-center gap-1">
                    {FEE_CAT_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => addFeePreset(preset)}
                        className="px-2 py-0.5 rounded bg-white hover:bg-indigo-50 border border-slate-200 text-[10.5px] font-semibold text-slate-600 hover:text-indigo-700 cursor-pointer"
                      >
                        + {preset.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => updateFeeBreakdown([...form.feeBreakdown, { label: '', amount: '' }])}
                      className="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-[10.5px] font-semibold text-indigo-700 cursor-pointer"
                    >
                      + Custom Row
                    </button>
                  </div>
                </div>

                <input
                  type="text"
                  value={form.applicationFee}
                  onChange={(e) => setForm({ ...form, applicationFee: e.target.value })}
                  placeholder="Quick fee summary (auto-filled from rows below, or type e.g. Nil / ₹800)"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-indigo-500"
                />

                {form.feeBreakdown.length > 0 && (
                  <div className="space-y-1.5">
                    {form.feeBreakdown.map((row, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={row.label}
                          onChange={(e) => {
                            const next = [...form.feeBreakdown];
                            next[idx] = { ...next[idx], label: e.target.value };
                            updateFeeBreakdown(next);
                          }}
                          placeholder="Category (e.g. UR / OBC / EWS)"
                          className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs focus:outline-none focus:border-indigo-500"
                        />
                        <input
                          type="text"
                          value={row.amount}
                          onChange={(e) => {
                            const next = [...form.feeBreakdown];
                            next[idx] = { ...next[idx], amount: e.target.value };
                            updateFeeBreakdown(next);
                          }}
                          placeholder="₹800 / Nil / $50"
                          className="w-32 sm:w-40 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-mono text-xs focus:outline-none focus:border-indigo-500"
                        />
                        <button
                          type="button"
                          onClick={() => updateFeeBreakdown(form.feeBreakdown.filter((_, i) => i !== idx))}
                          className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Row 6: Qualification + Pay + Age */}
              <div className="space-y-1.5">
                <label className="font-semibold text-slate-700 block">Qualification</label>
                <input
                  type="text"
                  value={form.qualification}
                  onChange={(e) => setForm({ ...form, qualification: e.target.value })}
                  placeholder="e.g. MLIS, UGC NET / SET"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-indigo-500"
                />
                <div className="flex flex-wrap gap-1.5">
                  {QUAL_QUICK_CHIPS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => appendQualificationChip(chip)}
                      className="px-2 py-0.5 rounded bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-600 text-[11px] font-medium cursor-pointer transition-colors"
                    >
                      + {chip}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700 block">Pay Scale / Stipend</label>
                  <input
                    type="text"
                    value={form.payScale}
                    onChange={(e) => setForm({ ...form, payScale: e.target.value })}
                    placeholder="Pay Level 10 / ₹15,000 pm / £38,000 pa"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700 block">Age Limit</label>
                  <input
                    type="text"
                    value={form.ageLimit}
                    onChange={(e) => setForm({ ...form, ageLimit: e.target.value })}
                    placeholder="Max 26 yrs / As per UGC"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* Row 7: Dates (+ Optional Time) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700 block">Posted Date</label>
                  <input
                    type="date"
                    value={(form.postedDate || '').slice(0, 10)}
                    onChange={(e) => setForm({ ...form, postedDate: e.target.value })}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
                {([
                  { key: 'lastDate' as const, label: 'Last Date (Auto-Expire)' },
                  { key: 'hardCopyLastDate' as const, label: 'Hard Copy Last Date' },
                  { key: 'eventDate' as const, label: 'Walk-in / Event Date' },
                ]).map(({ key, label }) => {
                  const raw = form[key] || '';
                  const m = raw.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}))?/);
                  const datePart = m ? m[1] : '';
                  const timePart = m && m[2] ? m[2] : '';
                  return (
                    <div key={key} className="space-y-1">
                      <label className="font-semibold text-slate-700 block">{label}</label>
                      <input
                        type="date"
                        value={datePart}
                        onChange={(e) => {
                          const d = e.target.value;
                          setForm({ ...form, [key]: d ? (timePart ? `${d}T${timePart}` : d) : '' });
                        }}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-200 font-mono focus:outline-none focus:border-indigo-500"
                      />
                      <div className="flex items-center gap-1.5">
                        <input
                          type="time"
                          value={timePart}
                          disabled={!datePart}
                          onChange={(e) => {
                            const t = e.target.value;
                            if (!datePart) return;
                            setForm({ ...form, [key]: t ? `${datePart}T${t}` : datePart });
                          }}
                          title="Optional cutoff time (IST)"
                          className="w-full px-2 py-1 rounded-md border border-slate-200 font-mono text-[11px] text-slate-700 disabled:bg-slate-50 disabled:text-slate-400 focus:outline-none focus:border-indigo-500"
                        />
                        {timePart && (
                          <button
                            type="button"
                            onClick={() => setForm({ ...form, [key]: datePart })}
                            title="Clear time"
                            className="px-1.5 py-1 rounded text-[10px] font-semibold text-slate-500 hover:text-rose-600 border border-slate-200 bg-white cursor-pointer"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                      <span className="text-[10px] text-slate-400 block">Time optional (IST)</span>
                    </div>
                  );
                })}
              </div>

              {/* Row 8: 4 Official Link Slots */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-3">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                  Official Links (Fill whichever apply)
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="font-semibold text-slate-700 block">Apply Online / Registration URL</label>
                    <input
                      type="url"
                      value={form.applyUrl}
                      onChange={(e) => setForm({ ...form, applyUrl: e.target.value })}
                      placeholder="https://...samarth.edu.in/..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="font-semibold text-slate-700 block">Official Notification PDF URL</label>
                      <label className="text-[10.5px] font-semibold text-indigo-700 hover:text-indigo-800 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded cursor-pointer">
                        {uploadingFileField === 'officialPdfUrl' ? 'Uploading...' : '↑ Upload PDF'}
                        <input
                          type="file"
                          accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.webp"
                          className="hidden"
                          disabled={uploadingFileField !== null}
                          onChange={(e) => {
                            handleUploadJobFile('officialPdfUrl', e.target.files?.[0]);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                    <input
                      type="text"
                      value={form.officialPdfUrl}
                      onChange={(e) => setForm({ ...form, officialPdfUrl: e.target.value })}
                      placeholder="https://.../notification.pdf or upload above"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-semibold text-slate-700 block">Official Website / Careers URL</label>
                    <input
                      type="url"
                      value={form.officialWebsiteUrl}
                      onChange={(e) => setForm({ ...form, officialWebsiteUrl: e.target.value })}
                      placeholder="https://www.nitk.ac.in/"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="font-semibold text-slate-700 block">Offline / Application Form (URL or PDF/DOC)</label>
                      <label className="text-[10.5px] font-semibold text-emerald-700 hover:text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded cursor-pointer">
                        {uploadingFileField === 'applicationFormUrl' ? 'Uploading...' : '↑ Upload Offline Form'}
                        <input
                          type="file"
                          accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.webp"
                          className="hidden"
                          disabled={uploadingFileField !== null}
                          onChange={(e) => {
                            handleUploadJobFile('applicationFormUrl', e.target.files?.[0]);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                    <input
                      type="text"
                      value={form.applicationFormUrl}
                      onChange={(e) => setForm({ ...form, applicationFormUrl: e.target.value })}
                      placeholder="https://.../application-form.pdf or upload offline form"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
              </div>

              {/* Row 8.5: Selection Process, Appointment Period & Required Documents */}
              <div className="p-3.5 rounded-xl bg-indigo-50/40 border border-indigo-200/70 space-y-3.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 block">
                  Selection Process, Appointment Period &amp; Required Documents
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {/* Selection Process */}
                  <div className="space-y-1.5">
                    <label className="font-semibold text-slate-700 block">
                      Selection Process <span className="text-[10px] font-normal text-slate-400">(click presets or type custom)</span>
                    </label>
                    <input
                      type="text"
                      value={form.selectionProcess}
                      onChange={(e) => setForm({ ...form, selectionProcess: e.target.value })}
                      placeholder="e.g., Written Test + Skill Test + Interview (or custom)"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-indigo-500"
                    />
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {SELECTION_PROCESS_OPTIONS.map((opt) => {
                        const active = form.selectionProcess.toLowerCase().includes(opt.toLowerCase());
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setForm({ ...form, selectionProcess: toggleCommaChip(form.selectionProcess, opt) })}
                            className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold border transition-colors cursor-pointer ${
                              active
                                ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300 hover:text-indigo-700'
                            }`}
                          >
                            {active ? '✓ ' : '+ '}{opt}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Appointment Period */}
                  <div className="space-y-1.5">
                    <label className="font-semibold text-slate-700 block">
                      Appointment Period / Tenure <span className="text-[10px] font-normal text-slate-400">(preset or custom)</span>
                    </label>
                    <input
                      type="text"
                      value={form.appointmentPeriod}
                      onChange={(e) => setForm({ ...form, appointmentPeriod: e.target.value })}
                      placeholder="e.g., Permanent / Regular, 1 Year (Extendable), 6 Months..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-indigo-500"
                    />
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {APPOINTMENT_PERIOD_OPTIONS.map((opt) => {
                        const active = form.appointmentPeriod.trim().toLowerCase() === opt.toLowerCase();
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setForm({ ...form, appointmentPeriod: active ? '' : opt })}
                            className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold border transition-colors cursor-pointer ${
                              active
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-white text-slate-600 border-slate-200 hover:border-emerald-300 hover:text-emerald-700'
                            }`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Required Documents */}
                <div className="space-y-1.5">
                  <label className="font-semibold text-slate-700 block">
                    Required Documents <span className="text-[10px] font-normal text-slate-400">(one per line — click presets or type custom)</span>
                  </label>
                  <textarea
                    rows={3}
                    value={form.requiredDocuments}
                    onChange={(e) => setForm({ ...form, requiredDocuments: e.target.value })}
                    placeholder="Updated Resume / CV&#10;BLIS / MLIS Degree & Marksheets&#10;Experience Certificate..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-indigo-500"
                  />
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {REQUIRED_DOCUMENTS_PRESETS.map((doc) => {
                      const active = form.requiredDocuments.toLowerCase().includes(doc.toLowerCase());
                      return (
                        <button
                          key={doc}
                          type="button"
                          onClick={() => setForm({ ...form, requiredDocuments: toggleDocChip(form.requiredDocuments, doc) })}
                          className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400 hover:text-slate-900'
                          }`}
                        >
                          {active ? '✓ ' : '+ '}{doc}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Row 9: Descriptions */}
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700 block">Overview / Short Summary</label>
                  <textarea
                    rows={2}
                    value={form.summary}
                    onChange={(e) => setForm({ ...form, summary: e.target.value })}
                    placeholder="Brief overview of the post, department, duration, or conference theme..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="font-semibold text-slate-700 block">Eligibility &amp; Experience Details</label>
                    <textarea
                      rows={3}
                      value={form.eligibilityDetails}
                      onChange={(e) => setForm({ ...form, eligibilityDetails: e.target.value })}
                      placeholder="Essential & desirable qualifications, percentage criteria, NET/PhD requirements..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-semibold text-slate-700 block">How to Apply / Postal Address</label>
                    <textarea
                      rows={3}
                      value={form.howToApply}
                      onChange={(e) => setForm({ ...form, howToApply: e.target.value })}
                      placeholder="Step-by-step instructions or Speed Post address for hard copy..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
              </div>

              {/* Row 10: Optional Related Mock Test + Flags */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center pt-1">
                <div className="sm:col-span-7 space-y-1">
                  <label className="font-semibold text-slate-700 block">Link Related Evalnium Mock Test (Optional)</label>
                  <select
                    value={form.linkedQuizId}
                    onChange={(e) => setForm({ ...form, linkedQuizId: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="">None</option>
                    {quizzes
                      .filter((q) => q.isPublished)
                      .map((q) => (
                        <option key={q.id} value={q.id}>
                          {q.title}
                        </option>
                      ))}
                  </select>
                </div>
                <div className="sm:col-span-5 flex flex-wrap items-center gap-4 pt-4">
                  <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.isFeatured}
                      onChange={(e) => setForm({ ...form, isFeatured: e.target.checked })}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span>Pin Featured</span>
                  </label>
                  <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.isPublished}
                      onChange={(e) => setForm({ ...form, isPublished: e.target.checked })}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span>Publish Live</span>
                  </label>
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => submitJobListing(false)}
                className="px-4 py-2 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 text-amber-900 text-xs font-semibold cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save as Draft'}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => submitJobListing(true)}
                className="px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {saving ? 'Publishing...' : editingId ? 'Save & Publish' : 'Publish Live'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Job Engagement Insights Modal */}
      {insightsData && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-3xl max-h-[88dvh] sm:max-h-[90dvh] flex flex-col overflow-hidden my-auto">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/70">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                  Insights: {insightsData.job.title}
                </h3>
                <p className="text-[11px] text-slate-500 truncate">{insightsData.job.organization}</p>
              </div>
              <button
                type="button"
                onClick={() => setInsightsData(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs">
              {/* KPI Strip */}
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {[
                  { label: 'Views', value: insightsData.summary.views, tone: 'text-slate-900' },
                  { label: 'Apply Clicks', value: insightsData.summary.applyClicks, tone: 'text-indigo-700' },
                  { label: 'PDF Clicks', value: insightsData.summary.pdfClicks, tone: 'text-slate-800' },
                  { label: 'Web / Form', value: insightsData.summary.websiteClicks + insightsData.summary.formClicks, tone: 'text-sky-700' },
                  { label: 'Shares', value: insightsData.summary.shares, tone: 'text-emerald-700' },
                  { label: 'Saved', value: insightsData.summary.savedCount, tone: 'text-amber-700' },
                ].map((k) => (
                  <div key={k.label} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 text-center">
                    <span className="block text-[10px] font-semibold uppercase text-slate-500">{k.label}</span>
                    <span className={`block text-base font-bold font-mono mt-0.5 ${k.tone}`}>{k.value}</span>
                  </div>
                ))}
              </div>

              {/* Sub-tabs */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                <div className="inline-flex items-center bg-slate-100 p-1 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setInsightsTab('events')}
                    className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                      insightsTab === 'events' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    Visitors &amp; Link Clicks ({insightsData.events.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setInsightsTab('saved')}
                    className={`px-3 py-1 rounded-md text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                      insightsTab === 'saved' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    <Bookmark className="w-3 h-3" />
                    Saved By Students ({insightsData.savedBy.length})
                  </button>
                </div>

                {insightsTab === 'events' && (
                  <div className="inline-flex items-center gap-1 text-[11px]">
                    {(['all', 'clicks', 'views'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setInsightsEventFilter(f)}
                        className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                          insightsEventFilter === f
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-50 border border-slate-200 text-slate-600'
                        }`}
                      >
                        {f === 'all' ? 'All' : f === 'clicks' ? 'Link Clicks' : 'Views'}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {insightsLoading ? (
                <div className="py-8 text-center text-slate-500 font-mono">Loading insights...</div>
              ) : insightsTab === 'events' ? (
                (() => {
                  const rows = insightsData.events.filter((ev) => {
                    if (insightsEventFilter === 'clicks') return ev.eventType.startsWith('click_') || ev.eventType === 'share';
                    if (insightsEventFilter === 'views') return ev.eventType === 'view';
                    return true;
                  });
                  if (rows.length === 0) {
                    return <div className="py-8 text-center text-slate-500">No tracked visits or link clicks yet.</div>;
                  }
                  const EVENT_LABELS: Record<string, { label: string; cls: string }> = {
                    view: { label: 'Viewed Job', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
                    click_apply: { label: 'Clicked Apply Online', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
                    click_pdf: { label: 'Clicked Notification PDF', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
                    click_website: { label: 'Clicked Official Website', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
                    click_form: { label: 'Clicked Form / Brochure', cls: 'bg-violet-50 text-violet-700 border-violet-200' },
                    share: { label: 'Shared Job Alert', cls: 'bg-teal-50 text-teal-700 border-teal-200' },
                    save: { label: 'Saved Job', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
                  };
                  return (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                      {rows.map((ev) => {
                        const badge = EVENT_LABELS[ev.eventType] || { label: ev.eventType, cls: 'bg-slate-100 text-slate-700 border-slate-200' };
                        return (
                          <div key={ev.id} className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white">
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className={`px-2 py-0.5 rounded border text-[10.5px] font-semibold ${badge.cls}`}>
                                  {badge.label}
                                </span>
                                <span className="font-semibold text-slate-900">{ev.userName}</span>
                                {ev.userEmail && <span className="font-mono text-[11px] text-slate-500">{ev.userEmail}</span>}
                              </div>
                              <div className="text-[10.5px] font-mono text-slate-400">
                                {ev.device || 'Unknown Device'} · {ev.ipAddress || '—'}
                              </div>
                            </div>
                            <span className="text-[11px] font-mono text-slate-500 shrink-0">
                              {ev.createdAt ? new Date(ev.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()
              ) : insightsData.savedBy.length === 0 ? (
                <div className="py-8 text-center text-slate-500">No signed-in students have saved this job yet.</div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {insightsData.savedBy.map((row, idx) => (
                    <div key={`${row.userEmail}-${idx}`} className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-white">
                      <div className="min-w-0">
                        <span className="font-semibold text-slate-900 block truncate">{row.userName}</span>
                        <span className="font-mono text-[11px] text-slate-500">{row.userEmail}</span>
                      </div>
                      <span className="text-[11px] font-mono text-slate-500 shrink-0">
                        {row.createdAt ? new Date(row.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Manage Custom Categories Modal */}
      {showCatModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">Manage Job Categories</h3>
                <p className="text-[11px] text-slate-500">Add, rename, or remove categories shown on /jobs and in Admin.</p>
              </div>
              <button
                type="button"
                onClick={() => setShowCatModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {catFeedback && (
                <div
                  className={`px-3 py-2 rounded-lg border text-xs font-semibold ${
                    catFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {catFeedback.text}
                </div>
              )}

              {/* Add / Edit Category Form */}
              <form onSubmit={handleSaveCategory} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800">
                    {editingCatSlug ? `Edit Category (${editingCatSlug})` : 'Add New Category'}
                  </span>
                  {editingCatSlug && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCatSlug(null);
                        setCatForm({ label: '', shortLabel: '', color: 'indigo', schemaType: 'JobPosting', sortOrder: 70 });
                      }}
                      className="text-[11px] text-indigo-600 font-semibold hover:underline cursor-pointer"
                    >
                      Cancel Edit
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    required
                    value={catForm.label}
                    onChange={(e) => setCatForm({ ...catForm, label: e.target.value })}
                    placeholder="Tab Label (e.g. International Jobs)"
                    className="px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-indigo-500"
                  />
                  <input
                    type="text"
                    value={catForm.shortLabel}
                    onChange={(e) => setCatForm({ ...catForm, shortLabel: e.target.value })}
                    placeholder="Short Badge (e.g. International)"
                    className="px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-indigo-500"
                  />
                  <select
                    value={catForm.color}
                    onChange={(e) => setCatForm({ ...catForm, color: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-indigo-500"
                  >
                    {COLOR_OPTIONS.map((c) => (
                      <option key={c} value={c}>Color: {c}</option>
                    ))}
                  </select>
                  <select
                    value={catForm.schemaType}
                    onChange={(e) => setCatForm({ ...catForm, schemaType: e.target.value as 'JobPosting' | 'Event' | 'Notification' })}
                    className="px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="JobPosting">SEO Schema: Google Jobs (JobPosting)</option>
                    <option value="Event">SEO Schema: Conference / Event</option>
                    <option value="Notification">SEO Schema: General Notification</option>
                  </select>
                </div>

                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold cursor-pointer"
                >
                  {editingCatSlug ? 'Update Category' : 'Add Category'}
                </button>
              </form>

              {/* Existing Categories List */}
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {categories.map((cat) => {
                  const style = JOB_COLOR_STYLES[cat.color] || JOB_COLOR_STYLES.indigo;
                  return (
                    <div key={cat.slug} className="px-3.5 py-2.5 flex items-center justify-between gap-2 bg-white">
                      <div className="min-w-0 flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${style.dotClass}`} />
                        <div className="min-w-0">
                          <span className="font-semibold text-slate-900 block truncate">{cat.label}</span>
                          <span className="text-[10.5px] font-mono text-slate-400">
                            {cat.slug} · {cat.schemaType}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCatSlug(cat.slug);
                            setCatForm({
                              label: cat.label,
                              shortLabel: cat.shortLabel,
                              color: cat.color,
                              schemaType: cat.schemaType,
                              sortOrder: cat.sortOrder,
                            });
                          }}
                          className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-indigo-600 cursor-pointer"
                          title="Edit category"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCategory(cat)}
                          className="p-1.5 rounded-lg border border-slate-200 hover:bg-rose-50 text-rose-600 cursor-pointer"
                          title="Delete category"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Profile-Matching Job Alert Modal */}
      {matchAlertJob && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget && !matchSending) setMatchAlertJob(null);
          }}
        >
          <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-2xl max-h-[88dvh] flex flex-col overflow-hidden my-auto">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wider text-blue-700">Profile-Matching Job Alert</div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                  {matchAlertJob.title} — {matchAlertJob.organization}
                </h3>
              </div>
              <button
                type="button"
                disabled={matchSending}
                onClick={() => setMatchAlertJob(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {matchLoading ? (
                <div className="py-8 text-center text-xs text-slate-500">Scanning saved candidate career profiles...</div>
              ) : matchData ? (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="text-[11px] font-semibold text-slate-500">Profiles Checked</div>
                      <div className="text-lg font-bold text-slate-900">{matchData.totalProfilesChecked}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-blue-50 border border-blue-200">
                      <div className="text-[11px] font-semibold text-blue-700">Ready to Send</div>
                      <div className="text-lg font-bold text-blue-900">{matchData.eligiblePendingCount}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                      <div className="text-[11px] font-semibold text-emerald-700">Already Emailed</div>
                      <div className="text-lg font-bold text-emerald-900">{matchData.alreadySentCount}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="text-[11px] font-semibold text-slate-500">Total Users</div>
                      <div className="text-lg font-bold text-slate-900">{matchData.totalUsersCount}</div>
                    </div>
                  </div>

                  {matchData.criteria && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="font-semibold text-slate-600">Detected Match Rules:</span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">State: {matchData.criteria.state}</span>
                      {matchData.criteria.acceptsMlis && <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-medium">MLIS</span>}
                      {matchData.criteria.acceptsBlis && <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-medium">BLIS</span>}
                      {matchData.criteria.requiresNet && <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 font-medium">UGC NET / SET</span>}
                      {matchData.criteria.requiresPhd && <span className="px-2 py-0.5 rounded bg-purple-50 text-purple-700 font-medium">PhD</span>}
                      {matchData.criteria.acceptsDlis && <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">DLIS / Diploma</span>}
                    </div>
                  )}

                  {matchData.sample.length > 0 ? (
                    <div className="border border-slate-200 rounded-xl overflow-hidden">
                      <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
                        Matched Career Profiles ({matchData.sample.length})
                      </div>
                      <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 text-xs">
                        {matchData.sample.map((c) => (
                          <div key={c.email} className="px-3.5 py-2 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 truncate">{c.name} <span className="font-normal text-slate-500">({c.email})</span></div>
                              <div className="text-[11px] text-slate-500">{c.qualification} · {c.reasons.join(' · ')}</div>
                            </div>
                            <span className={`text-[11px] font-semibold px-2 py-0.5 rounded shrink-0 ${c.alreadySent ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-blue-700'}`}>
                              {c.alreadySent ? 'Sent' : 'Pending'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2 text-xs text-amber-900">
                      <p className="font-semibold">No saved career profiles matched this vacancy strictly yet.</p>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={matchFallbackAll}
                          onChange={(e) => setMatchFallbackAll(e.target.checked)}
                          className="accent-blue-700"
                        />
                        <span>Fallback: Send to unsent registered LIS aspirants (up to 40 per batch)</span>
                      </label>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Optional Custom Intro Note (leave blank for standard editorial copy)
                    </label>
                    <textarea
                      rows={2}
                      value={matchIntro}
                      onChange={(e) => setMatchIntro(e.target.value)}
                      placeholder="e.g. Applications close this Friday — verify your experience with our free calculator before applying."
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                    />
                  </div>
                </>
              ) : null}
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500">Uses Evalnium editorial email card + auto duplicate guard.</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={matchSending}
                  onClick={() => setMatchAlertJob(null)}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={matchSending || matchLoading || (!matchData?.eligiblePendingCount && !matchFallbackAll)}
                  onClick={handleSendMatchAlert}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-bold"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{matchSending ? 'Sending...' : 'Send Matching Alert'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
