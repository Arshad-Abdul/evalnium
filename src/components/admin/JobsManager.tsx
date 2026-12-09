import React, { useEffect, useMemo, useState } from 'react';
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
} from 'lucide-react';
import type { Quiz } from '../../types/quiz';
import {
  type LisJob,
  type LisJobCategory,
  JOB_CATEGORY_META,
  INDIAN_STATES_LIST,
  APPLICATION_MODES,
  formatJobDateLabel,
  buildJobShareText,
} from '../../types/job';

interface JobsManagerProps {
  quizzes: Quiz[];
}

const ORG_TYPES = [
  'IIT / NIT / IIM',
  'Central University',
  'State University',
  'Research Lab (CSIR / DRDO / ISRO)',
  'School (KVS / NVS / EMRS / Private)',
  'Govt Ministry / PSC / UPSC',
  'Association / Conference Body',
  'Other',
];

const QUAL_QUICK_CHIPS = ['BLIS', 'MLIS', 'UGC NET', 'SET', 'PhD', 'CLIS / Diploma', 'Final Year Eligible'];

const EMPTY_FORM = {
  category: 'govt_permanent' as LisJobCategory,
  title: '',
  organization: '',
  organizationType: 'Central University',
  location: '',
  state: 'All India',
  advtNumber: '',
  vacanciesCount: '',
  qualification: '',
  payScale: '',
  applicationFee: '',
  ageLimit: '',
  applicationMode: 'Online',
  postedDate: new Date().toISOString().split('T')[0],
  lastDate: '',
  hardCopyLastDate: '',
  eventDate: '',
  summary: '',
  eligibilityDetails: '',
  howToApply: '',
  applyUrl: '',
  officialPdfUrl: '',
  officialWebsiteUrl: '',
  applicationFormUrl: '',
  linkedQuizId: '',
  isFeatured: false,
  isPublished: true,
};

export const JobsManager: React.FC<JobsManagerProps> = ({ quizzes }) => {
  const [jobs, setJobs] = useState<LisJob[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'expired' | 'draft'>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | LisJobCategory>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');

  const [showModal, setShowModal] = useState<boolean>(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const showToast = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    if (type === 'success') {
      setTimeout(() => setFeedback((curr) => (curr?.text === text ? null : curr)), 4000);
    }
  };

  const fetchJobs = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/jobs', { credentials: 'include' });
      const data = await res.json();
      if (res.ok && Array.isArray(data.jobs)) {
        setJobs(data.jobs);
      } else {
        showToast('error', data.error || 'Failed to load jobs');
      }
    } catch {
      showToast('error', 'Network error loading jobs');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchJobs();
  }, []);

  const openCreateModal = () => {
    setEditingId(null);
    setForm({ ...EMPTY_FORM, postedDate: new Date().toISOString().split('T')[0] });
    setShowModal(true);
  };

  const openEditModal = (job: LisJob, duplicate = false) => {
    setEditingId(duplicate ? null : job.id);
    setForm({
      category: job.category,
      title: duplicate ? `${job.title} (Copy)` : job.title,
      organization: job.organization,
      organizationType: job.organizationType || 'Central University',
      location: job.location || '',
      state: job.state || 'All India',
      advtNumber: job.advtNumber || '',
      vacanciesCount: job.vacanciesCount || '',
      qualification: job.qualification || '',
      payScale: job.payScale || '',
      applicationFee: job.applicationFee || '',
      ageLimit: job.ageLimit || '',
      applicationMode: job.applicationMode || 'Online',
      postedDate: job.postedDate || new Date().toISOString().split('T')[0],
      lastDate: job.lastDate || '',
      hardCopyLastDate: job.hardCopyLastDate || '',
      eventDate: job.eventDate || '',
      summary: job.summary || '',
      eligibilityDetails: job.eligibilityDetails || '',
      howToApply: job.howToApply || '',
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

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim() || !form.organization.trim()) {
      showToast('error', 'Title and Organization are required.');
      return;
    }
    setSaving(true);
    try {
      const url = editingId ? `/api/admin/jobs/${encodeURIComponent(editingId)}` : '/api/admin/jobs';
      const method = editingId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast('error', data.error || 'Failed to save listing');
      } else {
        setShowModal(false);
        showToast('success', editingId ? 'Job listing updated.' : 'Job listing published.');
        fetchJobs();
      }
    } catch {
      showToast('error', 'Network error saving listing');
    } finally {
      setSaving(false);
    }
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
    if (!window.confirm(`Delete "${job.title}" (${job.organization})? This cannot be undone.`)) return;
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
      window.prompt('Copy alert:', buildJobShareText(job));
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
        const hay = `${j.title} ${j.organization} ${j.location} ${j.state} ${j.advtNumber}`.toLowerCase();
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
              Publish vacancies, IIT/NIT traineeships, admissions, and conferences in under a minute.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Add Job / Event</span>
        </button>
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
            placeholder="Search by title, institute, city, or advt no..."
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
          onChange={(e) => setCategoryFilter(e.target.value as 'all' | LisJobCategory)}
          className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none focus:bg-white focus:border-indigo-500 cursor-pointer"
        >
          <option value="all">All Categories</option>
          {(Object.keys(JOB_CATEGORY_META) as LisJobCategory[]).map((cat) => (
            <option key={cat} value={cat}>
              {JOB_CATEGORY_META[cat].label}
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
            const catMeta = JOB_CATEGORY_META[job.category] || JOB_CATEGORY_META.govt_permanent;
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
                    <span className="text-slate-500">{job.state}</span>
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
                    {job.qualification && <span>Qual: {job.qualification}</span>}
                    <span>{job.viewsCount} views</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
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
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-2.5 sm:p-4">
          <form
            onSubmit={handleSave}
            className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  {editingId ? 'Edit LIS Job / Notification' : 'Add New LIS Job / Notification'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Only Title &amp; Organization are required — fill any extra fields you have.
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
              {/* Row 1: Category + Title */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-4 space-y-1">
                  <label className="font-semibold text-slate-700 block">Category *</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value as LisJobCategory })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-indigo-500"
                  >
                    {(Object.keys(JOB_CATEGORY_META) as LisJobCategory[]).map((cat) => (
                      <option key={cat} value={cat}>
                        {JOB_CATEGORY_META[cat].label}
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

              {/* Row 2: Organization + Org Type + Advt No */}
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
                    value={form.organizationType}
                    onChange={(e) => setForm({ ...form, organizationType: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-indigo-500"
                  >
                    {ORG_TYPES.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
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

              {/* Row 3: Location, State, Posts, Mode */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700 block">City / Location</label>
                  <input
                    type="text"
                    value={form.location}
                    onChange={(e) => setForm({ ...form, location: e.target.value })}
                    placeholder="e.g. Tirupati / Surathkal"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700 block">State</label>
                  <select
                    value={form.state}
                    onChange={(e) => setForm({ ...form, state: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-indigo-500"
                  >
                    {INDIAN_STATES_LIST.map((st) => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700 block">Vacancies / Posts</label>
                  <input
                    type="text"
                    value={form.vacanciesCount}
                    onChange={(e) => setForm({ ...form, vacanciesCount: e.target.value })}
                    placeholder="e.g. 01 (UR) / 05 Posts"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700 block">Application Mode</label>
                  <select
                    value={form.applicationMode}
                    onChange={(e) => setForm({ ...form, applicationMode: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-indigo-500"
                  >
                    {APPLICATION_MODES.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Row 4: Qualification with quick chips */}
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

              {/* Row 5: Pay Scale, Fee, Age Limit */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700 block">Pay Scale / Stipend</label>
                  <input
                    type="text"
                    value={form.payScale}
                    onChange={(e) => setForm({ ...form, payScale: e.target.value })}
                    placeholder="Pay Level 10 / ₹15,000 pm"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700 block">Application Fee</label>
                  <input
                    type="text"
                    value={form.applicationFee}
                    onChange={(e) => setForm({ ...form, applicationFee: e.target.value })}
                    placeholder="UR/OBC: ₹800 · SC/ST/Women: Nil"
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

              {/* Row 6: Dates */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700 block">Posted Date</label>
                  <input
                    type="date"
                    value={form.postedDate}
                    onChange={(e) => setForm({ ...form, postedDate: e.target.value })}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700 block">Last Date (Auto-Expire)</label>
                  <input
                    type="date"
                    value={form.lastDate}
                    onChange={(e) => setForm({ ...form, lastDate: e.target.value })}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700 block">Hard Copy Last Date</label>
                  <input
                    type="date"
                    value={form.hardCopyLastDate}
                    onChange={(e) => setForm({ ...form, hardCopyLastDate: e.target.value })}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700 block">Walk-in / Event Date</label>
                  <input
                    type="date"
                    value={form.eventDate}
                    onChange={(e) => setForm({ ...form, eventDate: e.target.value })}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* Row 7: 4 Official Link Slots */}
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
                    <label className="font-semibold text-slate-700 block">Official Notification PDF URL</label>
                    <input
                      type="url"
                      value={form.officialPdfUrl}
                      onChange={(e) => setForm({ ...form, officialPdfUrl: e.target.value })}
                      placeholder="https://.../notification.pdf"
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
                    <label className="font-semibold text-slate-700 block">Application Form / Brochure URL</label>
                    <input
                      type="url"
                      value={form.applicationFormUrl}
                      onChange={(e) => setForm({ ...form, applicationFormUrl: e.target.value })}
                      placeholder="https://.../application-form.pdf"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
              </div>

              {/* Row 8: Descriptions */}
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

              {/* Row 9: Optional Related Mock Test + Flags */}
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

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Publish Listing'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
