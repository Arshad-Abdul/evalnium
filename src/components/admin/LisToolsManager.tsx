import React, { useEffect, useState } from 'react';
import {
  Wrench,
  Save,
  RefreshCw,
  Plus,
  Trash2,
  Calculator,
  Clock,
  BookMarked,
  Activity,
} from 'lucide-react';
import type { ChronoCategory, ChronoMilestone } from '../../data/lisChronoData';
import { confirmDialog, toast } from '../../utils/feedback';

interface ToolsConfig {
  enabled: boolean;
  enableExperienceCalculator: boolean;
  enableChronoAtlas: boolean;
  enableMarcDdcFinder: boolean;
  enableUgcNetCutoff: boolean;
  noticeBanner: string;
  customMilestones: ChronoMilestone[];
}

interface ToolStatsMap {
  totalAll: number;
  total7d: number;
  byTool: Record<string, { total: number; last7d: number; quizAttempts: number; utilityActions: number }>;
}

interface ToolEventRow {
  id: number;
  tool_id: string;
  action_type: string;
  meta_summary: string | null;
  user_email: string | null;
  created_at: string;
}

export const LisToolsManager: React.FC = () => {
  const [config, setConfig] = useState<ToolsConfig>({
    enabled: true,
    enableExperienceCalculator: true,
    enableChronoAtlas: true,
    enableMarcDdcFinder: true,
    enableUgcNetCutoff: true,
    noticeBanner: '',
    customMilestones: [],
  });
  const [stats, setStats] = useState<ToolStatsMap>({ totalAll: 0, total7d: 0, byTool: {} });
  const [recentEvents, setRecentEvents] = useState<ToolEventRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Add custom Chrono Atlas milestone draft
  const [newYear, setNewYear] = useState<string>('2026');
  const [newTitle, setNewTitle] = useState<string>('');
  const [newCategory, setNewCategory] = useState<ChronoCategory>('ranganathan');
  const [newRegion, setNewRegion] = useState<'India' | 'Global'>('India');
  const [newKeyFigure, setNewKeyFigure] = useState<string>('');
  const [newExamNote, setNewExamNote] = useState<string>('');

  const loadOverview = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/tools/overview', { credentials: 'include' });
      const data = await res.json();
      if (data.success) {
        if (data.config) setConfig(data.config);
        if (data.stats) setStats(data.stats);
        setRecentEvents(data.recentEvents || []);
      }
    } catch {
      toast.error('Failed to load LIS Tools telemetry.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, []);

  const persistConfig = async (nextConfig: ToolsConfig, msg = 'LIS Tools settings saved.') => {
    setSaving(true);
    try {
      const res = await fetch('/api/admin/tools/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(nextConfig),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not save settings.');
      setConfig(data.config);
      toast.success(msg);
    } catch (err: any) {
      toast.error(err.message || 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newYear.trim()) {
      toast.warning('Year and Title are required.');
      return;
    }
    const item: ChronoMilestone = {
      id: `custom_${Date.now()}`,
      year: Math.max(1500, Math.min(2100, parseInt(newYear, 10) || 2026)),
      title: newTitle.trim(),
      category: newCategory,
      region: newRegion,
      keyFigure: newKeyFigure.trim() || undefined,
      examNote: newExamNote.trim(),
    };
    const next = { ...config, customMilestones: [item, ...(config.customMilestones || [])] };
    await persistConfig(next, `Added "${item.title}" (${item.year}) to LIS Chrono Atlas.`);
    setNewTitle('');
    setNewKeyFigure('');
    setNewExamNote('');
  };

  const handleRemoveMilestone = async (id: string, title: string) => {
    const ok = await confirmDialog({
      title: 'Delete Custom Milestone',
      message: `Remove "${title}" from LIS Chrono Atlas?`,
      confirmText: 'Remove',
      variant: 'danger',
    });
    if (!ok) return;
    const next = {
      ...config,
      customMilestones: (config.customMilestones || []).filter((m) => m.id !== id),
    };
    await persistConfig(next, 'Custom milestone removed.');
  };

  const expStats = stats.byTool['experience-calculator'] || { total: 0, last7d: 0, quizAttempts: 0, utilityActions: 0 };
  const chronoStats = stats.byTool['chrono-atlas'] || { total: 0, last7d: 0, quizAttempts: 0, utilityActions: 0 };
  const marcStats = stats.byTool['marc-ddc-finder'] || { total: 0, last7d: 0, quizAttempts: 0, utilityActions: 0 };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5 text-blue-700 text-xs font-bold uppercase tracking-wider mb-1">
            <Wrench className="w-3.5 h-3.5" />
            <span>LIS Free Tools Hub (/tools)</span>
          </div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">Tools Controls, Chrono Atlas &amp; Usage Telemetry</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Toggle individual LIS utilities, publish custom Chrono Atlas milestones, and monitor real tool usage.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadOverview}
            className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-700' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => persistConfig(config)}
            disabled={saving}
            className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save Settings'}</span>
          </button>
        </div>
      </div>

      {/* Usage KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Total Tool Events</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{stats.totalAll}</div>
          <div className="text-xs text-blue-700 font-semibold mt-0.5">{stats.total7d} in last 7 days</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
            <Calculator className="w-3.5 h-3.5 text-blue-700" />
            <span>Experience &amp; Age Calc</span>
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{expStats.total}</div>
          <div className="text-xs text-slate-500 mt-0.5">{expStats.last7d} (7d) · {expStats.utilityActions} copies/prints</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
            <Clock className="w-3.5 h-3.5 text-blue-700" />
            <span>LIS Chrono Atlas</span>
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{chronoStats.total}</div>
          <div className="text-xs text-slate-500 mt-0.5">{chronoStats.last7d} (7d) · {chronoStats.quizAttempts} flash-quiz runs</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
            <BookMarked className="w-3.5 h-3.5 text-blue-700" />
            <span>MARC 21 &amp; DDC Finder</span>
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{marcStats.total}</div>
          <div className="text-xs text-slate-500 mt-0.5">{marcStats.last7d} (7d) · {marcStats.utilityActions} tag copies</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Master & Per-Tool Switches */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3.5">
          <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2.5">Feature Controls</h3>
          {[
            { key: 'enabled' as const, label: 'Enable LIS Tools Hub (/tools)', desc: 'Master switch for the public Tools Hub page.' },
            { key: 'enableExperienceCalculator' as const, label: 'Experience & Age-Relaxation Calculator', desc: '7th CPC pay-level experience & DoPT age eligibility checker.' },
            { key: 'enableChronoAtlas' as const, label: 'LIS Chrono Atlas & 19 Acts Table', desc: 'Timeline, Indian Public Library Acts cess table & flash-quiz.' },
            { key: 'enableMarcDdcFinder' as const, label: 'MARC 21, DDC 23 & Colon PMEST Finder', desc: 'Searchable cataloguing & classification quick reference.' },
            { key: 'enableUgcNetCutoff' as const, label: 'UGC NET LIS (Code 59) Cutoff Reference Table', desc: 'Historical JRF & Assistant Professor category-wise cutoff trends & score comparator.' },
          ].map((sw) => (
            <label key={sw.key} className="flex items-start justify-between gap-3 p-3 rounded-lg border border-slate-200 bg-slate-50/60 cursor-pointer">
              <div>
                <div className="text-xs font-bold text-slate-900">{sw.label}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">{sw.desc}</div>
              </div>
              <input
                type="checkbox"
                checked={config[sw.key]}
                onChange={(e) => setConfig((prev) => ({ ...prev, [sw.key]: e.target.checked }))}
                className="mt-1 h-4 w-4 accent-blue-700 cursor-pointer shrink-0"
              />
            </label>
          ))}

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Optional Notice Banner on /tools</label>
            <input
              type="text"
              placeholder="e.g. Updated with ONOS 2025 & DoPT norms"
              value={config.noticeBanner}
              onChange={(e) => setConfig((prev) => ({ ...prev, noticeBanner: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900"
            />
          </div>
        </div>

        {/* Right: Add Custom Chrono Atlas Milestone */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="border-b border-slate-100 pb-2.5">
            <h3 className="text-sm font-bold text-slate-900">Add Custom Chrono Atlas Milestone</h3>
            <p className="text-xs text-slate-500">Appends directly to the live /tools/chrono-atlas timeline alongside the curated milestones.</p>
          </div>

          <form onSubmit={handleAddMilestone} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="number"
                placeholder="Year (e.g. 2025)"
                value={newYear}
                onChange={(e) => setNewYear(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono font-bold text-slate-900"
              />
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as ChronoCategory)}
                className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900"
              >
                <option value="acts">Indian Library Acts</option>
                <option value="ranganathan">Ranganathan &amp; Indian LIS</option>
                <option value="classification">Classification Schemes</option>
                <option value="cataloguing">Cataloguing &amp; Metadata</option>
                <option value="associations">Associations &amp; Networks</option>
                <option value="software_ict">ILS, Digital &amp; Metrics</option>
              </select>
              <select
                value={newRegion}
                onChange={(e) => setNewRegion(e.target.value as 'India' | 'Global')}
                className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900"
              >
                <option value="India">India</option>
                <option value="Global">Global</option>
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                placeholder="Milestone Title (e.g. New State Public Libraries Act)"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900"
              />
              <input
                type="text"
                placeholder="Key Figure / Organization (Optional)"
                value={newKeyFigure}
                onChange={(e) => setNewKeyFigure(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900"
              />
            </div>
            <textarea
              rows={2}
              placeholder="High-yield exam note for UGC NET / KVS aspirants..."
              value={newExamNote}
              onChange={(e) => setNewExamNote(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 resize-none"
            />
            <button
              type="submit"
              disabled={saving}
              className="px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Milestone</span>
            </button>
          </form>

          {config.customMilestones && config.customMilestones.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <div className="text-xs font-bold text-slate-600">Admin Custom Milestones ({config.customMilestones.length})</div>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-56 overflow-y-auto">
                {config.customMilestones.map((m) => (
                  <div key={m.id} className="px-3 py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <span className="font-mono font-bold text-blue-700 mr-2">{m.year}</span>
                      <span className="font-semibold text-slate-900">{m.title}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveMilestone(m.id, m.title)}
                      className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Recent Usage Telemetry Log */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-2 text-xs font-bold text-slate-700 uppercase tracking-wider">
          <Activity className="w-3.5 h-3.5 text-blue-700" />
          <span>Recent Tool Activity ({recentEvents.length})</span>
        </div>
        {recentEvents.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">No tool activity logged yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
                  <th className="py-2.5 px-4">Tool</th>
                  <th className="py-2.5 px-4">Action</th>
                  <th className="py-2.5 px-4">User</th>
                  <th className="py-2.5 px-4">Details</th>
                  <th className="py-2.5 px-4">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentEvents.map((ev) => (
                  <tr key={ev.id}>
                    <td className="py-2.5 px-4 font-mono font-semibold text-blue-700">{ev.tool_id}</td>
                    <td className="py-2.5 px-4 font-semibold text-slate-800">{ev.action_type}</td>
                    <td className="py-2.5 px-4 text-slate-600">{ev.user_email || 'Guest Visitor'}</td>
                    <td className="py-2.5 px-4 text-slate-500 font-mono text-[11px]">{ev.meta_summary || '—'}</td>
                    <td className="py-2.5 px-4 text-slate-500 whitespace-nowrap">{new Date(ev.created_at).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
