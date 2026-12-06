import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Plus,
  Pencil,
  Trash2,
  Eye,
  EyeOff,
  Star,
  Upload,
  X,
  ExternalLink,
  Search,
  Image as ImageIcon,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import type { Quiz } from '../../types/quiz';
import type { LisResource, LisResourceType } from '../../types/resource';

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
  linkedQuizId: string;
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
  linkedQuizId: '',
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
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [filterType, setFilterType] = useState<'all' | LisResourceType>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState<ResourceFormState>(EMPTY_FORM);
  const [statusBanner, setStatusBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadResources = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/resources', { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) setResources(data);
      }
    } catch {
      setStatusBanner({ type: 'error', text: 'Failed to load resources from server.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadResources();
  }, []);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return resources.filter((r) => {
      if (filterType !== 'all' && r.resourceType !== filterType) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        (r.subtitle || '').toLowerCase().includes(q) ||
        (r.examTag || '').toLowerCase().includes(q) ||
        (r.description || '').toLowerCase().includes(q)
      );
    });
  }, [resources, filterType, searchQuery]);

  const openCreateModal = () => {
    setForm(EMPTY_FORM);
    setShowModal(true);
  };

  const openEditModal = (item: LisResource) => {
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
      linkedQuizId: item.linkedQuizId || '',
      isFeatured: item.isFeatured,
      isPublished: item.isPublished,
      sortOrder: item.sortOrder ?? 100,
    });
    setShowModal(true);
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
    try {
      const topics = form.topicsText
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
          subtitle: form.subtitle.trim(),
          examTag: form.examTag.trim() || 'UGC NET LIS',
          description: form.description.trim(),
          topics,
          externalUrl: form.externalUrl.trim(),
          imageUrl: form.imageUrl.trim(),
          linkedQuizId: form.linkedQuizId.trim(),
          isFeatured: form.isFeatured,
          isPublished: form.isPublished,
          sortOrder: Number(form.sortOrder) || 100,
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
    if (!window.confirm(`Permanently delete "${item.title}"?`)) return;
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
            100% Admin-controlled catalog shown on <code>/resources</code> &amp; <code>/books</code> (also indexed by Google &amp; AI search).
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-xs cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add Book / Resource</span>
        </button>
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

      {/* Filter & Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {(['all', 'book', 'syllabus', 'notes', 'guide', 'faq'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setFilterType(t)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wide border cursor-pointer whitespace-nowrap ${
                filterType === t
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {t} ({t === 'all' ? resources.length : resources.filter((r) => r.resourceType === t).length})
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by title, author, unit..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
          />
        </div>
      </div>

      {/* Resource List */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-500">
          Loading resources...
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-500">
          No resources found. Click <strong>Add Book / Resource</strong> to create one.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {filtered.map((item) => (
            <div
              key={item.id}
              className={`bg-white rounded-2xl border p-4 flex items-start gap-3.5 ${
                item.isPublished ? 'border-slate-200' : 'border-amber-200 bg-amber-50/30'
              }`}
            >
              {item.imageUrl ? (
                <img
                  src={item.imageUrl}
                  alt={item.title}
                  className="w-16 h-22 rounded-xl object-cover border border-slate-200 shrink-0 bg-slate-50"
                />
              ) : (
                <div className="w-12 h-12 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0 text-slate-400">
                  <ImageIcon className="w-5 h-5" />
                </div>
              )}

              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-indigo-50 text-indigo-700 border border-indigo-200">
                    {item.resourceType}
                  </span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-600">
                    {item.examTag}
                  </span>
                  {item.isFeatured && (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                      <Star className="w-2.5 h-2.5 fill-amber-500 text-amber-500" />
                      Featured
                    </span>
                  )}
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      item.isPublished ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {item.isPublished ? 'LIVE' : 'DRAFT'}
                  </span>
                </div>

                <h3 className="text-sm font-bold text-slate-900 leading-snug">{item.title}</h3>
                {item.subtitle && <p className="text-xs font-semibold text-indigo-600">{item.subtitle}</p>}
                <p className="text-xs text-slate-600 line-clamp-2">{item.description}</p>

                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => openEditModal(item)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTogglePublish(item)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs flex items-center gap-1 cursor-pointer"
                  >
                    {item.isPublished ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{item.isPublished ? 'Unpublish' : 'Publish'}</span>
                  </button>
                  {item.externalUrl && (
                    <a
                      href={item.externalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 font-semibold text-xs flex items-center gap-1"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Link</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDelete(item)}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold text-xs flex items-center gap-1 cursor-pointer ml-auto"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 z-[75] bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">
                {form.id ? 'Edit Book / Resource' : 'Add New Book / Resource'}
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
                    <option value="book">Book (Textbook / Reference)</option>
                    <option value="syllabus">Syllabus Unit (UGC NET / SET)</option>
                    <option value="notes">Notes / PDF (IGNOU / Study Material)</option>
                    <option value="guide">Exam Guide (KVS / NVS / Strategy)</option>
                    <option value="faq">FAQ (Question &amp; Answer)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Exam / Unit Tag</label>
                  <input
                    type="text"
                    value={form.examTag}
                    onChange={(e) => setForm((p) => ({ ...p, examTag: e.target.value }))}
                    placeholder="e.g. UGC NET Unit 5, KVS/NVS Librarian"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Title / Book Name / FAQ Question *</label>
                <input
                  type="text"
                  required
                  value={form.title}
                  onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                  placeholder="e.g. Theory of Classification"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-slate-800"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Author / Publisher / Subtitle</label>
                <input
                  type="text"
                  value={form.subtitle}
                  onChange={(e) => setForm((p) => ({ ...p, subtitle: e.target.value }))}
                  placeholder="e.g. Krishan Kumar · Vikas Publishing"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-slate-800"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Description / Summary / FAQ Answer</label>
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Clear description or answer..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-slate-800"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Key Topics / Bullet Points (one per line)</label>
                <textarea
                  rows={3}
                  value={form.topicsText}
                  onChange={(e) => setForm((p) => ({ ...p, topicsText: e.target.value }))}
                  placeholder={"Five Laws of Library Science\nColon Classification & PMEST\nDDC 23rd Edition"}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-slate-800 font-mono"
                />
              </div>

              {/* Cover Image Upload OR Image URL */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-700 flex items-center gap-1.5">
                    <ImageIcon className="w-4 h-4 text-indigo-600" />
                    <span>Book / Resource Cover Image (Optional)</span>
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

                {form.imageUrl && (
                  <div className="flex items-center gap-3 pt-1">
                    <img
                      src={form.imageUrl}
                      alt="Cover preview"
                      className="w-16 h-22 rounded-lg object-cover border border-slate-300 bg-white"
                    />
                    <span className="text-[11px] text-emerald-700 font-semibold">
                      Cover image ready ({form.imageUrl.startsWith('data:image/') ? 'Uploaded & compressed' : 'External URL'})
                    </span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">External Link (Optional)</label>
                  <input
                    type="url"
                    value={form.externalUrl}
                    onChange={(e) => setForm((p) => ({ ...p, externalUrl: e.target.value }))}
                    placeholder="https://egyankosh.ac.in/..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-slate-800"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Link Evalnium Mock Test (Optional)</label>
                  <select
                    value={form.linkedQuizId}
                    onChange={(e) => setForm((p) => ({ ...p, linkedQuizId: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-800"
                  >
                    <option value="">None (links to Exam Catalog)</option>
                    {quizzes.map((q) => (
                      <option key={q.id} value={q.id}>
                        {q.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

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

                <label className="flex items-center gap-2 font-bold text-slate-700 cursor-pointer pt-4">
                  <input
                    type="checkbox"
                    checked={form.isFeatured}
                    onChange={(e) => setForm((p) => ({ ...p, isFeatured: e.target.checked }))}
                    className="w-4 h-4 rounded accent-indigo-600"
                  />
                  <span>Featured / Pin on Top</span>
                </label>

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
    </div>
  );
};
