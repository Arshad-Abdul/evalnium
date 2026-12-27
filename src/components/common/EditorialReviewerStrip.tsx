import React from 'react';
import { ShieldCheck } from 'lucide-react';

interface EditorialReviewerStripProps {
  scopeLabel?: string;
}

export const EditorialReviewerStrip: React.FC<EditorialReviewerStripProps> = ({
  scopeLabel = 'LIS study material, syllabus mappings & reference tables',
}) => (
  <aside
    aria-label="Editorial verification"
    className="mt-6 px-4 py-3 rounded-xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600"
  >
    <div className="flex items-start sm:items-center gap-2.5 min-w-0">
      <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0 mt-0.5 sm:mt-0" />
      <p className="leading-relaxed">
        <strong className="text-slate-900 font-semibold">Editorial Verification:</strong>{' '}
        Curated &amp; reviewed for accuracy ({scopeLabel}) by the{' '}
        <strong className="text-slate-900">Evalnium LIS Editorial Team</strong> — led by{' '}
        <strong className="text-slate-900">Arshad Abdul</strong>, Library Assistant, IIT Hyderabad.
      </p>
    </div>
    <span className="text-[11px] font-mono text-slate-400 shrink-0">
      Updated 2026
    </span>
  </aside>
);
