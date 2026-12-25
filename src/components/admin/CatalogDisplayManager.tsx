import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Radio, Clock, FolderOpen, Save, RotateCcw, CheckCircle2, AlertCircle, SlidersHorizontal, ArrowUp, ArrowDown } from 'lucide-react';
import type { Quiz } from '../../types/quiz';
import {
  type CatalogDisplaySettings,
  DEFAULT_CATALOG_DISPLAY_SETTINGS,
  normalizeCatalogDisplaySettings,
} from '../../types/catalogSettings';
import { parseISTDateMs } from '../../utils/countdown';

interface CatalogDisplayManagerProps {
  quizzes: Quiz[];
  settings: CatalogDisplaySettings;
  onUpdateSettings: (next: CatalogDisplaySettings) => void;
}

export const CatalogDisplayManager: React.FC<CatalogDisplayManagerProps> = ({
  quizzes,
  settings,
  onUpdateSettings,
}) => {
  const [form, setForm] = useState<CatalogDisplaySettings>(settings);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const onUpdateRef = useRef(onUpdateSettings);
  onUpdateRef.current = onUpdateSettings;

  // Fetch latest persisted settings from MySQL once on mount (never overwrite user edits on re-render)
  useEffect(() => {
    let active = true;
    fetch('/api/catalog-display-settings', { credentials: 'include', cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        const normalized = normalizeCatalogDisplaySettings(data);
        setForm(normalized);
        onUpdateRef.current(normalized);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const liveStats = useMemo(() => {
    const now = Date.now();
    const published = quizzes.filter((q) => q.isPublished);
    const upcomingMs = Math.max(1, form.upcomingHoursWindow) * 60 * 60 * 1000;
    const recentMs = Math.max(1, form.recentDaysWindow) * 24 * 60 * 60 * 1000;
    const folderNewMs = Math.max(1, form.folderNewHours) * 60 * 60 * 1000;

    let liveOrUpcomingCount = 0;
    let recentCount = 0;
    let folderNewCount = 0;

    for (const q of published) {
      if ((q.quizType === 'live_contest' || q.quizType === 'scheduled_unlock') && q.scheduledStartDateTime) {
        const sMs = parseISTDateMs(q.scheduledStartDateTime);
        const eMs = q.scheduledEndDateTime ? parseISTDateMs(q.scheduledEndDateTime) : 0;
        const isLive = q.quizType === 'live_contest' && !isNaN(sMs) && now >= sMs && (!eMs || isNaN(eMs) || now < eMs);
        const isUpcoming = !isNaN(sMs) && sMs > now && sMs - now <= upcomingMs;
        if (isLive || isUpcoming) liveOrUpcomingCount++;
      }

      const refMs = q.publishAt
        ? parseISTDateMs(q.publishAt)
        : (q.createdAt ? new Date(q.createdAt).getTime() : 0);
      if (!isNaN(refMs) && refMs > 0 && now >= refMs) {
        if (now - refMs <= recentMs) recentCount++;
        if (now - refMs <= folderNewMs) folderNewCount++;
      }
    }

    return {
      liveOrUpcomingCount,
      recentShownCount: Math.min(form.recentMaxItems, recentCount),
      recentTotalCount: recentCount,
      folderNewCount,
    };
  }, [quizzes, form]);

  const handleSave = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const payload = normalizeCatalogDisplaySettings(form);
      const res = await fetch('/api/admin/catalog-display-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatusMsg({ type: 'error', text: data.error || 'Failed to save catalog display settings.' });
        return;
      }
      const saved = normalizeCatalogDisplaySettings(data.settings || payload);
      setForm(saved);
      onUpdateSettings(saved);
      setStatusMsg({ type: 'success', text: 'Home Catalog discovery settings saved and applied live.' });
    } catch {
      setStatusMsg({ type: 'error', text: 'Network error while saving settings.' });
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = () => {
    setForm({ ...DEFAULT_CATALOG_DISPLAY_SETTINGS });
    setStatusMsg(null);
  };

  // Compute all active Home Page folder names ordered by form.folderOrder
  const orderedFolders = useMemo(() => {
    const discovered = new Set<string>();
    for (const q of quizzes) {
      if (!q.isPublished) continue;
      const rawCat = (q.category || '').trim();
      const resolved =
        rawCat && rawCat !== 'General'
          ? rawCat
          : q.quizType === 'live_contest'
          ? 'Live Contest'
          : 'Topic & Practice Tests';
      discovered.add(resolved);
    }
    const base = Array.isArray(form.folderOrder) ? form.folderOrder : [];
    const merged: string[] = [];
    for (const name of base) {
      if (discovered.has(name) && !merged.includes(name)) merged.push(name);
    }
    for (const name of Array.from(discovered).sort((a, b) => a.localeCompare(b))) {
      if (!merged.includes(name)) merged.push(name);
    }
    return merged;
  }, [quizzes, form.folderOrder]);

  const moveFolder = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= orderedFolders.length) return;
    const next = [...orderedFolders];
    const [item] = next.splice(index, 1);
    next.splice(nextIdx, 0, item);
    setForm((p) => ({ ...p, folderOrder: next }));
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 sm:p-5 rounded-xl border border-slate-200">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-indigo-600" />
            <h2 className="text-base font-bold text-slate-900">Home Catalog Discovery &amp; Spotlight Controls</h2>
          </div>
          <p className="text-xs text-slate-500">
            Configure how Live Contests, Recently Added Tests, and Folder NEW/LIVE badges appear on the main Home page above category folders.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleResetDefaults}
            disabled={saving}
            className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Defaults</span>
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save Settings'}</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div
          className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            statusMsg.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {statusMsg.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* 1. Live & Upcoming Contests Spotlight */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Radio className="w-4 h-4 text-rose-600" />
              <h3 className="text-sm font-bold text-slate-900">Live &amp; Upcoming Contests Strip</h3>
              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[10px] font-semibold">
                {liveStats.liveOrUpcomingCount} matching now
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Automatically highlights active live contests and upcoming scheduled tests right above category folders. Hidden automatically when none match.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={form.showLiveContestsStrip}
              onChange={(e) => setForm((p) => ({ ...p, showLiveContestsStrip: e.target.checked }))}
              className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span className="text-xs font-semibold text-slate-700">
              {form.showLiveContestsStrip ? 'Enabled' : 'Hidden'}
            </span>
          </label>
        </div>

        <div className={`grid grid-cols-1 sm:grid-cols-2 gap-4 ${!form.showLiveContestsStrip ? 'opacity-50 pointer-events-none' : ''}`}>
          <div className="space-y-1">
            <label className="block text-xs font-semibold text-slate-700">Section Heading</label>
            <input
              type="text"
              value={form.liveContestsHeading}
              onChange={(e) => setForm((p) => ({ ...p, liveContestsHeading: e.target.value }))}
              maxLength={64}
              placeholder="Live & Upcoming Contests"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-slate-700">Upcoming Lookahead Window (Hours)</label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                max={720}
                value={form.upcomingHoursWindow}
                onChange={(e) => setForm((p) => ({ ...p, upcomingHoursWindow: Number(e.target.value) || 48 }))}
                className="w-24 px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono text-slate-900 focus:outline-none focus:border-indigo-500"
              />
              <div className="flex flex-wrap gap-1">
                {[24, 48, 72, 168].map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, upcomingHoursWindow: h }))}
                    className={`px-2 py-1 rounded text-[11px] font-mono border cursor-pointer ${
                      form.upcomingHoursWindow === h
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {h === 168 ? '7d' : `${h}h`}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Recently Added Tests Strip */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-emerald-600" />
              <h3 className="text-sm font-bold text-slate-900">Recently Added Tests Strip</h3>
              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[10px] font-semibold">
                Showing {liveStats.recentShownCount} of {liveStats.recentTotalCount}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Displays newly published quizzes directly on the Home page so visitors see new papers immediately without opening folders.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={form.showRecentQuizzesStrip}
              onChange={(e) => setForm((p) => ({ ...p, showRecentQuizzesStrip: e.target.checked }))}
              className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span className="text-xs font-semibold text-slate-700">
              {form.showRecentQuizzesStrip ? 'Enabled' : 'Hidden'}
            </span>
          </label>
        </div>

        <div className={`grid grid-cols-1 sm:grid-cols-3 gap-4 ${!form.showRecentQuizzesStrip ? 'opacity-50 pointer-events-none' : ''}`}>
          <div className="space-y-1">
            <label className="block text-xs font-semibold text-slate-700">Section Heading</label>
            <input
              type="text"
              value={form.recentQuizzesHeading}
              onChange={(e) => setForm((p) => ({ ...p, recentQuizzesHeading: e.target.value }))}
              maxLength={64}
              placeholder="Recently Added Tests"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-slate-700">Recent Window (Days)</label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                max={90}
                value={form.recentDaysWindow}
                onChange={(e) => setForm((p) => ({ ...p, recentDaysWindow: Number(e.target.value) || 7 }))}
                className="w-20 px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono text-slate-900 focus:outline-none focus:border-indigo-500"
              />
              <div className="flex flex-wrap gap-1">
                {[3, 7, 14, 30].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, recentDaysWindow: d }))}
                    className={`px-2 py-1 rounded text-[11px] font-mono border cursor-pointer ${
                      form.recentDaysWindow === d
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {d}d
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-slate-700">Max Cards Shown</label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={2}
                max={12}
                value={form.recentMaxItems}
                onChange={(e) => setForm((p) => ({ ...p, recentMaxItems: Number(e.target.value) || 6 }))}
                className="w-20 px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono text-slate-900 focus:outline-none focus:border-indigo-500"
              />
              <div className="flex flex-wrap gap-1">
                {[3, 4, 6, 9].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, recentMaxItems: n }))}
                    className={`px-2 py-1 rounded text-[11px] font-mono border cursor-pointer ${
                      form.recentMaxItems === n
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Category Folder Badges */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <FolderOpen className="w-4 h-4 text-indigo-600" />
          <h3 className="text-sm font-bold text-slate-900">Category Folder Card Badges</h3>
          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[10px] font-semibold">
            {liveStats.folderNewCount} papers marked new
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 bg-slate-50/50 cursor-pointer">
            <input
              type="checkbox"
              checked={form.showFolderLiveBadge}
              onChange={(e) => setForm((p) => ({ ...p, showFolderLiveBadge: e.target.checked }))}
              className="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <div className="space-y-0.5">
              <span className="block text-xs font-bold text-slate-800">Show LIVE Badge on Folders</span>
              <span className="block text-[11px] text-slate-500">
                Displays a subtle Live pill when a folder contains an active contest.
              </span>
            </div>
          </label>

          <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 bg-slate-50/50 cursor-pointer">
            <input
              type="checkbox"
              checked={form.showFolderNewBadge}
              onChange={(e) => setForm((p) => ({ ...p, showFolderNewBadge: e.target.checked }))}
              className="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <div className="space-y-0.5">
              <span className="block text-xs font-bold text-slate-800">Show NEW Count Badge</span>
              <span className="block text-[11px] text-slate-500">
                Displays how many new papers were added inside each folder recently.
              </span>
            </div>
          </label>

          <div className={`space-y-1.5 ${!form.showFolderNewBadge ? 'opacity-50 pointer-events-none' : ''}`}>
            <label className="block text-xs font-semibold text-slate-700">Folder NEW Badge Duration (Hours)</label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                max={720}
                value={form.folderNewHours}
                onChange={(e) => setForm((p) => ({ ...p, folderNewHours: Number(e.target.value) || 72 }))}
                className="w-20 px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono text-slate-900 focus:outline-none focus:border-indigo-500"
              />
              <div className="flex flex-wrap gap-1">
                {[24, 48, 72, 168].map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, folderNewHours: h }))}
                    className={`px-2 py-1 rounded text-[11px] font-mono border cursor-pointer ${
                      form.folderNewHours === h
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {h === 168 ? '7d' : `${h}h`}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* 4. Home Page Folder Display Order (MySQL Persisted) */}
        <div className="pt-4 border-t border-slate-100 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="block text-xs font-bold text-slate-900">Home Page Folder Display Order</span>
              <span className="block text-[11px] text-slate-500">
                Use ↑ / ↓ to arrange the exact order of quiz folders on the Home page, then click Save Changes.
              </span>
            </div>
            <span className="text-[11px] font-mono text-slate-500">{orderedFolders.length} folders</span>
          </div>

          {orderedFolders.length === 0 ? (
            <p className="text-xs text-slate-400">Publish at least one quiz to arrange folders.</p>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden bg-white">
              {orderedFolders.map((folderName, idx) => {
                const count = quizzes.filter((q) => {
                  if (!q.isPublished) return false;
                  const rawCat = (q.category || '').trim();
                  const resolved = rawCat && rawCat !== 'General' ? rawCat : q.quizType === 'live_contest' ? 'Live Contest' : 'Topic & Practice Tests';
                  return resolved === folderName;
                }).length;
                return (
                  <div key={folderName} className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50/70">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-6 h-6 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-mono font-bold text-slate-700 flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <span className="text-xs font-bold text-slate-900 truncate">{folderName}</span>
                      <span className="text-[11px] font-mono text-slate-500 shrink-0">({count} papers)</span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveFolder(idx, -1)}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 disabled:opacity-30 cursor-pointer"
                        title="Move Up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === orderedFolders.length - 1}
                        onClick={() => moveFolder(idx, 1)}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 disabled:opacity-30 cursor-pointer"
                        title="Move Down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
