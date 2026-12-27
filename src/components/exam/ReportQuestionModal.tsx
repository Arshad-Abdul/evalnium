import React, { useState, useEffect } from 'react';
import { Flag, X, Send, CheckCircle2 } from 'lucide-react';
import { toast } from '../../utils/feedback';

export interface ReportQuestionTarget {
  quizId: string;
  quizTitle: string;
  questionId: string;
  questionNumber: number;
  questionTextPreview: string;
}

interface ReportQuestionModalProps {
  target: ReportQuestionTarget | null;
  onClose: () => void;
  onReported?: (questionId: string) => void;
}

const ISSUE_OPTIONS = [
  { id: 'wrong_answer_key', label: 'Wrong Answer Key' },
  { id: 'typo_grammar', label: 'Typo / Formatting' },
  { id: 'ambiguous_options', label: 'Ambiguous Options' },
  { id: 'wrong_explanation', label: 'Wrong Explanation' },
  { id: 'translation_issue', label: 'Hindi Translation Issue' },
  { id: 'other', label: 'Other Issue' },
] as const;

export const ReportQuestionModal: React.FC<ReportQuestionModalProps> = ({
  target,
  onClose,
  onReported,
}) => {
  const [issueType, setIssueType] = useState<string>('wrong_answer_key');
  const [details, setDetails] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (!target) return;
    setIssueType('wrong_answer_key');
    setDetails('');
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [target, onClose]);

  if (!target) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/questions/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          quizId: target.quizId,
          quizTitle: target.quizTitle,
          questionId: target.questionId,
          questionNumber: target.questionNumber,
          questionTextPreview: target.questionTextPreview,
          issueType,
          details: details.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Could not submit question report.');
        return;
      }
      toast.success(data.message || 'Question flagged for Admin review.');
      onReported?.(target.questionId);
      onClose();
    } catch {
      toast.error('Network error submitting report. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-question-title"
      className="fixed inset-0 z-[110] bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Flag className="w-4 h-4 text-amber-600 shrink-0" />
            <h3 id="report-question-title" className="text-sm font-bold text-slate-900 truncate">
              Report Issue — Q.{target.questionNumber}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 line-clamp-2 leading-relaxed">
            {target.questionTextPreview}
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
              What seems wrong?
            </label>
            <div className="grid grid-cols-2 gap-2">
              {ISSUE_OPTIONS.map((opt) => {
                const active = issueType === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setIssueType(opt.id)}
                    className={`px-3 py-2 rounded-lg border text-xs font-semibold text-left flex items-center justify-between gap-1.5 transition-colors cursor-pointer ${
                      active
                        ? 'bg-blue-50 border-blue-600 text-blue-800'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="truncate">{opt.label}</span>
                    {active && <CheckCircle2 className="w-3.5 h-3.5 text-blue-700 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
              Brief Note / Reference (Optional)
            </label>
            <textarea
              rows={3}
              maxLength={800}
              placeholder="e.g. Correct answer according to UGC NET official key is Option B (1931)..."
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white resize-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{submitting ? 'Submitting...' : 'Submit Report'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
