import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Plus,
  Trash2,
  Save,
  RefreshCw,
  Wand2,
  CheckCircle2,
  AlertTriangle,
  Search,
  X,
  Tag,
} from 'lucide-react';
import type { SyllabusPresetDef, SyllabusUnitDef } from '../user/DashboardConsistencyAndSyllabus';

interface CoverageReport {
  examId: string;
  summary: {
    totalTaggedQuestions: number;
    mappedQuestions: number;
    unmappedQuestions: number;
    multiUnitQuestions: number;
    totalUniqueSubtopics: number;
    unmappedSubtopicsCount: number;
  };
  perUnit: Array<{ unitId: string; code: string; title: string; questionCount: number; matchedTagsCount: number }>;
  unmappedSubtopics: Array<{ tag: string; count: number }>;
  allBankSubtopics: Array<{ tag: string; count: number }>;
  majorSubjects?: Array<{ tag: string; count: number }>;
}

interface AiSuggestionUnit {
  unitId: string;
  code: string;
  title: string;
  addTags: string[];
}

export const SyllabusManager: React.FC = () => {
  const [presets, setPresets] = useState<SyllabusPresetDef[]>([]);
  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const [coverage, setCoverage] = useState<CoverageReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingCoverage, setLoadingCoverage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // AI Auto-Map state
  const [aiMapping, setAiMapping] = useState(false);
  const [aiPreview, setAiPreview] = useState<{
    processedCount: number;
    suggestions: AiSuggestionUnit[];
    unassignable: string[];
  } | null>(null);

  // Manual tag/keyword draft per unit
  const [unitTagInputs, setUnitTagInputs] = useState<Record<string, string>>({});
  const [unitKwInputs, setUnitKwInputs] = useState<Record<string, string>>({});

  // Visual DB Explorer (Unmapped | All Bank Subtopics | Major Subjects) + Multi-Select Bulk Assign
  const [explorerTab, setExplorerTab] = useState<'unmapped' | 'all' | 'major'>('unmapped');
  const [unmappedSearch, setUnmappedSearch] = useState('');
  const [unmappedPage, setUnmappedPage] = useState(1);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [bulkAssignUnitId, setBulkAssignUnitId] = useState<string>('');

  // New exam form
  const [showNewExam, setShowNewExam] = useState(false);
  const [newExamLabel, setNewExamLabel] = useState('');
  const [newExamDesc, setNewExamDesc] = useState('');

  const loadPresets = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/syllabus-presets', { credentials: 'include' });
      const json = await res.json();
      if (res.ok && Array.isArray(json.presets)) {
        setPresets(json.presets);
        setSelectedExamId((prev) => prev || json.presets[0]?.id || '');
      }
    } catch (e) {
      setNotice({ type: 'err', text: e instanceof Error ? e.message : 'Failed to load syllabi.' });
    } finally {
      setLoading(false);
    }
  };

  const loadCoverage = async (examId: string) => {
    if (!examId) return;
    setLoadingCoverage(true);
    try {
      const res = await fetch(`/api/admin/syllabus-presets/coverage?examId=${encodeURIComponent(examId)}`, {
        credentials: 'include',
      });
      if (res.ok) {
        const json = await res.json();
        setCoverage(json);
      }
    } catch { /* ignore */ } finally {
      setLoadingCoverage(false);
    }
  };

  useEffect(() => {
    loadPresets();
  }, []);

  useEffect(() => {
    if (selectedExamId) {
      loadCoverage(selectedExamId);
      setAiPreview(null);
      setUnmappedPage(1);
    }
  }, [selectedExamId]);

  const activeExam = useMemo(
    () => presets.find((p) => p.id === selectedExamId) || presets[0] || null,
    [presets, selectedExamId]
  );

  const updateActiveExam = (updater: (exam: SyllabusPresetDef) => SyllabusPresetDef) => {
    if (!activeExam) return;
    setPresets((prev) => prev.map((p) => (p.id === activeExam.id ? updater(p) : p)));
    setDirty(true);
  };

  const handleSavePresets = async (overridePresets?: SyllabusPresetDef[]) => {
    const payload = overridePresets || presets;
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch('/api/admin/syllabus-presets', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ presets: payload }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Save failed');
      setPresets(json.presets || payload);
      setDirty(false);
      setNotice({ type: 'ok', text: 'Syllabus presets saved to MySQL and live coverage refreshed.' });
      if (activeExam) await loadCoverage(activeExam.id);
    } catch (e) {
      setNotice({ type: 'err', text: e instanceof Error ? e.message : 'Failed to save syllabi.' });
    } finally {
      setSaving(false);
    }
  };

  const handleAddExam = () => {
    const label = newExamLabel.trim();
    if (!label) return;
    const id = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 48) || `exam_${Date.now()}`;
    const newExam: SyllabusPresetDef = {
      id: presets.some((p) => p.id === id) ? `${id}_${Date.now().toString().slice(-3)}` : id,
      label,
      description: newExamDesc.trim(),
      units: [{ id: 'u1', code: 'Unit I', title: 'Foundations & Core Concepts', tags: [], keywords: [] }],
    };
    setPresets((prev) => [...prev, newExam]);
    setSelectedExamId(newExam.id);
    setNewExamLabel('');
    setNewExamDesc('');
    setShowNewExam(false);
    setDirty(true);
  };

  const handleDeleteExam = (examId: string) => {
    if (presets.length <= 1) {
      setNotice({ type: 'err', text: 'At least one exam syllabus must remain active.' });
      return;
    }
    if (!window.confirm('Delete this exam syllabus? Remember to click Save Changes afterwards.')) return;
    const next = presets.filter((p) => p.id !== examId);
    setPresets(next);
    setSelectedExamId(next[0]?.id || '');
    setDirty(true);
  };

  const handleAddUnit = () => {
    updateActiveExam((exam) => {
      const nextNum = exam.units.length + 1;
      const newUnit: SyllabusUnitDef = {
        id: `u_${Date.now().toString().slice(-5)}_${nextNum}`,
        code: `Unit ${nextNum}`,
        title: `New Unit ${nextNum}`,
        tags: [],
        keywords: [],
      };
      return { ...exam, units: [...exam.units, newUnit] };
    });
  };

  const handleDeleteUnit = (unitId: string) => {
    updateActiveExam((exam) => {
      if (exam.units.length <= 1) return exam;
      return { ...exam, units: exam.units.filter((u) => u.id !== unitId) };
    });
  };

  const addTagToUnit = (unitId: string, tag: string) => {
    const clean = tag.trim();
    if (!clean) return;
    updateActiveExam((exam) => ({
      ...exam,
      units: exam.units.map((u) => {
        if (u.id !== unitId) return u;
        const existing = u.tags || [];
        if (existing.some((t) => t.toLowerCase() === clean.toLowerCase())) return u;
        return { ...u, tags: [...existing, clean] };
      }),
    }));
  };

  const removeTagFromUnit = (unitId: string, tag: string) => {
    updateActiveExam((exam) => ({
      ...exam,
      units: exam.units.map((u) =>
        u.id === unitId ? { ...u, tags: (u.tags || []).filter((t) => t !== tag) } : u
      ),
    }));
  };

  const addKeywordToUnit = (unitId: string, kw: string) => {
    const clean = kw.trim().toLowerCase();
    if (clean.length < 2) return;
    updateActiveExam((exam) => ({
      ...exam,
      units: exam.units.map((u) => {
        if (u.id !== unitId) return u;
        if (u.keywords.includes(clean)) return u;
        return { ...u, keywords: [...u.keywords, clean] };
      }),
    }));
  };

  const removeKeywordFromUnit = (unitId: string, kw: string) => {
    updateActiveExam((exam) => ({
      ...exam,
      units: exam.units.map((u) =>
        u.id === unitId ? { ...u, keywords: u.keywords.filter((k) => k !== kw) } : u
      ),
    }));
  };

  const handleRunAiMap = async (mode: 'unmapped' | 'all') => {
    if (!activeExam || aiMapping) return;
    if (dirty) {
      setNotice({ type: 'err', text: 'Please click "Save Syllabus" first so AI maps against your latest unit structure.' });
      return;
    }
    setAiMapping(true);
    setNotice(null);
    setAiPreview(null);
    try {
      const res = await fetch('/api/admin/syllabus-presets/ai-map', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ examId: activeExam.id, mode, maxTags: 120 }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'AI mapping failed');
      if (!json.suggestions || json.suggestions.length === 0) {
        setNotice({ type: 'ok', text: json.note || 'No additional subtopic mappings were suggested.' });
      } else {
        setAiPreview({
          processedCount: json.processedCount || 0,
          suggestions: json.suggestions,
          unassignable: json.unassignable || [],
        });
      }
    } catch (e) {
      setNotice({ type: 'err', text: e instanceof Error ? e.message : 'AI Auto-Map error.' });
    } finally {
      setAiMapping(false);
    }
  };

  const removeAiSuggestionTag = (unitId: string, tag: string) => {
    setAiPreview((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        suggestions: prev.suggestions
          .map((s) => (s.unitId === unitId ? { ...s, addTags: s.addTags.filter((t) => t !== tag) } : s))
          .filter((s) => s.addTags.length > 0),
      };
    });
  };

  const handleApplyAiSuggestions = async () => {
    if (!aiPreview || !activeExam) return;
    const nextPresets = presets.map((p) => {
      if (p.id !== activeExam.id) return p;
      return {
        ...p,
        units: p.units.map((u) => {
          const match = aiPreview.suggestions.find((s) => s.unitId === u.id);
          if (!match) return u;
          const existing = u.tags || [];
          const existingLower = new Set(existing.map((t) => t.toLowerCase()));
          const merged = [...existing];
          for (const t of match.addTags) {
            if (!existingLower.has(t.toLowerCase())) {
              merged.push(t);
              existingLower.add(t.toLowerCase());
            }
          }
          return { ...u, tags: merged };
        }),
      };
    });
    setAiPreview(null);
    await handleSavePresets(nextPresets);
  };

  const filteredExplorerItems = useMemo(() => {
    const list =
      explorerTab === 'unmapped'
        ? coverage?.unmappedSubtopics || []
        : explorerTab === 'all'
          ? coverage?.allBankSubtopics || []
          : coverage?.majorSubjects || [];
    const q = unmappedSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((item) => item.tag.toLowerCase().includes(q));
  }, [coverage, explorerTab, unmappedSearch]);

  const UNMAPPED_PER_PAGE = 24;
  const totalUnmappedPages = Math.max(1, Math.ceil(filteredExplorerItems.length / UNMAPPED_PER_PAGE));
  const pagedUnmapped = filteredExplorerItems.slice(
    (unmappedPage - 1) * UNMAPPED_PER_PAGE,
    unmappedPage * UNMAPPED_PER_PAGE
  );

  const toggleSelectTag = (tag: string) => {
    setSelectedTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const handleBulkAssignSelected = () => {
    if (!bulkAssignUnitId || selectedTags.length === 0) return;
    updateActiveExam((exam) => ({
      ...exam,
      units: exam.units.map((u) => {
        if (u.id !== bulkAssignUnitId) return u;
        const existing = u.tags || [];
        const existingLower = new Set(existing.map((t) => t.toLowerCase()));
        const merged = [...existing];
        for (const tag of selectedTags) {
          if (!existingLower.has(tag.toLowerCase())) {
            merged.push(tag);
            existingLower.add(tag.toLowerCase());
          }
        }
        return { ...u, tags: merged };
      }),
    }));
    setNotice({ type: 'ok', text: `Assigned ${selectedTags.length} selected tags to unit. Click "Save Syllabus*" to persist.` });
    setSelectedTags([]);
  };

  if (loading) {
    return <div className="p-6 text-sm text-slate-500">Loading syllabus presets...</div>;
  }

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-blue-700" />
              <span>Multi-Exam Syllabus &amp; Subtopic Mapper</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Control exam syllabi in MySQL, audit live multi-tag question coverage, map new subtopics manually or with AI review.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowNewExam((v) => !v)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Exam</span>
            </button>
            <button
              type="button"
              onClick={() => activeExam && loadCoverage(activeExam.id)}
              disabled={loadingCoverage}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingCoverage ? 'animate-spin' : ''}`} />
              <span>Audit Coverage</span>
            </button>
            <button
              type="button"
              onClick={() => handleSavePresets()}
              disabled={saving || !dirty}
              className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : dirty ? 'Save Syllabus*' : 'Saved'}</span>
            </button>
          </div>
        </div>

        {notice && (
          <div
            className={`px-3.5 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 ${
              notice.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <span className="flex items-center gap-1.5">
              {notice.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
              {notice.text}
            </span>
            <button type="button" onClick={() => setNotice(null)} className="cursor-pointer"><X className="w-3.5 h-3.5" /></button>
          </div>
        )}

        {showNewExam && (
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Exam Syllabus Name</label>
              <input
                type="text"
                value={newExamLabel}
                onChange={(e) => setNewExamLabel(e.target.value)}
                placeholder="e.g. Rajasthan Librarian Grade III"
                className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Short Description (Optional)</label>
              <input
                type="text"
                value={newExamDesc}
                onChange={(e) => setNewExamDesc(e.target.value)}
                placeholder="e.g. RSMSSB 4-Unit Library Science Syllabus"
                className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleAddExam}
                className="px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold cursor-pointer"
              >
                Create Syllabus
              </button>
              <button
                type="button"
                onClick={() => setShowNewExam(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Exam Tabs + Delete */}
        <div className="flex flex-wrap items-center gap-2">
          {presets.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setSelectedExamId(p.id)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                activeExam?.id === p.id
                  ? 'bg-blue-700 border-blue-700 text-white'
                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* Live Multi-Tag Bank Coverage Summary */}
        {coverage && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-1">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-[10.5px] font-semibold text-slate-500 uppercase">Tagged Bank Qs</div>
              <div className="text-lg font-bold font-mono text-slate-900">{coverage.summary.totalTaggedQuestions.toLocaleString()}</div>
            </div>
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
              <div className="text-[10.5px] font-semibold text-emerald-700 uppercase">Mapped Unique Qs</div>
              <div className="text-lg font-bold font-mono text-emerald-900">{coverage.summary.mappedQuestions.toLocaleString()}</div>
            </div>
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
              <div className="text-[10.5px] font-semibold text-amber-700 uppercase">Unmapped Qs</div>
              <div className="text-lg font-bold font-mono text-amber-900">{coverage.summary.unmappedQuestions.toLocaleString()}</div>
            </div>
            <div className="p-3 rounded-lg bg-blue-50 border border-blue-200" title="Questions with multiple subtopic tags that legitimately span 2+ syllabus units (deduplicated per unit)">
              <div className="text-[10.5px] font-semibold text-blue-700 uppercase">Multi-Unit Shared Qs</div>
              <div className="text-lg font-bold font-mono text-blue-900">{coverage.summary.multiUnitQuestions.toLocaleString()}</div>
            </div>
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200">
              <div className="text-[10.5px] font-semibold text-rose-700 uppercase">Unmapped Subtopics</div>
              <div className="text-lg font-bold font-mono text-rose-900">{coverage.summary.unmappedSubtopicsCount.toLocaleString()}</div>
            </div>
          </div>
        )}

        {/* AI Auto-Mapper Controls */}
        {activeExam && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleRunAiMap('unmapped')}
                disabled={aiMapping}
                className="px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>{aiMapping ? 'AI Analyzing Subtopics...' : 'AI Auto-Map Unmapped Subtopics'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleRunAiMap('all')}
                disabled={aiMapping}
                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
              >
                AI Audit Top Bank Subtopics
              </button>
            </div>
            {presets.length > 1 && (
              <button
                type="button"
                onClick={() => handleDeleteExam(activeExam.id)}
                className="px-2.5 py-1 rounded-md text-xs font-semibold text-rose-600 hover:bg-rose-50 inline-flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Exam</span>
              </button>
            )}
          </div>
        )}

        {/* AI Suggestions Preview & Review Drawer */}
        {aiPreview && (
          <div className="rounded-xl bg-blue-50/70 border border-blue-200 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-blue-950">
                  AI Mapping Review ({aiPreview.processedCount} subtopics analyzed)
                </h3>
                <p className="text-[11px] text-blue-800">
                  Review each suggested tag below. Remove any tag you disagree with, then click Apply &amp; Save.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleApplyAiSuggestions}
                  disabled={saving || aiPreview.suggestions.length === 0}
                  className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  Apply &amp; Save to MySQL
                </button>
                <button
                  type="button"
                  onClick={() => setAiPreview(null)}
                  className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            </div>

            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {aiPreview.suggestions.map((s) => (
                <div key={s.unitId} className="p-2.5 rounded-lg bg-white border border-blue-200/80 space-y-1.5">
                  <div className="text-xs font-bold text-slate-900">
                    <span className="font-mono text-blue-700 mr-1.5">{s.code}</span>
                    {s.title}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {s.addTags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[11px] font-medium text-emerald-900"
                      >
                        + {tag}
                        <button
                          type="button"
                          onClick={() => removeAiSuggestionTag(s.unitId, tag)}
                          className="text-emerald-700 hover:text-rose-700 cursor-pointer"
                          title="Remove suggestion"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {aiPreview.unassignable.length > 0 && (
              <p className="text-[11px] text-slate-600">
                <strong>Skipped as outside this exam ({aiPreview.unassignable.length}):</strong>{' '}
                {aiPreview.unassignable.slice(0, 15).join(', ')}
                {aiPreview.unassignable.length > 15 ? '…' : ''}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Units Editor */}
      {activeExam && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              Units in {activeExam.label} ({activeExam.units.length})
            </h3>
            <button
              type="button"
              onClick={handleAddUnit}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Unit</span>
            </button>
          </div>

          <div className="space-y-3">
            {activeExam.units.map((u) => {
              const unitCov = coverage?.perUnit.find((c) => c.unitId === u.id);
              const tagDraft = unitTagInputs[u.id] || '';
              const kwDraft = unitKwInputs[u.id] || '';
              return (
                <div key={u.id} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={u.code}
                      onChange={(e) =>
                        updateActiveExam((exam) => ({
                          ...exam,
                          units: exam.units.map((x) => (x.id === u.id ? { ...x, code: e.target.value } : x)),
                        }))
                      }
                      className="w-24 px-2.5 py-1 rounded-md bg-white border border-slate-200 text-xs font-mono font-bold text-blue-700"
                    />
                    <input
                      type="text"
                      value={u.title}
                      onChange={(e) =>
                        updateActiveExam((exam) => ({
                          ...exam,
                          units: exam.units.map((x) => (x.id === u.id ? { ...x, title: e.target.value } : x)),
                        }))
                      }
                      className="flex-1 min-w-[200px] px-2.5 py-1 rounded-md bg-white border border-slate-200 text-xs font-semibold text-slate-900"
                    />
                    {unitCov && (
                      <span className="px-2.5 py-1 rounded-md bg-white border border-slate-200 text-[11px] font-mono font-semibold text-slate-700">
                        {unitCov.questionCount} bank Qs · {unitCov.matchedTagsCount} tags matched
                      </span>
                    )}
                    {activeExam.units.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleDeleteUnit(u.id)}
                        className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="Delete unit"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Exact Mapped Subtopic Tags */}
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
                      <Tag className="w-3 h-3" />
                      <span>Exact Subtopic Tags ({(u.tags || []).length})</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(u.tags || []).map((t) => (
                        <span
                          key={t}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-[11px] font-medium text-blue-900"
                        >
                          {t}
                          <button
                            type="button"
                            onClick={() => removeTagFromUnit(u.id, t)}
                            className="text-blue-600 hover:text-rose-700 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                      <div className="inline-flex items-center gap-1">
                        <input
                          type="text"
                          list="evalnium-bank-subtopics-datalist"
                          value={tagDraft}
                          onChange={(e) => setUnitTagInputs((p) => ({ ...p, [u.id]: e.target.value }))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && tagDraft.trim()) {
                              e.preventDefault();
                              addTagToUnit(u.id, tagDraft);
                              setUnitTagInputs((p) => ({ ...p, [u.id]: '' }));
                            }
                          }}
                          placeholder="+ Pick or type subtopic..."
                          className="px-2 py-0.5 rounded bg-white border border-slate-300 text-[11px] w-44"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (tagDraft.trim()) {
                              addTagToUnit(u.id, tagDraft);
                              setUnitTagInputs((p) => ({ ...p, [u.id]: '' }));
                            }
                          }}
                          className="px-2 py-0.5 rounded bg-slate-800 text-white text-[10.5px] font-semibold cursor-pointer"
                        >
                          Add
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Fallback Keyword Rules */}
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-500">
                      Auto-Match Keywords ({u.keywords.length}) — catches new future tags containing these words
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {u.keywords.map((kw) => (
                        <span
                          key={kw}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-slate-200 text-[10.5px] font-mono text-slate-700"
                        >
                          {kw}
                          <button
                            type="button"
                            onClick={() => removeKeywordFromUnit(u.id, kw)}
                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        </span>
                      ))}
                      <div className="inline-flex items-center gap-1">
                        <input
                          type="text"
                          value={kwDraft}
                          onChange={(e) => setUnitKwInputs((p) => ({ ...p, [u.id]: e.target.value }))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && kwDraft.trim()) {
                              e.preventDefault();
                              addKeywordToUnit(u.id, kwDraft);
                              setUnitKwInputs((p) => ({ ...p, [u.id]: '' }));
                            }
                          }}
                          placeholder="+ keyword..."
                          className="px-2 py-0.5 rounded bg-white border border-slate-300 text-[11px] font-mono w-32"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (kwDraft.trim()) {
                              addKeywordToUnit(u.id, kwDraft);
                              setUnitKwInputs((p) => ({ ...p, [u.id]: '' }));
                            }
                          }}
                          className="px-2 py-0.5 rounded bg-slate-200 hover:bg-slate-300 text-slate-800 text-[10.5px] font-semibold cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <datalist id="evalnium-bank-subtopics-datalist">
            {(coverage?.allBankSubtopics || []).map((b) => (
              <option key={b.tag} value={b.tag} />
            ))}
          </datalist>
        </div>
      )}

      {/* Visual DB Tag & Major Subject Explorer (No Typing Needed — Browse, Tick & Bulk Assign) */}
      {activeExam && coverage && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Database Subtopics &amp; Major Subjects Explorer
              </h3>
              <p className="text-xs text-slate-500">
                Browse all subtopics &amp; major subjects from MySQL without typing — tick multiple items and bulk-assign to any unit of {activeExam.label}.
              </p>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={unmappedSearch}
                onChange={(e) => { setUnmappedSearch(e.target.value); setUnmappedPage(1); }}
                placeholder="Filter tags or subjects..."
                className="pl-8 pr-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs w-56"
              />
            </div>
          </div>

          {/* 3 Explorer Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => { setExplorerTab('unmapped'); setUnmappedPage(1); setSelectedTags([]); }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  explorerTab === 'unmapped'
                    ? 'bg-rose-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Unmapped Subtopics ({coverage.unmappedSubtopics.length})
              </button>
              <button
                type="button"
                onClick={() => { setExplorerTab('all'); setUnmappedPage(1); setSelectedTags([]); }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  explorerTab === 'all'
                    ? 'bg-blue-700 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                All DB Subtopics ({coverage.allBankSubtopics.length})
              </button>
              <button
                type="button"
                onClick={() => { setExplorerTab('major'); setUnmappedPage(1); setSelectedTags([]); }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  explorerTab === 'major'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Major Subjects &amp; Quiz Topics ({(coverage.majorSubjects || []).length})
              </button>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  const pageTags = pagedUnmapped.map((x) => x.tag);
                  setSelectedTags((prev) => Array.from(new Set([...prev, ...pageTags])));
                }}
                className="px-2.5 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 font-semibold text-slate-700 cursor-pointer"
              >
                Select Page
              </button>
              {selectedTags.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedTags([])}
                  className="px-2 py-1 rounded text-rose-600 hover:bg-rose-50 font-semibold cursor-pointer"
                >
                  Clear ({selectedTags.length})
                </button>
              )}
            </div>
          </div>

          {/* Bulk Assign Bar (Visible whenever 1+ items ticked) */}
          {selectedTags.length > 0 && (
            <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-blue-950">
                {selectedTags.length} {selectedTags.length === 1 ? 'tag' : 'tags'} selected
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={bulkAssignUnitId}
                  onChange={(e) => setBulkAssignUnitId(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-white border border-blue-300 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  <option value="">Choose Target Unit...</option>
                  {activeExam.units.map((u) => (
                    <option key={u.id} value={u.id}>{u.code}: {u.title}</option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!bulkAssignUnitId}
                  onClick={handleBulkAssignSelected}
                  className="px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
                >
                  Assign {selectedTags.length} to Unit
                </button>
              </div>
            </div>
          )}

          {pagedUnmapped.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">No items match your current filter.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
              {pagedUnmapped.map((item) => {
                const isChecked = selectedTags.includes(item.tag);
                return (
                  <div
                    key={item.tag}
                    className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 transition-colors ${
                      isChecked ? 'bg-blue-50/70 border-blue-300' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <label className="flex items-center gap-2 min-w-0 cursor-pointer flex-1">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleSelectTag(item.tag)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-800 truncate" title={item.tag}>{item.tag}</div>
                        <div className="text-[10.5px] font-mono text-slate-500">{item.count} Qs</div>
                      </div>
                    </label>
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        const uid = e.target.value;
                        if (!uid) return;
                        addTagToUnit(uid, item.tag);
                        e.target.value = '';
                      }}
                      className="px-2 py-1 rounded bg-white border border-slate-300 text-[11px] font-medium text-slate-700 max-w-[125px] cursor-pointer shrink-0"
                    >
                      <option value="">Assign...</option>
                      {activeExam.units.map((u) => (
                        <option key={u.id} value={u.id}>{u.code}: {u.title.slice(0, 20)}</option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>
          )}

          {totalUnmappedPages > 1 && (
            <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
              <span>
                Showing {(unmappedPage - 1) * UNMAPPED_PER_PAGE + 1}–{Math.min(unmappedPage * UNMAPPED_PER_PAGE, filteredExplorerItems.length)} of {filteredExplorerItems.length}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={unmappedPage <= 1}
                  onClick={() => setUnmappedPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
                >
                  Prev
                </button>
                <span className="font-mono text-[11px] px-1">
                  {unmappedPage} / {totalUnmappedPages}
                </span>
                <button
                  type="button"
                  disabled={unmappedPage >= totalUnmappedPages}
                  onClick={() => setUnmappedPage((p) => Math.min(totalUnmappedPages, p + 1))}
                  className="px-2.5 py-1 rounded border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
