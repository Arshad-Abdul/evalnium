import React, { useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  X,
  CheckCircle2,
  AlertTriangle,
  Languages,
  FileText,
  ShieldCheck,
  Square,
  Check,
  Tag,
} from 'lucide-react';
import type { ParsedQuestion } from '../../types/quiz';

interface AiBulkQuizAuditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  quizTitle: string;
  topic: string;
  questions: ParsedQuestion[];
  onApplyUpdates: (updater: (prev: ParsedQuestion[]) => ParsedQuestion[]) => void;
}

interface FlaggedMismatch {
  tempId: string;
  qIndex: number;
  questionSnippet: string;
  currentKey: string;
  suggestedKey: string;
  reason: string;
  resolved?: 'applied' | 'dismissed';
}

export const AiBulkQuizAuditorModal: React.FC<AiBulkQuizAuditorModalProps> = ({
  isOpen,
  onClose,
  quizTitle,
  topic,
  questions,
  onApplyUpdates,
}) => {
  const [fillExplanations, setFillExplanations] = useState(true);
  const [fillHindi, setFillHindi] = useState(true);
  const [auditAnswerKeys, setAuditAnswerKeys] = useState(true);
  const [autoTagSubtopics, setAutoTagSubtopics] = useState(true);

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [stats, setStats] = useState({ explanationsFilled: 0, hindiFilled: 0, tagsFilled: 0, mismatchesFound: 0 });
  const [flagged, setFlagged] = useState<FlaggedMismatch[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);
  const abortRef = useRef(false);

  const missingStats = useMemo(() => {
    let missingExp = 0;
    let missingHi = 0;
    let missingTags = 0;
    for (const q of questions) {
      if (!String(q.explanationEnglish || '').trim()) missingExp++;
      if (!String(q.questionHindi || '').trim()) missingHi++;
      if (!String(q.subtopicTags || '').trim()) missingTags++;
    }
    return { missingExp, missingHi, missingTags };
  }, [questions]);

  if (!isOpen) return null;

  const handleStartAudit = async () => {
    if (!fillExplanations && !fillHindi && !auditAnswerKeys && !autoTagSubtopics) {
      setError('Select at least one option to run.');
      return;
    }

    const targets = questions
      .map((q, idx) => ({ q, idx }))
      .filter(({ q }) => {
        if (auditAnswerKeys) return true;
        const needsExp = fillExplanations && !String(q.explanationEnglish || '').trim();
        const needsHi = fillHindi && !String(q.questionHindi || '').trim();
        const needsTags = autoTagSubtopics && !String(q.subtopicTags || '').trim();
        return needsExp || needsHi || needsTags;
      });

    if (targets.length === 0) {
      setCompleted(true);
      setError(null);
      setProgress({ done: 0, total: 0 });
      return;
    }

    abortRef.current = false;
    setRunning(true);
    setCompleted(false);
    setError(null);
    setFlagged([]);
    setStats({ explanationsFilled: 0, hindiFilled: 0, tagsFilled: 0, mismatchesFound: 0 });
    setProgress({ done: 0, total: targets.length });

    const BATCH_SIZE = 6;
    let totalExp = 0;
    let totalHi = 0;
    let totalTags = 0;
    let totalFlags = 0;
    const allFlagged: FlaggedMismatch[] = [];

    try {
      for (let start = 0; start < targets.length; start += BATCH_SIZE) {
        if (abortRef.current) break;
        const slice = targets.slice(start, start + BATCH_SIZE);

        const payload = {
          quizTitle,
          topic,
          fillExplanations,
          fillHindi,
          auditAnswerKeys,
          autoTagSubtopics,
          questions: slice.map(({ q, idx }) => ({
            tempId: String(q.tempId || idx),
            questionEnglish: q.questionEnglish || '',
            questionHindi: q.questionHindi || '',
            options: (q.options || []).map((o) => ({
              id: o.id,
              text: o.text || '',
            })),
            correctOptionId: q.correctOptionId || '',
            explanationEnglish: q.explanationEnglish || '',
          })),
        };

        const res = await fetch('/api/admin/ai-bulk-audit-quiz', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(payload),
        });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json.error || `Batch failed (HTTP ${res.status})`);
        }

        const resultsMap = new Map<string, any>();
        for (const item of Array.isArray(json.results) ? json.results : []) {
          if (item && item.tempId) resultsMap.set(String(item.tempId), item);
        }

        // Apply non-destructive explanation + Hindi fills immediately
        onApplyUpdates((prev) =>
          prev.map((q, idx) => {
            const key = String(q.tempId || idx);
            const r = resultsMap.get(key);
            if (!r) return q;
            let changed = false;
            const nextQ: ParsedQuestion = { ...q };

            if (fillExplanations && !String(q.explanationEnglish || '').trim() && String(r.explanationEnglish || '').trim()) {
              nextQ.explanationEnglish = String(r.explanationEnglish).trim();
              totalExp++;
              changed = true;
            }

            if (fillHindi && !String(q.questionHindi || '').trim() && String(r.questionHindi || '').trim()) {
              nextQ.questionHindi = String(r.questionHindi).trim();
              totalHi++;
              changed = true;
            }

            if (autoTagSubtopics && !String(q.subtopicTags || '').trim() && String(r.subtopicTags || '').trim()) {
              nextQ.subtopicTags = String(r.subtopicTags).trim().slice(0, 500);
              totalTags++;
              changed = true;
            }

            return changed ? nextQ : q;
          })
        );

        // Collect flagged answer-key mismatches for explicit Admin review
        if (auditAnswerKeys) {
          for (const { q, idx } of slice) {
            const key = String(q.tempId || idx);
            const r = resultsMap.get(key);
            const audit = r?.answerKeyAudit;
            if (audit && audit.hasMismatch && audit.suggestedOptionId) {
              const suggested = String(audit.suggestedOptionId).trim().toUpperCase();
              const current = String(q.correctOptionId || '').trim().toUpperCase();
              if (suggested && suggested !== current) {
                totalFlags++;
                allFlagged.push({
                  tempId: key,
                  qIndex: idx,
                  questionSnippet: String(q.questionEnglish || '').slice(0, 140),
                  currentKey: current || 'None',
                  suggestedKey: suggested,
                  reason: String(audit.reason || 'Potential factual mismatch detected.').trim(),
                });
              }
            }
          }
          setFlagged([...allFlagged]);
        }

        setStats({ explanationsFilled: totalExp, hindiFilled: totalHi, tagsFilled: totalTags, mismatchesFound: totalFlags });
        setProgress({ done: Math.min(targets.length, start + slice.length), total: targets.length });
      }
      setCompleted(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Bulk audit encountered an error.');
    } finally {
      setRunning(false);
    }
  };

  const handleApplySuggestedKey = (item: FlaggedMismatch) => {
    onApplyUpdates((prev) =>
      prev.map((q) => (q.tempId === item.tempId ? { ...q, correctOptionId: item.suggestedKey } : q))
    );
    setFlagged((prev) =>
      prev.map((f) => (f.tempId === item.tempId ? { ...f, resolved: 'applied' } : f))
    );
  };

  const handleDismissFlag = (tempId: string) => {
    setFlagged((prev) =>
      prev.map((f) => (f.tempId === tempId ? { ...f, resolved: 'dismissed' } : f))
    );
  };

  const pct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/55 backdrop-blur-[2px]">
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">AI Bulk Quiz Auditor &amp; Auto-Hindi Filler</h3>
              <p className="text-[11px] text-slate-500">
                {questions.length} total questions · {missingStats.missingExp} missing explanations · {missingStats.missingHi} missing Hindi
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => { if (!running) onClose(); }}
            disabled={running}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 disabled:opacity-40 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1 text-xs">
          {/* Options */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className={`p-3 rounded-xl border cursor-pointer flex items-start gap-2.5 transition-colors ${
              fillExplanations ? 'bg-blue-50/60 border-blue-300' : 'bg-white border-slate-200'
            }`}>
              <input
                type="checkbox"
                checked={fillExplanations}
                onChange={(e) => setFillExplanations(e.target.checked)}
                disabled={running}
                className="mt-0.5 rounded border-slate-300 text-blue-600"
              />
              <div>
                <div className="font-bold text-slate-900 flex items-center gap-1">
                  <FileText className="w-3.5 h-3.5 text-blue-600" />
                  <span>Explanations</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Fill {missingStats.missingExp} empty explanations
                </p>
              </div>
            </label>

            <label className={`p-3 rounded-xl border cursor-pointer flex items-start gap-2.5 transition-colors ${
              fillHindi ? 'bg-blue-50/60 border-blue-300' : 'bg-white border-slate-200'
            }`}>
              <input
                type="checkbox"
                checked={fillHindi}
                onChange={(e) => setFillHindi(e.target.checked)}
                disabled={running}
                className="mt-0.5 rounded border-slate-300 text-blue-600"
              />
              <div>
                <div className="font-bold text-slate-900 flex items-center gap-1">
                  <Languages className="w-3.5 h-3.5 text-blue-600" />
                  <span>Auto-Hindi</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Translate {missingStats.missingHi} missing items
                </p>
              </div>
            </label>

            <label className={`p-3 rounded-xl border cursor-pointer flex items-start gap-2.5 transition-colors ${
              autoTagSubtopics ? 'bg-emerald-50/60 border-emerald-300' : 'bg-white border-slate-200'
            }`}>
              <input
                type="checkbox"
                checked={autoTagSubtopics}
                onChange={(e) => setAutoTagSubtopics(e.target.checked)}
                disabled={running}
                className="mt-0.5 rounded border-slate-300 text-emerald-600"
              />
              <div>
                <div className="font-bold text-slate-900 flex items-center gap-1">
                  <Tag className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Auto-Tag Subtopics</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Tag {missingStats.missingTags} items for 0ms Topic Search
                </p>
              </div>
            </label>

            <label className={`p-3 rounded-xl border cursor-pointer flex items-start gap-2.5 transition-colors ${
              auditAnswerKeys ? 'bg-amber-50/60 border-amber-300' : 'bg-white border-slate-200'
            }`}>
              <input
                type="checkbox"
                checked={auditAnswerKeys}
                onChange={(e) => setAuditAnswerKeys(e.target.checked)}
                disabled={running}
                className="mt-0.5 rounded border-slate-300 text-amber-600"
              />
              <div>
                <div className="font-bold text-slate-900 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
                  <span>Key Audit</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Flag suspected wrong keys
                </p>
              </div>
            </label>
          </div>

          {/* Progress Bar */}
          {(running || completed) && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
              <div className="flex items-center justify-between font-semibold text-slate-800">
                <span>
                  {running
                    ? `Processing batch (${progress.done} / ${progress.total} questions)...`
                    : completed
                    ? `Audit finished (${progress.done} / ${progress.total} questions processed)`
                    : ''}
                </span>
                <span className="font-mono">{pct}%</span>
              </div>
              <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${completed ? 'bg-emerald-600' : 'bg-blue-600'}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 pt-0.5">
                <span>Explanations filled: <strong className="text-slate-900">{stats.explanationsFilled}</strong></span>
                <span>·</span>
                <span>Hindi translated: <strong className="text-slate-900">{stats.hindiFilled}</strong></span>
                <span>·</span>
                <span>Subtopics tagged: <strong className="text-emerald-700">{stats.tagsFilled}</strong></span>
                <span>·</span>
                <span>Key mismatches flagged: <strong className="text-amber-700">{stats.mismatchesFound}</strong></span>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-rose-700 font-medium">
              {error}
            </div>
          )}

          {completed && !error && (
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-emerald-800 font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Changes have been applied to the editor draft. Review any flagged keys below, then click <strong>Save Quiz</strong> to persist to MySQL.</span>
            </div>
          )}

          {/* Flagged Answer-Key Mismatches */}
          {flagged.length > 0 && (
            <div className="space-y-2.5 pt-1">
              <div className="font-bold text-amber-800 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" />
                <span>Suspected Answer-Key Mismatches ({flagged.length})</span>
              </div>
              <div className="space-y-2">
                {flagged.map((item) => (
                  <div key={item.tempId} className="rounded-xl border border-amber-200 bg-amber-50/40 p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-semibold text-slate-900">
                        <span className="font-mono text-amber-800 mr-1.5">Q{item.qIndex + 1}.</span>
                        {item.questionSnippet}
                      </div>
                      <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-white border border-amber-200 text-amber-900 shrink-0">
                        {item.currentKey} → {item.suggestedKey}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600">{item.reason}</p>
                    <div className="flex items-center gap-2 pt-0.5">
                      {item.resolved === 'applied' ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                          <Check className="w-3.5 h-3.5" /> Key updated to {item.suggestedKey}
                        </span>
                      ) : item.resolved === 'dismissed' ? (
                        <span className="text-[11px] text-slate-400 font-medium">Dismissed (kept {item.currentKey})</span>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => handleApplySuggestedKey(item)}
                            className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold cursor-pointer"
                          >
                            Apply Key ({item.suggestedKey})
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDismissFlag(item.tempId)}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-[11px] font-semibold cursor-pointer"
                          >
                            Keep {item.currentKey}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <span className="text-[11px] text-slate-500">
            Processed safely in batches of 6 questions. Existing translations &amp; keys are never overwritten without review.
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {running ? (
              <button
                type="button"
                onClick={() => { abortRef.current = true; }}
                className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Square className="w-3 h-3 fill-white" />
                <span>Stop</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={handleStartAudit}
                  className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{completed ? 'Run Again' : 'Start AI Bulk Audit'}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
