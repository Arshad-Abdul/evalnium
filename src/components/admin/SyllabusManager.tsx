import React, { useEffect, useMemo, useRef, useState } from 'react';
import { confirmDialog } from '../../utils/feedback';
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
  Square,
  ShieldCheck,
  Activity,
} from 'lucide-react';
import type { SyllabusPresetDef, SyllabusUnitDef } from '../user/DashboardConsistencyAndSyllabus';

interface TagUnitRef {
  unitId: string;
  code: string;
  title: string;
}

interface BankTagItem {
  tag: string;
  count: number;
  units: TagUnitRef[];
}

interface CoverageReport {
  examId: string;
  summary: {
    totalTaggedQuestions: number;
    mappedQuestions: number;
    unmappedQuestions: number;
    multiUnitQuestions: number;
    totalUniqueSubtopics: number;
    mappedSubtopicsCount?: number;
    unmappedSubtopicsCount: number;
  };
  perUnit: Array<{ unitId: string; code: string; title: string; questionCount: number; matchedTagsCount: number }>;
  unmappedSubtopics: BankTagItem[];
  mappedSubtopics?: BankTagItem[];
  allBankSubtopics: BankTagItem[];
  majorSubjects?: BankTagItem[];
}

interface AiSuggestionUnit {
  unitId: string;
  code: string;
  title: string;
  addTags: string[];
}

interface AiLogEntry {
  id: string;
  time: string;
  kind: 'mapped' | 'skipped' | 'batch' | 'error';
  text: string;
}

export const SyllabusManager: React.FC = () => {
  const [presets, setPresets] = useState<SyllabusPresetDef[]>([]);
  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const [selectedUnitId, setSelectedUnitId] = useState<string>('');
  const [rightTab, setRightTab] = useState<'mapper' | 'unit_edit' | 'ai_mapper'>('mapper');
  const [coverage, setCoverage] = useState<CoverageReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingCoverage, setLoadingCoverage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Explorer state (Right Tab 1)
  const [explorerFilter, setExplorerFilter] = useState<'unmapped' | 'mapped' | 'all' | 'major'>('unmapped');
  const [searchText, setSearchText] = useState('');
  const [page, setPage] = useState(1);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);

  // Unit Editor draft inputs (Right Tab 2)
  const [newTagInput, setNewTagInput] = useState('');
  const [newKwInput, setNewKwInput] = useState('');
  const [unitDirty, setUnitDirty] = useState(false);

  // AI Auto-Mapper state (Right Tab 3)
  const [aiRunning, setAiRunning] = useState(false);
  const [aiPreview, setAiPreview] = useState<{
    processedCount: number;
    suggestions: AiSuggestionUnit[];
    unassignable: string[];
  } | null>(null);
  const [aiBatchStats, setAiBatchStats] = useState<{
    batchNum: number;
    processed: number;
    totalTarget: number;
    mappedCount: number;
    skippedCount: number;
  } | null>(null);
  const [aiLogs, setAiLogs] = useState<AiLogEntry[]>([]);
  const stopAiRef = useRef(false);

  // New Exam form
  const [showNewExam, setShowNewExam] = useState(false);
  const [newExamLabel, setNewExamLabel] = useState('');
  const [newExamDesc, setNewExamDesc] = useState('');

  const pushAiLog = (kind: AiLogEntry['kind'], text: string) => {
    const time = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    setAiLogs((prev) => [{ id: `${Date.now()}_${Math.random()}`, time, kind, text }, ...prev].slice(0, 200));
  };

  const loadPresets = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/syllabus-presets', { credentials: 'include' });
      const json = await res.json();
      if (res.ok && Array.isArray(json.presets) && json.presets.length > 0) {
        setPresets(json.presets);
        const firstExam = json.presets[0];
        setSelectedExamId((prev) => prev || firstExam.id);
        setSelectedUnitId((prev) => prev || firstExam.units[0]?.id || '');
      }
    } catch (e) {
      setNotice({ type: 'err', text: e instanceof Error ? e.message : 'Failed to load syllabi.' });
    } finally {
      setLoading(false);
    }
  };

  const loadCoverage = async (examId: string) => {
    if (!examId) return null;
    setLoadingCoverage(true);
    try {
      const res = await fetch(`/api/admin/syllabus-presets/coverage?examId=${encodeURIComponent(examId)}`, {
        credentials: 'include',
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json) {
        setCoverage(json);
        return json as CoverageReport;
      } else if (json?.error) {
        setNotice({ type: 'err', text: json.error });
      }
    } catch (e) {
      setNotice({ type: 'err', text: e instanceof Error ? e.message : 'Failed to load coverage.' });
    } finally {
      setLoadingCoverage(false);
    }
    return null;
  };

  useEffect(() => {
    loadPresets();
  }, []);

  const activeExam = useMemo(
    () => presets.find((p) => p.id === selectedExamId) || presets[0] || null,
    [presets, selectedExamId]
  );

  const activeUnit = useMemo(
    () => activeExam?.units.find((u) => u.id === selectedUnitId) || activeExam?.units[0] || null,
    [activeExam, selectedUnitId]
  );

  useEffect(() => {
    if (activeExam) {
      if (!activeExam.units.some((u) => u.id === selectedUnitId)) {
        setSelectedUnitId(activeExam.units[0]?.id || '');
      }
      loadCoverage(activeExam.id);
      setSelectedTags([]);
      setPage(1);
      setAiPreview(null);
    }
  }, [activeExam?.id]);

  // Persist presets to MySQL immediately (auto-save helper)
  const persistPresets = async (nextPresets: SyllabusPresetDef[], okMessage?: string) => {
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch('/api/admin/syllabus-presets', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ presets: nextPresets }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to save syllabus.');
      const saved = Array.isArray(json.presets) ? json.presets : nextPresets;
      setPresets(saved);
      setUnitDirty(false);
      if (okMessage) setNotice({ type: 'ok', text: okMessage });
      if (activeExam) await loadCoverage(activeExam.id);
      return saved as SyllabusPresetDef[];
    } catch (e) {
      setNotice({ type: 'err', text: e instanceof Error ? e.message : 'Save failed.' });
      return null;
    } finally {
      setSaving(false);
    }
  };

  // Assign 1 or multiple tags to a target unit & auto-save to MySQL
  const assignTagsToUnitAutoSave = async (unitId: string, tagsToAdd: string[]) => {
    if (!activeExam || !unitId || tagsToAdd.length === 0) return;
    const targetUnit = activeExam.units.find((u) => u.id === unitId);
    const nextPresets = presets.map((p) => {
      if (p.id !== activeExam.id) return p;
      return {
        ...p,
        units: p.units.map((u) => {
          if (u.id !== unitId) return u;
          const existing = u.tags || [];
          const lowerSet = new Set(existing.map((t) => t.toLowerCase()));
          const merged = [...existing];
          for (const raw of tagsToAdd) {
            const clean = raw.trim();
            if (clean && !lowerSet.has(clean.toLowerCase())) {
              merged.push(clean);
              lowerSet.add(clean.toLowerCase());
            }
          }
          return { ...u, tags: merged };
        }),
      };
    });
    setSelectedTags((prev) => prev.filter((t) => !tagsToAdd.includes(t)));
    await persistPresets(
      nextPresets,
      `Mapped ${tagsToAdd.length} ${tagsToAdd.length === 1 ? 'tag' : 'tags'} to ${targetUnit?.code || 'unit'} & saved.`
    );
  };

  // Unmap a tag from a specific unit & auto-save (NEVER deletes any DB question!)
  const unmapTagFromUnitAutoSave = async (unitId: string, tagToRemove: string) => {
    if (!activeExam) return;
    const lowerTarget = tagToRemove.trim().toLowerCase();
    const targetUnit = activeExam.units.find((u) => u.id === unitId);
    const nextPresets = presets.map((p) => {
      if (p.id !== activeExam.id) return p;
      return {
        ...p,
        units: p.units.map((u) => {
          if (u.id !== unitId) return u;
          return {
            ...u,
            tags: (u.tags || []).filter((t) => t.toLowerCase() !== lowerTarget),
            // Also remove exact matching keyword if it was matched via keyword
            keywords: (u.keywords || []).filter((k) => k.toLowerCase() !== lowerTarget),
          };
        }),
      };
    });
    await persistPresets(
      nextPresets,
      `Unmapped "${tagToRemove}" from ${targetUnit?.code || 'unit'} (your bank questions remain untouched).`
    );
  };

  const handleAddExam = async () => {
    const label = newExamLabel.trim();
    if (!label) return;
    const baseId = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 48) || `exam_${Date.now()}`;
    const id = presets.some((p) => p.id === baseId) ? `${baseId}_${Date.now().toString().slice(-3)}` : baseId;
    const newExam: SyllabusPresetDef = {
      id,
      label,
      description: newExamDesc.trim(),
      units: [{ id: 'u1', code: 'Unit I', title: 'Foundations & Core Concepts', tags: [], keywords: [] }],
    };
    const next = [...presets, newExam];
    setNewExamLabel('');
    setNewExamDesc('');
    setShowNewExam(false);
    const saved = await persistPresets(next, `Created new exam syllabus "${label}".`);
    if (saved) {
      setSelectedExamId(id);
      setSelectedUnitId('u1');
    }
  };

  const handleDeleteExam = async () => {
    if (!activeExam || presets.length <= 1) return;
    const ok = await confirmDialog({
      title: 'Delete Exam Syllabus',
      message: `Delete "${activeExam.label}" syllabus? (Your questions in the database will NOT be deleted.)`,
      confirmText: 'Delete Syllabus',
      variant: 'danger',
    });
    if (!ok) return;
    const next = presets.filter((p) => p.id !== activeExam.id);
    const saved = await persistPresets(next, `Deleted "${activeExam.label}" syllabus.`);
    if (saved && saved[0]) {
      setSelectedExamId(saved[0].id);
      setSelectedUnitId(saved[0].units[0]?.id || '');
    }
  };

  const handleAddUnit = async () => {
    if (!activeExam) return;
    const nextNum = activeExam.units.length + 1;
    const newUid = `u_${Date.now().toString().slice(-5)}_${nextNum}`;
    const newUnit: SyllabusUnitDef = {
      id: newUid,
      code: `Unit ${nextNum}`,
      title: `New Unit ${nextNum}`,
      tags: [],
      keywords: [],
    };
    const nextPresets = presets.map((p) =>
      p.id === activeExam.id ? { ...p, units: [...p.units, newUnit] } : p
    );
    const saved = await persistPresets(nextPresets, `Added ${newUnit.code}.`);
    if (saved) {
      setSelectedUnitId(newUid);
      setRightTab('unit_edit');
    }
  };

  const handleDeleteUnit = async (unitId: string) => {
    if (!activeExam || activeExam.units.length <= 1) return;
    const u = activeExam.units.find((x) => x.id === unitId);
    const ok = await confirmDialog({
      title: 'Remove Syllabus Unit',
      message: `Remove "${u?.code}: ${u?.title}" from this syllabus? (Bank questions will NOT be deleted.)`,
      confirmText: 'Remove Unit',
      variant: 'danger',
    });
    if (!ok) return;
    const nextPresets = presets.map((p) =>
      p.id === activeExam.id ? { ...p, units: p.units.filter((x) => x.id !== unitId) } : p
    );
    const saved = await persistPresets(nextPresets, `Removed ${u?.code || 'unit'}.`);
    if (saved) {
      const updatedExam = saved.find((p) => p.id === activeExam.id);
      setSelectedUnitId(updatedExam?.units[0]?.id || '');
    }
  };

  // AI Mode 1: Single Batch Preview & Review (100 tags)
  const handleAiPreviewBatch = async () => {
    if (!activeExam || aiRunning) return;
    setAiRunning(true);
    setNotice(null);
    setAiPreview(null);
    pushAiLog('batch', `Starting AI Preview on top 100 unmapped subtopics for ${activeExam.label}...`);
    try {
      const res = await fetch('/api/admin/syllabus-presets/ai-map', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ examId: activeExam.id, mode: 'unmapped', maxTags: 100 }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'AI mapping failed');
      const suggs: AiSuggestionUnit[] = Array.isArray(json.suggestions) ? json.suggestions : [];
      const unass: string[] = Array.isArray(json.unassignable) ? json.unassignable : [];
      const mappedTotal = suggs.reduce((acc, s) => acc + s.addTags.length, 0);
      pushAiLog('batch', `Preview ready: ${mappedTotal} tags suggested across ${suggs.length} units, ${unass.length} skipped.`);
      if (suggs.length === 0) {
        setNotice({ type: 'ok', text: json.note || 'No additional subtopic mappings suggested.' });
      } else {
        setAiPreview({ processedCount: json.processedCount || 0, suggestions: suggs, unassignable: unass });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'AI preview failed.';
      pushAiLog('error', msg);
      setNotice({ type: 'err', text: msg });
    } finally {
      setAiRunning(false);
    }
  };

  // AI Mode 2: Continuous Auto-Save Batch Runner (All Unmapped + Live Progress + Stop Button)
  const handleAiAutoMapAllBatches = async () => {
    if (!activeExam || aiRunning) return;
    stopAiRef.current = false;
    setAiRunning(true);
    setAiPreview(null);
    setNotice(null);

    const initialTotal = coverage?.summary.unmappedSubtopicsCount || 100;
    const skippedAccumulator: string[] = [];
    let currentPresets = presets;
    let totalProcessed = 0;
    let totalMapped = 0;
    let totalSkipped = 0;
    let batchNum = 0;

    setAiBatchStats({ batchNum: 0, processed: 0, totalTarget: initialTotal, mappedCount: 0, skippedCount: 0 });
    pushAiLog('batch', `Started Auto-Save AI Batch Mapper for ${activeExam.label} (${initialTotal} unmapped tags).`);

    try {
      while (!stopAiRef.current) {
        batchNum += 1;
        setAiBatchStats({
          batchNum,
          processed: totalProcessed,
          totalTarget: initialTotal,
          mappedCount: totalMapped,
          skippedCount: totalSkipped,
        });

        const res = await fetch('/api/admin/syllabus-presets/ai-map', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            examId: activeExam.id,
            mode: 'unmapped',
            maxTags: 100,
            excludeTags: skippedAccumulator,
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || `Batch ${batchNum} failed`);

        const processedInBatch = Number(json.processedCount || 0);
        if (processedInBatch === 0) {
          pushAiLog('batch', 'All remaining unmapped subtopics have been processed!');
          break;
        }

        const suggs: AiSuggestionUnit[] = Array.isArray(json.suggestions) ? json.suggestions : [];
        const unass: string[] = Array.isArray(json.unassignable) ? json.unassignable : [];
        skippedAccumulator.push(...unass);

        let batchMapped = 0;
        if (suggs.length > 0) {
          currentPresets = currentPresets.map((p) => {
            if (p.id !== activeExam.id) return p;
            return {
              ...p,
              units: p.units.map((u) => {
                const match = suggs.find((s) => s.unitId === u.id);
                if (!match) return u;
                const existing = u.tags || [];
                const lowerSet = new Set(existing.map((t) => t.toLowerCase()));
                const merged = [...existing];
                for (const tag of match.addTags) {
                  if (!lowerSet.has(tag.toLowerCase())) {
                    merged.push(tag);
                    lowerSet.add(tag.toLowerCase());
                    batchMapped += 1;
                    pushAiLog('mapped', `"${tag}" → ${u.code}: ${u.title}`);
                  }
                }
                return { ...u, tags: merged };
              }),
            };
          });

          // Auto-save after every batch so zero progress is ever lost
          const saveRes = await fetch('/api/admin/syllabus-presets', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ presets: currentPresets }),
          });
          if (saveRes.ok) {
            const sj = await saveRes.json();
            if (Array.isArray(sj.presets)) currentPresets = sj.presets;
            setPresets(currentPresets);
          }
        }

        for (const sk of unass.slice(0, 12)) {
          pushAiLog('skipped', `"${sk}" → Skipped (outside ${activeExam.label})`);
        }

        totalProcessed += processedInBatch;
        totalMapped += batchMapped;
        totalSkipped += unass.length;
        setAiBatchStats({
          batchNum,
          processed: Math.min(totalProcessed, initialTotal),
          totalTarget: Math.max(initialTotal, totalProcessed),
          mappedCount: totalMapped,
          skippedCount: totalSkipped,
        });
        pushAiLog('batch', `Batch ${batchNum} saved: +${batchMapped} mapped, ${unass.length} skipped.`);

        await loadCoverage(activeExam.id);
        if (processedInBatch < 100 || batchNum >= 25) break;
      }

      setNotice({
        type: 'ok',
        text: stopAiRef.current
          ? `Stopped safely after Batch ${batchNum}: ${totalMapped} tags mapped & saved to MySQL.`
          : `AI Auto-Mapping complete: ${totalMapped} tags mapped & saved across ${batchNum} batches!`,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Batch AI mapping error.';
      pushAiLog('error', msg);
      setNotice({ type: 'err', text: msg });
    } finally {
      setAiRunning(false);
    }
  };

  const handleApplyPreview = async () => {
    if (!aiPreview || !activeExam) return;
    let addedCount = 0;
    const nextPresets = presets.map((p) => {
      if (p.id !== activeExam.id) return p;
      return {
        ...p,
        units: p.units.map((u) => {
          const match = aiPreview.suggestions.find((s) => s.unitId === u.id);
          if (!match) return u;
          const existing = u.tags || [];
          const lowerSet = new Set(existing.map((t) => t.toLowerCase()));
          const merged = [...existing];
          for (const t of match.addTags) {
            if (!lowerSet.has(t.toLowerCase())) {
              merged.push(t);
              lowerSet.add(t.toLowerCase());
              addedCount += 1;
            }
          }
          return { ...u, tags: merged };
        }),
      };
    });
    setAiPreview(null);
    await persistPresets(nextPresets, `Applied & saved ${addedCount} AI-suggested tags to MySQL.`);
  };

  const explorerItems = useMemo(() => {
    const raw =
      explorerFilter === 'unmapped'
        ? coverage?.unmappedSubtopics || []
        : explorerFilter === 'mapped'
          ? coverage?.mappedSubtopics || []
          : explorerFilter === 'all'
            ? coverage?.allBankSubtopics || []
            : coverage?.majorSubjects || [];
    const q = searchText.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter((item) => item.tag.toLowerCase().includes(q));
  }, [coverage, explorerFilter, searchText]);

  const PER_PAGE = 20;
  const totalPages = Math.max(1, Math.ceil(explorerItems.length / PER_PAGE));
  const pagedItems = explorerItems.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const maxUnitQs = Math.max(1, ...(coverage?.perUnit.map((u) => u.questionCount) || [1]));

  if (loading) {
    return <div className="p-6 text-sm text-slate-500">Loading syllabus presets...</div>;
  }

  const mappedPct = coverage && coverage.summary.totalTaggedQuestions > 0
    ? Math.round((coverage.summary.mappedQuestions / coverage.summary.totalTaggedQuestions) * 100)
    : 0;

  return (
    <div className="space-y-4">
      {/* Top Bar: Exam Selector + Coverage Summary + Safety Note */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-blue-700" />
              <span>Multi-Exam Syllabus &amp; Subtopic Mapper</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>100% Safe: Mapping or unmapping tags here <strong>never deletes</strong> any question or subtopic from your database. All changes auto-save to MySQL.</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowNewExam((v) => !v)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Exam</span>
            </button>
            <button
              type="button"
              onClick={() => activeExam && loadCoverage(activeExam.id)}
              disabled={loadingCoverage}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingCoverage ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            {presets.length > 1 && (
              <button
                type="button"
                onClick={handleDeleteExam}
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 inline-flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Exam</span>
              </button>
            )}
          </div>
        </div>

        {/* Exam Tabs */}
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

        {showNewExam && (
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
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
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Short Description</label>
              <input
                type="text"
                value={newExamDesc}
                onChange={(e) => setNewExamDesc(e.target.value)}
                placeholder="e.g. 4-Unit Library Science Syllabus"
                className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleAddExam}
                className="px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold cursor-pointer"
              >
                Create &amp; Save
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

        {notice && (
          <div
            className={`px-3.5 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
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

        {/* 5 Crisp Live Coverage Metrics */}
        {coverage && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-[10px] font-bold uppercase text-slate-500">Tagged Bank Qs</div>
              <div className="text-base font-bold font-mono text-slate-900">{coverage.summary.totalTaggedQuestions.toLocaleString()}</div>
            </div>
            <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200">
              <div className="text-[10px] font-bold uppercase text-emerald-700">Mapped Qs ({mappedPct}%)</div>
              <div className="text-base font-bold font-mono text-emerald-900">{coverage.summary.mappedQuestions.toLocaleString()}</div>
            </div>
            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200">
              <div className="text-[10px] font-bold uppercase text-amber-700">Unmapped Qs</div>
              <div className="text-base font-bold font-mono text-amber-900">{coverage.summary.unmappedQuestions.toLocaleString()}</div>
            </div>
            <div className="p-2.5 rounded-lg bg-blue-50 border border-blue-200">
              <div className="text-[10px] font-bold uppercase text-blue-700">Mapped Subtopics</div>
              <div className="text-base font-bold font-mono text-blue-900">
                {(coverage.summary.mappedSubtopicsCount ?? 0).toLocaleString()} / {coverage.summary.totalUniqueSubtopics.toLocaleString()}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200">
              <div className="text-[10px] font-bold uppercase text-rose-700">Unmapped Subtopics</div>
              <div className="text-base font-bold font-mono text-rose-900">{coverage.summary.unmappedSubtopicsCount.toLocaleString()}</div>
            </div>
          </div>
        )}
      </div>

      {/* Side-by-Side Workspace (Zero Up-Down Scrolling!) */}
      {activeExam && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* LEFT PANEL: Syllabus Units List (Click any unit to target it) */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 space-y-2.5 lg:sticky lg:top-20">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  1. Pick Target Unit ({activeExam.units.length})
                </h3>
                <p className="text-[11px] text-slate-500">Click a unit to assign tags to it or inspect its tags</p>
              </div>
              <button
                type="button"
                onClick={handleAddUnit}
                disabled={saving}
                className="px-2 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Plus className="w-3 h-3" />
                <span>Unit</span>
              </button>
            </div>

            <div className="space-y-1.5 max-h-[65vh] overflow-y-auto pr-0.5">
              {activeExam.units.map((u) => {
                const cov = coverage?.perUnit.find((c) => c.unitId === u.id);
                const qCnt = cov?.questionCount || 0;
                const isSel = activeUnit?.id === u.id;
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => setSelectedUnitId(u.id)}
                    className={`w-full text-left p-2.5 rounded-lg border transition-colors cursor-pointer space-y-1 ${
                      isSel
                        ? 'bg-blue-50 border-blue-400 ring-1 ring-blue-300'
                        : 'bg-slate-50/70 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <span className={`font-mono text-[10.5px] font-bold mr-1.5 ${isSel ? 'text-blue-700' : 'text-slate-600'}`}>
                          {u.code}
                        </span>
                        <span className="font-semibold text-slate-900 leading-snug">{u.title}</span>
                      </div>
                      <span className="font-mono text-[11px] font-bold text-slate-700 shrink-0">{qCnt} Qs</span>
                    </div>
                    <div className="w-full h-1 bg-slate-200 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${isSel ? 'bg-blue-600' : 'bg-emerald-600'}`}
                        style={{ width: `${Math.min(100, Math.round((qCnt / maxUnitQs) * 100))}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[10.5px] text-slate-500">
                      <span>{(u.tags || []).length} exact tags · {u.keywords.length} keywords</span>
                      <span>{cov?.matchedTagsCount || 0} active matches</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* RIGHT PANEL: 3 Clean Focused Tabs */}
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setRightTab('mapper')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    rightTab === 'mapper' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  2. Map / Unmap Subtopics
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab('unit_edit')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    rightTab === 'unit_edit' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  Edit {activeUnit?.code || 'Unit'} ({(activeUnit?.tags || []).length} tags)
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab('ai_mapper')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                    rightTab === 'ai_mapper' ? 'bg-blue-700 text-white' : 'bg-blue-50 text-blue-800 hover:bg-blue-100'
                  }`}
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>AI Auto-Mapper &amp; Live Log</span>
                </button>
              </div>
              {saving && <span className="text-[11px] font-semibold text-blue-700">Saving to MySQL...</span>}
            </div>

            {/* ============================================================
                TAB 1: FAST VISUAL SUBTOPIC MAPPER & UNMAPPER
               ============================================================ */}
            {rightTab === 'mapper' && coverage && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {([
                      { id: 'unmapped', label: `Unmapped (${coverage.unmappedSubtopics.length})` },
                      { id: 'mapped', label: `Mapped (${(coverage.mappedSubtopics || []).length})` },
                      { id: 'all', label: `All (${coverage.allBankSubtopics.length})` },
                      { id: 'major', label: `Major Subjects (${(coverage.majorSubjects || []).length})` },
                    ] as const).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => { setExplorerFilter(t.id); setPage(1); setSelectedTags([]); }}
                        className={`px-2.5 py-1 rounded-md text-[11.5px] font-semibold cursor-pointer ${
                          explorerFilter === t.id
                            ? 'bg-blue-700 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchText}
                      onChange={(e) => { setSearchText(e.target.value); setPage(1); }}
                      placeholder="Filter subtopics..."
                      className="pl-8 pr-3 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs w-48"
                    />
                  </div>
                </div>

                {/* Active Target Unit + Bulk Action Bar */}
                {activeUnit && (
                  <div className="p-2.5 rounded-lg bg-blue-50/70 border border-blue-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="text-blue-950">
                      <span className="font-semibold">Active Target:</span>{' '}
                      <strong className="font-mono">{activeUnit.code}</strong> — {activeUnit.title}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSelectedTags((prev) => Array.from(new Set([...prev, ...pagedItems.map((x) => x.tag)])))}
                        className="px-2 py-1 rounded bg-white border border-blue-200 text-[11px] font-semibold text-blue-800 cursor-pointer"
                      >
                        Select Page
                      </button>
                      {selectedTags.length > 0 && (
                        <>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => assignTagsToUnitAutoSave(activeUnit.id, selectedTags)}
                            className="px-3 py-1 rounded bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            Assign {selectedTags.length} to {activeUnit.code} (Auto-Save)
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedTags([])}
                            className="px-2 py-1 rounded text-[11px] font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                          >
                            Clear
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* Clean 2-Column Tag Rows with Current Mapped Badges + 1-Click Assign/Unmap */}
                {pagedItems.length === 0 ? (
                  <p className="text-xs text-slate-500 py-8 text-center">No subtopics match this filter.</p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {pagedItems.map((item) => {
                      const checked = selectedTags.includes(item.tag);
                      const alreadyInActive = activeUnit
                        ? item.units.some((u) => u.unitId === activeUnit.id)
                        : false;
                      return (
                        <div
                          key={item.tag}
                          className={`px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs ${
                            checked ? 'bg-blue-50/50' : 'bg-white hover:bg-slate-50/70'
                          }`}
                        >
                          <label className="flex items-center gap-2.5 min-w-0 cursor-pointer flex-1">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedTags((prev) =>
                                  prev.includes(item.tag) ? prev.filter((t) => t !== item.tag) : [...prev, item.tag]
                                )
                              }
                              className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 shrink-0"
                            />
                            <span className="font-semibold text-slate-900 truncate" title={item.tag}>{item.tag}</span>
                            <span className="font-mono text-[10.5px] text-slate-500 shrink-0">{item.count} Qs</span>
                          </label>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            {item.units.length === 0 ? (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-semibold text-slate-500">
                                Unmapped
                              </span>
                            ) : (
                              item.units.map((u) => (
                                <span
                                  key={u.unitId}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10.5px] font-semibold text-emerald-800"
                                  title={`Mapped to ${u.code}: ${u.title}. Click × to unmap (safe, never deletes questions).`}
                                >
                                  {u.code}
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => unmapTagFromUnitAutoSave(u.unitId, item.tag)}
                                    className="text-emerald-700 hover:text-rose-700 cursor-pointer"
                                    aria-label={`Unmap ${item.tag} from ${u.code}`}
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </span>
                              ))
                            )}

                            {activeUnit && !alreadyInActive && (
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => assignTagsToUnitAutoSave(activeUnit.id, [item.tag])}
                                className="px-2 py-0.5 rounded bg-blue-50 hover:bg-blue-100 border border-blue-200 text-[10.5px] font-bold text-blue-700 cursor-pointer disabled:opacity-40"
                              >
                                + {activeUnit.code}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {totalPages > 1 && (
                  <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
                    <span>
                      Showing {(page - 1) * PER_PAGE + 1}–{Math.min(page * PER_PAGE, explorerItems.length)} of {explorerItems.length}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={page <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        className="px-2.5 py-1 rounded border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
                      >
                        Prev
                      </button>
                      <span className="font-mono text-[11px] px-1">{page} / {totalPages}</span>
                      <button
                        type="button"
                        disabled={page >= totalPages}
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                        className="px-2.5 py-1 rounded border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ============================================================
                TAB 2: EDIT SELECTED UNIT (CODE, TITLE, MAPPED TAGS & KEYWORDS)
               ============================================================ */}
            {rightTab === 'unit_edit' && activeUnit && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-end gap-2.5">
                  <div className="w-28">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Unit Code</label>
                    <input
                      type="text"
                      value={activeUnit.code}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPresets((prev) =>
                          prev.map((p) =>
                            p.id === activeExam.id
                              ? { ...p, units: p.units.map((u) => (u.id === activeUnit.id ? { ...u, code: val } : u)) }
                              : p
                          )
                        );
                        setUnitDirty(true);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-mono font-bold text-blue-700"
                    />
                  </div>
                  <div className="flex-1 min-w-[200px]">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Unit Title</label>
                    <input
                      type="text"
                      value={activeUnit.title}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPresets((prev) =>
                          prev.map((p) =>
                            p.id === activeExam.id
                              ? { ...p, units: p.units.map((u) => (u.id === activeUnit.id ? { ...u, title: val } : u)) }
                              : p
                          )
                        );
                        setUnitDirty(true);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-900"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={!unitDirty || saving}
                    onClick={() => persistPresets(presets, `Updated ${activeUnit.code} details.`)}
                    className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Title</span>
                  </button>
                  {activeExam.units.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleDeleteUnit(activeUnit.id)}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove Unit</span>
                    </button>
                  )}
                </div>

                {/* Mapped Exact Tags */}
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5 text-blue-600" />
                    <span>Mapped Exact Subtopics ({(activeUnit.tags || []).length})</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-56 overflow-y-auto p-2 rounded-lg bg-slate-50 border border-slate-200">
                    {(activeUnit.tags || []).length === 0 ? (
                      <span className="text-xs text-slate-400">No exact tags mapped yet — add from Tab 1 or AI Auto-Mapper.</span>
                    ) : (
                      (activeUnit.tags || []).map((t) => (
                        <span
                          key={t}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-blue-200 text-[11px] font-medium text-blue-900"
                        >
                          {t}
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => unmapTagFromUnitAutoSave(activeUnit.id, t)}
                            className="text-blue-600 hover:text-rose-700 cursor-pointer"
                            title="Unmap from this unit (safe)"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={newTagInput}
                      onChange={(e) => setNewTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && newTagInput.trim()) {
                          e.preventDefault();
                          assignTagsToUnitAutoSave(activeUnit.id, [newTagInput.trim()]);
                          setNewTagInput('');
                        }
                      }}
                      placeholder="Manually add a subtopic tag..."
                      className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs flex-1 max-w-xs"
                    />
                    <button
                      type="button"
                      disabled={!newTagInput.trim() || saving}
                      onClick={() => {
                        if (newTagInput.trim()) {
                          assignTagsToUnitAutoSave(activeUnit.id, [newTagInput.trim()]);
                          setNewTagInput('');
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
                    >
                      Add &amp; Save
                    </button>
                  </div>
                </div>

                {/* Fallback Keywords */}
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <div className="text-xs font-bold text-slate-700">
                    Auto-Match Keywords ({activeUnit.keywords.length})
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Any future subtopic containing these words will automatically map to {activeUnit.code}.
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {activeUnit.keywords.map((kw) => (
                      <span
                        key={kw}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-mono text-slate-700"
                      >
                        {kw}
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => {
                            const nextPresets = presets.map((p) =>
                              p.id === activeExam.id
                                ? {
                                    ...p,
                                    units: p.units.map((u) =>
                                      u.id === activeUnit.id ? { ...u, keywords: u.keywords.filter((k) => k !== kw) } : u
                                    ),
                                  }
                                : p
                            );
                            persistPresets(nextPresets, `Removed keyword "${kw}" from ${activeUnit.code}.`);
                          }}
                          className="text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={newKwInput}
                      onChange={(e) => setNewKwInput(e.target.value)}
                      placeholder="Add keyword (e.g. marc, koha)..."
                      className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-mono flex-1 max-w-xs"
                    />
                    <button
                      type="button"
                      disabled={newKwInput.trim().length < 2 || saving}
                      onClick={() => {
                        const clean = newKwInput.trim().toLowerCase();
                        if (clean.length < 2) return;
                        const nextPresets = presets.map((p) =>
                          p.id === activeExam.id
                            ? {
                                ...p,
                                units: p.units.map((u) =>
                                  u.id === activeUnit.id && !u.keywords.includes(clean)
                                    ? { ...u, keywords: [...u.keywords, clean] }
                                    : u
                                ),
                              }
                            : p
                        );
                        setNewKwInput('');
                        persistPresets(nextPresets, `Added keyword "${clean}" to ${activeUnit.code}.`);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
                    >
                      Add Keyword
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ============================================================
                TAB 3: AI AUTO-MAPPER + LIVE PROGRESS BAR + REAL-TIME LOG
               ============================================================ */}
            {rightTab === 'ai_mapper' && (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      AI Subtopic-to-Syllabus Auto-Mapper ({coverage?.summary.unmappedSubtopicsCount ?? 0} Unmapped Left)
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Gemini reads your unmapped subtopics in 100-tag batches and assigns each one to the right unit of <strong>{activeExam.label}</strong>. Every batch auto-saves to MySQL and logs live below.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={aiRunning || (coverage?.summary.unmappedSubtopicsCount || 0) === 0}
                      onClick={handleAiAutoMapAllBatches}
                      className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>{aiRunning ? 'AI Mapping Running...' : 'Auto-Map ALL Unmapped (100/Batch + Auto-Save)'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={aiRunning || (coverage?.summary.unmappedSubtopicsCount || 0) === 0}
                      onClick={handleAiPreviewBatch}
                      className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer disabled:opacity-50"
                    >
                      Preview Next 100 Only (Manual Confirm)
                    </button>
                    {aiRunning && (
                      <button
                        type="button"
                        onClick={() => { stopAiRef.current = true; pushAiLog('batch', 'Stop requested — finishing active batch safely...'); }}
                        className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Square className="w-3 h-3 fill-current" />
                        <span>Stop</span>
                      </button>
                    )}
                  </div>

                  {/* Live Batch Progress Bar */}
                  {aiBatchStats && (
                    <div className="space-y-1.5 pt-2 border-t border-slate-200">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                        <span className="font-bold text-slate-800">
                          Batch #{aiBatchStats.batchNum} · {aiBatchStats.processed} / {aiBatchStats.totalTarget} processed
                        </span>
                        <span className="text-emerald-700 font-bold">
                          Mapped: {aiBatchStats.mappedCount} · Skipped: {aiBatchStats.skippedCount}
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-blue-600 transition-all duration-300"
                          style={{
                            width: `${Math.min(100, Math.round((aiBatchStats.processed / Math.max(1, aiBatchStats.totalTarget)) * 100))}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Optional Preview Review Drawer */}
                {aiPreview && (
                  <div className="rounded-xl bg-blue-50/70 border border-blue-200 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-bold text-blue-950">
                          AI Preview ({aiPreview.processedCount} subtopics checked)
                        </h4>
                        <p className="text-[11px] text-blue-800">Remove any tag you disagree with, then click Apply &amp; Save.</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleApplyPreview}
                          disabled={saving}
                          className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
                        >
                          Apply &amp; Save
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
                    <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                      {aiPreview.suggestions.map((s) => (
                        <div key={s.unitId} className="p-2.5 rounded-lg bg-white border border-blue-200/80 space-y-1">
                          <div className="text-xs font-bold text-slate-900">
                            <span className="font-mono text-blue-700 mr-1.5">{s.code}</span>
                            {s.title}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {s.addTags.map((tag) => (
                              <span key={tag} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[11px] font-medium text-emerald-900">
                                + {tag}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setAiPreview((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            suggestions: prev.suggestions
                                              .map((x) => (x.unitId === s.unitId ? { ...x, addTags: x.addTags.filter((t) => t !== tag) } : x))
                                              .filter((x) => x.addTags.length > 0),
                                          }
                                        : null
                                    )
                                  }
                                  className="text-emerald-700 hover:text-rose-700 cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Live AI Mapping Activity Log */}
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800 inline-flex items-center gap-1.5">
                      <Activity className="w-3.5 h-3.5 text-blue-600" />
                      <span>Live AI Mapping Log ({aiLogs.length})</span>
                    </span>
                    {aiLogs.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setAiLogs([])}
                        className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                      >
                        Clear Log
                      </button>
                    )}
                  </div>
                  <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 bg-white font-mono text-[11px]">
                    {aiLogs.length === 0 ? (
                      <div className="p-4 text-center text-slate-400 font-sans text-xs">
                        Run AI Auto-Mapper above to watch every mapped &amp; skipped subtopic in real time.
                      </div>
                    ) : (
                      aiLogs.map((entry) => (
                        <div key={entry.id} className="px-3.5 py-1.5 flex items-start gap-2">
                          <span className="text-slate-400 shrink-0">{entry.time}</span>
                          <span
                            className={
                              entry.kind === 'mapped'
                                ? 'text-emerald-800'
                                : entry.kind === 'error'
                                  ? 'text-rose-700 font-bold'
                                  : entry.kind === 'batch'
                                    ? 'text-blue-800 font-bold'
                                    : 'text-slate-500'
                            }
                          >
                            {entry.kind === 'mapped' ? '✓ ' : entry.kind === 'skipped' ? '· ' : entry.kind === 'error' ? '! ' : '▸ '}
                            {entry.text}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
