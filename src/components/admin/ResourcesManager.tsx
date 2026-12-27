import React, { useEffect, useMemo, useRef, useState } from 'react';
import { confirmDialog } from '../../utils/feedback';
import {
  BookOpen,
  Plus,
  Pencil,
  Trash2,
  Star,
  Upload,
  X,
  ExternalLink,
  Search,
  Image as ImageIcon,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Layers,
  SlidersHorizontal,
} from 'lucide-react';
import type { Quiz } from '../../types/quiz';
import type { LisResource, LisResourceLayout, LisResourceType, LisResourceTypeDef } from '../../types/resource';

const FALLBACK_TYPES: LisResourceTypeDef[] = [
  { slug: 'syllabus', label: 'Syllabus', layout: 'split_explorer', sortOrder: 10, isSystem: true },
  { slug: 'book', label: 'Books', layout: 'catalogue_grid', sortOrder: 20, isSystem: true },
  { slug: 'notes', label: 'Notes & PDFs', layout: 'full_cards', sortOrder: 30, isSystem: true },
  { slug: 'guide', label: 'Exam Guides', layout: 'full_cards', sortOrder: 40, isSystem: true },
  { slug: 'faq', label: 'FAQs', layout: 'accordion', sortOrder: 50, isSystem: true },
];

const LAYOUT_LABELS: Record<LisResourceLayout, string> = {
  catalogue_grid: 'Catalogue Grid (3-Col — Books, Courses, Journals)',
  split_explorer: 'Split Explorer (2-Col — Syllabus, Chapter Modules)',
  full_cards: 'Full-Width Cards (Guides, Study Notes, Detailed Articles)',
  accordion: 'Accordion Q&A (FAQs, Glossaries, Definitions)',
  compact_list: 'Compact List / Directory (PYQ PDFs, Job Alerts, Useful Links)',
  media_grid: 'Video / Media Grid (2-Col 16:9 — Lectures, Playlists, Webinars)',
  timeline: 'Timeline / Roadmap (Study Plans, Prep Phases, Exam Dates)',
  revision_grid: 'Quick-Revision Grid (2-Col — Acronyms, Laws, Cheat Sheets)',
};

const LAYOUT_SHORT_LABELS: Record<LisResourceLayout, string> = {
  catalogue_grid: 'Catalogue Grid',
  split_explorer: 'Split Explorer',
  full_cards: 'Full-Width Cards',
  accordion: 'Accordion Q&A',
  compact_list: 'Compact List',
  media_grid: 'Video / Media Grid',
  timeline: 'Timeline / Roadmap',
  revision_grid: 'Quick-Revision Grid',
};

function getYouTubeThumbnail(url?: string): string | null {
  if (!url) return null;
  const match = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return match ? `https://i.ytimg.com/vi/${match[1]}/hqdefault.jpg` : null;
}

interface ResourcesManagerProps {
  quizzes: Quiz[];
}

interface ResourceFormState {
  id?: string;
  resourceType: LisResourceType;
  title: string;
  subtitle: string;
  examTag: string;
  description: string;
  topicsText: string;
  externalUrl: string;
  imageUrl: string;
  linkedQuizIds: string[];
  isFeatured: boolean;
  isPublished: boolean;
  sortOrder: number;
}

const EMPTY_FORM: ResourceFormState = {
  resourceType: 'book',
  title: '',
  subtitle: '',
  examTag: 'UGC NET LIS',
  description: '',
  topicsText: '',
  externalUrl: '',
  imageUrl: '',
  linkedQuizIds: [],
  isFeatured: false,
  isPublished: true,
  sortOrder: 100,
};

// Client-side image compression so book/resource covers stay crisp and fast (<300KB)
function compressImageFile(file: File, maxDim = 640, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const scale = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const ResourcesManager: React.FC<ResourcesManagerProps> = ({ quizzes }) => {
  const [resources, setResources] = useState<LisResource[]>([]);
  const [resourceTypes, setResourceTypes] = useState<LisResourceTypeDef[]>(FALLBACK_TYPES);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [filterType, setFilterType] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'live' | 'draft'>('all');
  const [filterGroup, setFilterGroup] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [quizPickerSearch, setQuizPickerSearch] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [showTypesModal, setShowTypesModal] = useState(false);
  const [editingTypeSlug, setEditingTypeSlug] = useState<string | null>(null);
  const [newTypeLabel, setNewTypeLabel] = useState('');
  const [newTypeLayout, setNewTypeLayout] = useState<LisResourceLayout>('full_cards');
  const [newTypeOrder, setNewTypeOrder] = useState<number>(60);
  const [savingType, setSavingType] = useState(false);
  const [typeModalBanner, setTypeModalBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [form, setForm] = useState<ResourceFormState>(EMPTY_FORM);
  const [statusBanner, setStatusBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadResources = async () => {
    setLoading(true);
    try {
      const [resRes, typesRes] = await Promise.all([
        fetch('/api/resources', { credentials: 'include' }),
        fetch('/api/resource-types', { credentials: 'include' }),
      ]);
      if (resRes.ok) {
        const data = await resRes.json();
        if (Array.isArray(data)) setResources(data);
      }
      if (typesRes.ok) {
        const tData = await typesRes.json();
        if (Array.isArray(tData) && tData.length > 0) setResourceTypes(tData);
      }
    } catch {
      setStatusBanner({ type: 'error', text: 'Failed to load resources from server.' });
    } finally {
      setLoading(false);
    }
  };

  const startEditResourceType = (t: LisResourceTypeDef) => {
    setEditingTypeSlug(t.slug);
    setNewTypeLabel(t.label);
    setNewTypeLayout(t.layout);
    setNewTypeOrder(t.sortOrder);
    setTypeModalBanner(null);
  };

  const cancelEditResourceType = () => {
    setEditingTypeSlug(null);
    setNewTypeLabel('');
    setNewTypeLayout('full_cards');
    setNewTypeOrder(60);
    setTypeModalBanner(null);
  };

  const handleSaveResourceType = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTypeLabel.trim()) return;
    setSavingType(true);
    setTypeModalBanner(null);
    setStatusBanner(null);
    const isEditing = Boolean(editingTypeSlug);
    try {
      const payload: Record<string, any> = {
        label: newTypeLabel.trim(),
        layout: newTypeLayout,
        sortOrder: Number.isFinite(Number(newTypeOrder)) ? Number(newTypeOrder) : 60,
      };
      if (editingTypeSlug) payload.slug = editingTypeSlug;

      const res = await fetch('/api/admin/resource-types', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Failed to ${isEditing ? 'update' : 'add'} resource type.`);
      const savedLabel = data.type?.label || newTypeLabel.trim();
      setEditingTypeSlug(null);
      setNewTypeLabel('');
      setNewTypeLayout('full_cards');
      setNewTypeOrder((prev) => (isEditing ? 60 : prev + 10));
      const msg = isEditing
        ? `Resource type "${savedLabel}" updated.`
        : `Resource type "${savedLabel}" added permanently.`;
      setTypeModalBanner({ type: 'success', text: msg });
      setStatusBanner({ type: 'success', text: msg });
      await loadResources();
    } catch (err: any) {
      const msg = err?.message || `Error ${isEditing ? 'updating' : 'adding'} resource type.`;
      setTypeModalBanner({ type: 'error', text: msg });
    } finally {
      setSavingType(false);
    }
  };

  const handleDeleteResourceType = async (t: LisResourceTypeDef) => {
    const ok = await confirmDialog({
      title: 'Delete Resource Type',
      message: `Delete custom resource type "${t.label}"?`,
      confirmText: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    setTypeModalBanner(null);
    try {
      const res = await fetch(`/api/admin/resource-types/${encodeURIComponent(t.slug)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data.error || 'Could not delete resource type.';
        setTypeModalBanner({ type: 'error', text: msg });
        return;
      }
      if (editingTypeSlug === t.slug) cancelEditResourceType();
      const msg = `Deleted resource type "${t.label}".`;
      setTypeModalBanner({ type: 'success', text: msg });
      setStatusBanner({ type: 'success', text: msg });
      await loadResources();
    } catch { }
  };

  useEffect(() => {
    loadResources();
  }, []);

  // Auto-dismiss success banners after 4 seconds so green notifications don't linger
  useEffect(() => {
    if (!statusBanner || statusBanner.type !== 'success') return;
    const t = setTimeout(() => setStatusBanner(null), 4000);
    return () => clearTimeout(t);
  }, [statusBanner]);

  useEffect(() => {
    if (!typeModalBanner || typeModalBanner.type !== 'success') return;
    const t = setTimeout(() => setTypeModalBanner(null), 4000);
    return () => clearTimeout(t);
  }, [typeModalBanner]);

  const syllabusGroups = useMemo(() => {
    const set = new Set<string>();
    for (const r of resources) {
      if (r.resourceType === 'syllabus' && r.subtitle) set.add(r.subtitle.trim());
    }
    return Array.from(set);
  }, [resources]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return resources.filter((r) => {
      if (filterType !== 'all' && r.resourceType !== filterType) return false;
      if (filterStatus === 'live' && !r.isPublished) return false;
      if (filterStatus === 'draft' && r.isPublished) return false;
      if (filterGroup !== 'all' && (r.subtitle || '').trim() !== filterGroup) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        (r.subtitle || '').toLowerCase().includes(q) ||
        (r.examTag || '').toLowerCase().includes(q) ||
        (r.description || '').toLowerCase().includes(q)
      );
    });
  }, [resources, filterType, filterStatus, filterGroup, searchQuery]);

  const filteredPickerQuizzes = useMemo(() => {
    const q = quizPickerSearch.trim().toLowerCase();
    if (!q) return quizzes;
    return quizzes.filter(
      (qz) =>
        qz.title.toLowerCase().includes(q) ||
        (qz.topic || '').toLowerCase().includes(q) ||
        (qz.category || '').toLowerCase().includes(q)
    );
  }, [quizzes, quizPickerSearch]);

  const openCreateModal = () => {
    setForm(EMPTY_FORM);
    setQuizPickerSearch('');
    setShowModal(true);
  };

  const openEditModal = (item: LisResource) => {
    const existingIds = Array.isArray(item.linkedQuizIds) && item.linkedQuizIds.length > 0
      ? item.linkedQuizIds
      : (item.linkedQuizId ? [item.linkedQuizId] : []);

    setForm({
      id: item.id,
      resourceType: item.resourceType,
      title: item.title,
      subtitle: item.subtitle || '',
      examTag: item.examTag || 'UGC NET LIS',
      description: item.description || '',
      topicsText: (item.topics || []).join('\n'),
      externalUrl: item.externalUrl || '',
      imageUrl: item.imageUrl || '',
      linkedQuizIds: existingIds,
      isFeatured: item.isFeatured,
      isPublished: item.isPublished,
      sortOrder: item.sortOrder ?? 100,
    });
    setQuizPickerSearch('');
    setShowModal(true);
  };

  const toggleLinkedQuiz = (quizId: string) => {
    setForm((prev) => {
      const exists = prev.linkedQuizIds.includes(quizId);
      return {
        ...prev,
        linkedQuizIds: exists
          ? prev.linkedQuizIds.filter((id) => id !== quizId)
          : [...prev.linkedQuizIds, quizId],
      };
    });
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setStatusBanner({ type: 'error', text: 'Please select a valid image file (PNG, JPG, WebP).' });
      return;
    }
    try {
      const compressed = await compressImageFile(file);
      setForm((prev) => ({ ...prev, imageUrl: compressed }));
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err?.message || 'Could not process image.' });
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) {
      setStatusBanner({ type: 'error', text: 'Title is required.' });
      return;
    }
    setSaving(true);
    setStatusBanner(null);
    const currentLayout: LisResourceLayout =
      resourceTypes.find((t) => t.slug === form.resourceType)?.layout || 'full_cards';
    const isFaq = currentLayout === 'accordion';
    try {
      const topics = isFaq
        ? []
        : form.topicsText
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean);

      const res = await fetch('/api/admin/resources', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          id: form.id,
          resourceType: form.resourceType,
          title: form.title.trim(),
          subtitle: isFaq ? '' : form.subtitle.trim(),
          examTag: form.examTag.trim() || 'UGC NET LIS',
          description: form.description.trim(),
          topics,
          externalUrl: isFaq ? '' : form.externalUrl.trim(),
          imageUrl: isFaq ? '' : form.imageUrl.trim(),
          linkedQuizIds: isFaq ? [] : form.linkedQuizIds,
          isFeatured: isFaq ? false : form.isFeatured,
          isPublished: form.isPublished,
          sortOrder: Number.isFinite(Number(form.sortOrder)) ? Number(form.sortOrder) : 100,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save resource.');
      }
      setShowModal(false);
      setStatusBanner({
        type: 'success',
        text: form.id ? `Updated "${form.title.trim()}" successfully.` : `Added "${form.title.trim()}" successfully.`,
      });
      await loadResources();
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err?.message || 'Error saving resource.' });
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePublish = async (item: LisResource) => {
    try {
      const res = await fetch(`/api/admin/resources/${encodeURIComponent(item.id)}/publish`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ isPublished: !item.isPublished }),
      });
      if (res.ok) {
        setResources((prev) =>
          prev.map((r) => (r.id === item.id ? { ...r, isPublished: !item.isPublished } : r))
        );
      }
    } catch { }
  };

  const handleDelete = async (item: LisResource) => {
    const ok = await confirmDialog({
      title: 'Delete Study Resource',
      message: `Permanently delete "${item.title}"?`,
      confirmText: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      const res = await fetch(`/api/admin/resources/${encodeURIComponent(item.id)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        setResources((prev) => prev.filter((r) => r.id !== item.id));
        setStatusBanner({ type: 'success', text: `Deleted "${item.title}".` });
      }
    } catch { }
  };

  const selectedFormTypeDef = resourceTypes.find((t) => t.slug === form.resourceType);
  const selectedFormLayout: LisResourceLayout = selectedFormTypeDef?.layout || 'full_cards';
  const isFaqForm = selectedFormLayout === 'accordion';
  const isSplitForm = selectedFormLayout === 'split_explorer';
  const isTimelineForm = selectedFormLayout === 'timeline';
  const isMediaForm = selectedFormLayout === 'media_grid';
  const isCompactListForm = selectedFormLayout === 'compact_list';
  const isRevisionForm = selectedFormLayout === 'revision_grid';
  const showCoverImageField = !isFaqForm && !isTimelineForm && !isCompactListForm && !isRevisionForm;
  const autoYouTubeThumb = isMediaForm && !form.imageUrl ? getYouTubeThumbnail(form.externalUrl) : null;

  const existingTimelineGroups = useMemo(() => {
    if (!isTimelineForm) return [];
    const set = new Set<string>();
    for (const r of resources) {
      if (r.resourceType === form.resourceType && r.examTag) {
        set.add(r.examTag.trim());
      }
    }
    return Array.from(set);
  }, [resources, form.resourceType, isTimelineForm]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-indigo-600" />
            <span>Books, Syllabus &amp; Resources Manager</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            100% Admin-controlled catalog shown on <code>/resources</code> &amp; <code>/books</code>. Link multiple mock tests per unit or book.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowTypesModal(true)}
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
            <span>Manage Types ({resourceTypes.length})</span>
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-2xs cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Resource</span>
          </button>
        </div>
      </div>

      {statusBanner && (
        <div
          className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
            statusBanner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {statusBanner.type === 'success' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            <span>{statusBanner.text}</span>
          </div>
          <button type="button" onClick={() => setStatusBanner(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Clean Compact Toolbar */}
      <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-2.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg overflow-x-auto">
            <button
              type="button"
              onClick={() => setFilterType('all')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                filterType === 'all' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All <span className="text-[10px] font-mono text-slate-400">{resources.length}</span>
            </button>
            {resourceTypes.slice(0, 5).map((t) => (
              <button
                key={t.slug}
                type="button"
                onClick={() => {
                  setFilterType(t.slug);
                  if (t.layout !== 'split_explorer') setFilterGroup('all');
                }}
                className={`px-2.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                  filterType === t.slug
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.label}{' '}
                <span className="text-[10px] font-mono text-slate-400">
                  {resources.filter((r) => r.resourceType === t.slug).length}
                </span>
              </button>
            ))}
            {resourceTypes.length > 5 && (
              <select
                value={resourceTypes.slice(5).some((t) => t.slug === filterType) ? filterType : ''}
                onChange={(e) => {
                  if (e.target.value) setFilterType(e.target.value);
                }}
                className={`px-2 py-1 rounded-md text-xs font-semibold border cursor-pointer ${
                  resourceTypes.slice(5).some((t) => t.slug === filterType)
                    ? 'bg-white text-indigo-700 border-indigo-200'
                    : 'bg-transparent text-slate-600 border-transparent hover:text-slate-900'
                }`}
              >
                <option value="">More (+{resourceTypes.length - 5})…</option>
                {resourceTypes.slice(5).map((t) => (
                  <option key={t.slug} value={t.slug}>
                    {t.label} ({resources.filter((r) => r.resourceType === t.slug).length})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(filterType === 'all' || filterType === 'syllabus') && syllabusGroups.length > 1 && (
              <select
                value={filterGroup}
                onChange={(e) => setFilterGroup(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700"
              >
                <option value="all">All Syllabus Papers</option>
                {syllabusGroups.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            )}

            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value as any)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700"
            >
              <option value="all">All Status</option>
              <option value="live">Live Only</option>
              <option value="draft">Drafts Only</option>
            </select>

            <div className="relative flex-1 sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search title, author, unit..."
                className="w-full pl-8 pr-8 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800 focus:bg-white focus:outline-none focus:border-indigo-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Clean Scannable Admin Data Table */}
      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-xs text-slate-500">
          Loading resources...
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-xs text-slate-500">
          No resources matched your filter. Click <strong>Add Book / Resource</strong> to create one.
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 px-3.5 w-12 text-center">#</th>
                  <th className="py-2.5 px-3.5">Resource / Title</th>
                  <th className="py-2.5 px-3.5 w-40">Type &amp; Exam</th>
                  <th className="py-2.5 px-3.5 w-28 text-center">Quizzes</th>
                  <th className="py-2.5 px-3.5 w-24 text-center">Status</th>
                  <th className="py-2.5 px-3.5 w-36 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.map((item) => {
                  const linkedCount =
                    item.linkedQuizIds && item.linkedQuizIds.length > 0
                      ? item.linkedQuizIds.length
                      : item.linkedQuizId
                        ? 1
                        : 0;

                  return (
                    <tr
                      key={item.id}
                      className={`hover:bg-slate-50/80 transition-colors ${!item.isPublished ? 'bg-amber-50/25' : ''}`}
                    >
                      <td className="py-3 px-3.5 text-center font-mono text-[11px] text-slate-400">
                        {item.sortOrder}
                      </td>

                      <td className="py-3 px-3.5">
                        <div className="flex items-center gap-3 min-w-[240px]">
                          {item.imageUrl && item.resourceType !== 'faq' && (
                            <img
                              src={item.imageUrl}
                              alt=""
                              className="w-9 h-12 rounded object-cover border border-slate-200 shrink-0 bg-slate-50"
                            />
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-slate-900 truncate max-w-[360px]" title={item.title}>
                                {item.title}
                              </span>
                              {item.isFeatured && item.resourceType !== 'faq' && (
                                <Star className="w-3 h-3 fill-amber-400 text-amber-500 shrink-0" />
                              )}
                            </div>
                            {item.subtitle && item.resourceType !== 'faq' && (
                              <p className="text-[11px] text-slate-500 truncate max-w-[360px] mt-0.5">
                                {item.subtitle}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-3.5 whitespace-nowrap">
                        <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-indigo-50 text-indigo-700">
                          {item.resourceType}
                        </span>
                        <p className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[150px]">
                          {item.examTag}
                        </p>
                      </td>

                      <td className="py-3 px-3.5 text-center whitespace-nowrap">
                        {linkedCount > 0 ? (
                          <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                            {linkedCount} linked
                          </span>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>

                      <td className="py-3 px-3.5 text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleTogglePublish(item)}
                          title={item.isPublished ? 'Click to unpublish' : 'Click to publish'}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer transition-colors inline-flex items-center gap-1 ${
                            item.isPublished
                              ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                              : 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${item.isPublished ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                          <span>{item.isPublished ? 'Live' : 'Draft'}</span>
                        </button>
                      </td>

                      <td className="py-3 px-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {item.externalUrl && item.resourceType !== 'faq' && (
                            <a
                              href={item.externalUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Open external link"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(item)}
                            title="Delete resource"
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit Modal — Type-Aware (FAQs hide cover image, link, topics & quizzes) */}
      {showModal && (
        <div className="fixed inset-0 z-[75] bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[88dvh] sm:max-h-[90dvh] flex flex-col overflow-hidden my-auto">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">
                {form.id ? `Edit ${isFaqForm ? 'FAQ' : 'Book / Resource'}` : `Add New ${isFaqForm ? 'FAQ' : 'Book / Resource'}`}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Resource Type *</label>
                  <select
                    value={form.resourceType}
                    onChange={(e) => setForm((p) => ({ ...p, resourceType: e.target.value as LisResourceType }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-800"
                  >
                    {resourceTypes.map((t) => (
                      <option key={t.slug} value={t.slug}>
                        {t.label} — {LAYOUT_SHORT_LABELS[t.layout] || t.layout}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isTimelineForm ? 'Timeline / Roadmap Name (groups separate timelines) *' : 'Exam / Unit Tag'}
                  </label>
                  <input
                    type="text"
                    required={isTimelineForm}
                    value={form.examTag}
                    onChange={(e) => setForm((p) => ({ ...p, examTag: e.target.value }))}
                    placeholder={
                      isTimelineForm
                        ? 'e.g. UGC NET 90-Day Plan, KVS 60-Day Roadmap'
                        : 'e.g. UGC NET Unit 5, KVS/NVS Librarian'
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-slate-800"
                  />
                  {isTimelineForm && existingTimelineGroups.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                      <span className="text-[10px] font-semibold text-slate-400">Existing:</span>
                      {existingTimelineGroups.map((grp) => (
                        <button
                          key={grp}
                          type="button"
                          onClick={() => setForm((p) => ({ ...p, examTag: grp }))}
                          className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border cursor-pointer ${
                            form.examTag === grp
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {grp}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {isFaqForm
                    ? 'Question / Term *'
                    : isMediaForm
                    ? 'Video / Playlist / Webinar Title *'
                    : isTimelineForm
                    ? 'Milestone / Step Title *'
                    : isCompactListForm
                    ? 'Paper / Notification / Link Title *'
                    : isRevisionForm
                    ? 'Topic / Concept / Acronym *'
                    : 'Title / Book Name / Unit Name *'}
                </label>
                <input
                  type="text"
                  required
                  value={form.title}
                  onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                  placeholder={
                    isFaqForm
                      ? 'e.g. Which books are best for UGC NET LIS?'
                      : isMediaForm
                      ? 'e.g. Complete Colon Classification (PMEST) Lecture'
                      : isTimelineForm
                      ? 'e.g. Foundation & Five Laws of Library Science'
                      : isCompactListForm
                      ? 'e.g. UGC NET LIS Dec 2025 Official Question Paper PDF'
                      : isRevisionForm
                      ? 'e.g. Five Laws of Library Science (S.R. Ranganathan)'
                      : 'e.g. Theory of Classification'
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-slate-800"
                />
              </div>

              {!isFaqForm && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isSplitForm
                      ? 'Paper / Exam Group (creates separate syllabus tab)'
                      : isTimelineForm
                      ? 'Phase / Week / Date (shown on step header)'
                      : isMediaForm
                      ? 'Channel / Educator / Duration'
                      : isCompactListForm
                      ? 'Year / Organization / Short Meta'
                      : isRevisionForm
                      ? 'Category / Short Formula / Year'
                      : 'Author / Publisher / Subtitle'}
                  </label>
                  <input
                    type="text"
                    value={form.subtitle}
                    onChange={(e) => setForm((p) => ({ ...p, subtitle: e.target.value }))}
                    placeholder={
                      isSplitForm
                        ? 'e.g. UGC NET Paper I, UGC NET Paper II (Code 59), KVS Librarian'
                        : isTimelineForm
                        ? 'e.g. Week 1–2, Phase 1, or June 2026'
                        : isMediaForm
                        ? 'e.g. 45 min · Unit 5 Classification'
                        : isCompactListForm
                        ? 'e.g. Dec 2025 Shift 1 · Official NTA PDF'
                        : isRevisionForm
                        ? 'e.g. Published 1931 · Unit II Core Concept'
                        : 'e.g. Krishan Kumar · Vikas Publishing'
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-slate-800"
                  />
                  {isSplitForm && (
                    <div className="flex flex-wrap items-center gap-1.5 mt-2">
                      <span className="text-[10px] font-semibold text-slate-400">Quick pick:</span>
                      {Array.from(
                        new Set([
                          ...(form.resourceType === 'syllabus'
                            ? ['UGC NET / JRF Paper II (Code 59)', 'UGC NET Paper I (General)', 'KVS / NVS Librarian']
                            : []),
                          ...resources
                            .filter((r) => r.resourceType === form.resourceType && r.subtitle)
                            .map((r) => r.subtitle!.trim()),
                        ])
                      ).map((grp) => (
                        <button
                          key={grp}
                          type="button"
                          onClick={() => setForm((p) => ({ ...p, subtitle: grp }))}
                          className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border cursor-pointer ${
                            form.subtitle === grp
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {grp}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {isFaqForm ? 'Answer / Definition *' : 'Description / Summary'}
                </label>
                <textarea
                  rows={isFaqForm ? 4 : 3}
                  required={isFaqForm}
                  value={form.description}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder={isFaqForm ? 'Write a clear, helpful answer...' : 'Clear overview of this resource...'}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-slate-800"
                />
              </div>

              {!isFaqForm && (
                <>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isRevisionForm
                        ? 'Revision Points / One-Liners (one per line)'
                        : isTimelineForm
                        ? 'Action Items / Topics for this Step (one per line)'
                        : 'Key Topics / Bullet Points (one per line)'}
                    </label>
                    <textarea
                      rows={3}
                      value={form.topicsText}
                      onChange={(e) => setForm((p) => ({ ...p, topicsText: e.target.value }))}
                      placeholder={"Five Laws of Library Science\nColon Classification & PMEST\nDDC 23rd Edition"}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-slate-800 font-mono"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isMediaForm
                        ? 'Video / YouTube / Webinar URL (auto-fetches YouTube thumbnail)'
                        : isCompactListForm
                        ? 'Direct Download / Official Link'
                        : 'External Link (Optional)'}
                    </label>
                    <input
                      type="url"
                      value={form.externalUrl}
                      onChange={(e) => setForm((p) => ({ ...p, externalUrl: e.target.value }))}
                      placeholder={
                        isMediaForm
                          ? 'https://www.youtube.com/watch?v=... or playlist/webinar link'
                          : 'https://egyankosh.ac.in/...'
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-slate-800"
                    />
                  </div>

                  {/* Cover / Thumbnail Upload OR Image URL (only shown for layouts that display images) */}
                  {showCoverImageField && (
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <label className="font-bold text-slate-700 flex items-center gap-1.5">
                          <ImageIcon className="w-4 h-4 text-indigo-600" />
                          <span>
                            {isMediaForm
                              ? 'Custom Thumbnail (16:9 — Optional, auto-fetched for YouTube)'
                              : 'Cover Image (Optional)'}
                          </span>
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/*"
                            onChange={handleImageUpload}
                            className="hidden"
                          />
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[11px] flex items-center gap-1.5 cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>Upload Image</span>
                          </button>
                          {form.imageUrl && (
                            <button
                              type="button"
                              onClick={() => setForm((p) => ({ ...p, imageUrl: '' }))}
                              className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[11px] cursor-pointer"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </div>

                      <input
                        type="text"
                        value={form.imageUrl.startsWith('data:image/') ? '' : form.imageUrl}
                        onChange={(e) => setForm((p) => ({ ...p, imageUrl: e.target.value }))}
                        placeholder="Or paste an image URL (https://...)"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-800"
                      />

                      {(form.imageUrl || autoYouTubeThumb) && (
                        <div className="flex items-center gap-3 pt-1">
                          <img
                            src={form.imageUrl || autoYouTubeThumb || ''}
                            alt="Cover preview"
                            className={
                              isMediaForm
                                ? 'w-28 h-16 rounded-lg object-cover border border-slate-300 bg-white'
                                : 'w-16 h-22 rounded-lg object-cover border border-slate-300 bg-white'
                            }
                          />
                          <span className="text-[11px] text-emerald-700 font-semibold">
                            {form.imageUrl
                              ? `Image ready (${form.imageUrl.startsWith('data:image/') ? 'Uploaded & compressed' : 'External URL'})`
                              : 'YouTube thumbnail auto-detected from Video URL'}
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Multi-Quiz Picker */}
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <label className="font-bold text-slate-700 flex items-center gap-1.5">
                        <Layers className="w-4 h-4 text-indigo-600" />
                        <span>Linked Evalnium Mock Tests ({form.linkedQuizIds.length} selected)</span>
                      </label>
                      {form.linkedQuizIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setForm((p) => ({ ...p, linkedQuizIds: [] }))}
                          className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                        >
                          Clear all
                        </button>
                      )}
                    </div>

                    {form.linkedQuizIds.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {form.linkedQuizIds.map((qid) => {
                          const qObj = quizzes.find((q) => q.id === qid);
                          return (
                            <span
                              key={qid}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200 text-[11px] font-semibold"
                            >
                              <span className="max-w-[200px] truncate">{qObj ? qObj.title : qid}</span>
                              <button
                                type="button"
                                onClick={() => toggleLinkedQuiz(qid)}
                                className="hover:text-rose-600 cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}

                    <div className="relative">
                      <input
                        type="text"
                        value={quizPickerSearch}
                        onChange={(e) => setQuizPickerSearch(e.target.value)}
                        placeholder="Search quizzes to attach (you can select multiple)..."
                        className="w-full pl-3 pr-8 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
                      />
                      {quizPickerSearch && (
                        <button
                          type="button"
                          onClick={() => setQuizPickerSearch('')}
                          aria-label="Clear quiz search"
                          className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-200 bg-white divide-y divide-slate-100">
                      {filteredPickerQuizzes.length === 0 ? (
                        <div className="p-2.5 text-center text-[11px] text-slate-400">No matching quizzes</div>
                      ) : (
                        filteredPickerQuizzes.map((qz) => {
                          const checked = form.linkedQuizIds.includes(qz.id);
                          return (
                            <label
                              key={qz.id}
                              className={`flex items-center gap-2.5 px-3 py-2 cursor-pointer hover:bg-slate-50 ${
                                checked ? 'bg-indigo-50/50' : ''
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleLinkedQuiz(qz.id)}
                                className="w-3.5 h-3.5 rounded accent-indigo-600 shrink-0"
                              />
                              <span className="text-xs font-medium text-slate-800 truncate flex-1">{qz.title}</span>
                              <span className="text-[10px] text-slate-400 shrink-0">
                                {qz.questionCount ?? qz.questions?.length ?? 0} Qs
                              </span>
                            </label>
                          );
                        })
                      )}
                    </div>
                  </div>
                </>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center pt-1">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Sort Order (Lower = First)</label>
                  <input
                    type="number"
                    value={form.sortOrder}
                    onChange={(e) => setForm((p) => ({ ...p, sortOrder: Number(e.target.value) }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-slate-800"
                  />
                </div>

                {!isFaqForm && (
                  <label className="flex items-center gap-2 font-bold text-slate-700 cursor-pointer pt-4">
                    <input
                      type="checkbox"
                      checked={form.isFeatured}
                      onChange={(e) => setForm((p) => ({ ...p, isFeatured: e.target.checked }))}
                      className="w-4 h-4 rounded accent-indigo-600"
                    />
                    <span>Featured / Pin on Top</span>
                  </label>
                )}

                <label className="flex items-center gap-2 font-bold text-slate-700 cursor-pointer pt-4">
                  <input
                    type="checkbox"
                    checked={form.isPublished}
                    onChange={(e) => setForm((p) => ({ ...p, isPublished: e.target.checked }))}
                    className="w-4 h-4 rounded accent-emerald-600"
                  />
                  <span>Published (Live)</span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold flex items-center gap-2 cursor-pointer"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{form.id ? 'Save Changes' : 'Create Resource'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manage Custom Resource Types Modal */}
      {showTypesModal && (
        <div
          className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4"
          onClick={() => {
            setShowTypesModal(false);
            cancelEditResourceType();
          }}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">Manage Resource Types</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Add or edit sections (e.g. PYQ PDFs, Job Alerts, Journals) and choose their UI layout template.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowTypesModal(false);
                  cancelEditResourceType();
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 text-xs">
              {typeModalBanner && (
                <div
                  className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-xs font-medium ${
                    typeModalBanner.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {typeModalBanner.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0" />
                    )}
                    <span>{typeModalBanner.text}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTypeModalBanner(null)}
                    className="p-0.5 rounded hover:bg-black/5 cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <form
                onSubmit={handleSaveResourceType}
                className={`p-4 rounded-xl border space-y-3 ${
                  editingTypeSlug
                    ? 'bg-indigo-50/40 border-indigo-200'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-bold text-slate-800">
                    {editingTypeSlug ? 'Edit Resource Type' : 'Add New Resource Type'}
                  </p>
                  {editingTypeSlug && (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-white border border-indigo-200 text-indigo-700">
                      slug: {editingTypeSlug}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-600 mb-1">Tab / Section Name *</label>
                    <input
                      type="text"
                      required
                      value={newTypeLabel}
                      onChange={(e) => setNewTypeLabel(e.target.value)}
                      placeholder="e.g. PYQ PDFs, Job Alerts, Video Lectures"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Tab Order</label>
                    <input
                      type="number"
                      value={newTypeOrder}
                      onChange={(e) => setNewTypeOrder(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-800"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Display UI Layout *</label>
                  <select
                    value={newTypeLayout}
                    onChange={(e) => setNewTypeLayout(e.target.value as LisResourceLayout)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-800"
                  >
                    {(Object.keys(LAYOUT_LABELS) as LisResourceLayout[]).map((lk) => (
                      <option key={lk} value={lk}>
                        {LAYOUT_LABELS[lk]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center justify-end gap-2">
                  {editingTypeSlug && (
                    <button
                      type="button"
                      onClick={cancelEditResourceType}
                      className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={savingType}
                    className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {savingType ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : editingTypeSlug ? (
                      <Pencil className="w-3.5 h-3.5" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    <span>{editingTypeSlug ? 'Save Changes' : 'Add Type'}</span>
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                <p className="font-bold text-slate-700">Active Resource Types ({resourceTypes.length})</p>
                <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
                  {resourceTypes.map((t) => {
                    const count = resources.filter((r) => r.resourceType === t.slug).length;
                    const isEditingRow = editingTypeSlug === t.slug;
                    return (
                      <div
                        key={t.slug}
                        className={`px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                          isEditingRow ? 'bg-indigo-50/70' : 'bg-white'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900">{t.label}</span>
                            <span className="text-[10px] font-mono text-slate-400">#{t.sortOrder}</span>
                            {t.isSystem && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                                Built-in
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Layout: <strong className="text-slate-700">{LAYOUT_SHORT_LABELS[t.layout] || t.layout}</strong> · {count} items
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => startEditResourceType(t)}
                            className="px-2 py-1.5 rounded-lg text-slate-600 hover:text-indigo-700 hover:bg-indigo-50 font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                            title="Edit resource type"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          {!t.isSystem && (
                            <button
                              type="button"
                              onClick={() => handleDeleteResourceType(t)}
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Delete custom type"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
