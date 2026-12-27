import React from 'react';

export const CardListSkeleton: React.FC<{ count?: number; compact?: boolean }> = ({
  count = 3,
  compact = false,
}) => (
  <div className="space-y-3 animate-pulse" aria-busy="true" aria-label="Loading content">
    {Array.from({ length: count }).map((_, i) => (
      <div
        key={i}
        className={`bg-white rounded-xl border border-slate-200 ${compact ? 'p-3.5 space-y-2' : 'p-4 sm:p-5 space-y-3'}`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="h-3.5 w-28 bg-slate-200 rounded" />
          <div className="h-3.5 w-16 bg-slate-100 rounded" />
        </div>
        <div className="h-4 w-3/4 bg-slate-200 rounded" />
        {!compact && <div className="h-3 w-full bg-slate-100 rounded" />}
        <div className="h-3 w-2/3 bg-slate-100 rounded" />
      </div>
    ))}
  </div>
);

export const ScorecardSkeleton: React.FC = () => (
  <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Loading scorecard">
    <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
      <div className="h-5 w-56 bg-slate-200 rounded" />
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[1, 2, 3, 4].map((n) => (
          <div key={n} className="p-3 rounded-lg bg-slate-50 border border-slate-100 space-y-2">
            <div className="h-3 w-16 bg-slate-200 rounded" />
            <div className="h-6 w-20 bg-slate-200 rounded" />
          </div>
        ))}
      </div>
    </div>
    <CardListSkeleton count={2} />
  </div>
);

export const PageTabSkeleton: React.FC = () => (
  <div className="max-w-5xl mx-auto space-y-4 py-2 animate-pulse" aria-busy="true" aria-label="Loading page">
    <div className="space-y-2 pb-2">
      <div className="h-3 w-24 bg-slate-200 rounded" />
      <div className="h-7 w-64 bg-slate-200 rounded" />
      <div className="h-3.5 w-80 max-w-full bg-slate-100 rounded" />
    </div>
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {[1, 2, 3, 4].map((n) => (
        <div key={n} className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="h-4 w-32 bg-slate-200 rounded" />
            <div className="h-4 w-14 bg-slate-100 rounded" />
          </div>
          <div className="h-3.5 w-full bg-slate-100 rounded" />
          <div className="h-3.5 w-4/5 bg-slate-100 rounded" />
          <div className="h-9 w-32 bg-slate-200 rounded-lg mt-2" />
        </div>
      ))}
    </div>
  </div>
);
