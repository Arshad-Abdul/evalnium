import React, { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

interface MobileCollapsibleSectionProps {
  title: string;
  subtitle?: string;
  badge?: string;
  defaultOpenMobile?: boolean;
  grouped?: boolean;
  children: React.ReactNode;
}

/**
 * On desktop (`sm:` and up), renders `children` directly with zero extra chrome.
 * On mobile (`< 640px`), keeps `children` mounted ONCE and CSS-hidden while collapsed,
 * so background fetches complete upfront and tapping "View" opens in 0ms with zero blank flash.
 */
export const MobileCollapsibleSection: React.FC<MobileCollapsibleSectionProps> = ({
  title,
  subtitle,
  badge,
  defaultOpenMobile = false,
  grouped = false,
  children,
}) => {
  const [openMobile, setOpenMobile] = useState(defaultOpenMobile);

  return (
    <div className="w-full">
      {/* Mobile (< 640px): Identical Symmetrical Header Bar for BOTH Collapsed (View ⌄) and Expanded (Hide ⌃) states */}
      <div className="sm:hidden">
        <button
          type="button"
          onClick={() => setOpenMobile((v) => !v)}
          aria-expanded={openMobile}
          className={`w-full bg-white px-3.5 py-3 flex items-center justify-between gap-2.5 text-left active:bg-slate-50 cursor-pointer transition-colors ${
            grouped
              ? openMobile
                ? 'border-b border-slate-100 bg-slate-50/50'
                : ''
              : openMobile
                ? 'border border-slate-200 rounded-t-xl border-b-slate-100'
                : 'border border-slate-200 rounded-xl'
          }`}
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[13.5px] font-semibold text-slate-900 truncate">{title}</span>
              {badge && (
                <span className="px-1.5 py-0.5 rounded-md bg-slate-100 border border-slate-200/80 text-[11px] font-medium text-slate-600 shrink-0">
                  {badge}
                </span>
              )}
            </div>
            {subtitle && !openMobile && (
              <p className="text-[11.5px] text-slate-500 truncate mt-0.5">{subtitle}</p>
            )}
          </div>
          <span className="inline-flex items-center gap-0.5 text-[12px] font-semibold text-blue-700 shrink-0">
            <span>{openMobile ? 'Hide' : 'View'}</span>
            {openMobile ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </span>
        </button>
      </div>

      {/* Single-Mounted Content: Always visible on sm+, attaches seamlessly below the header bar on mobile for 0ms instant open */}
      <div
        className={
          openMobile
            ? grouped
              ? 'block [&>.portal-card]:rounded-none [&>.portal-card]:border-0 sm:[&>.portal-card]:rounded-xl sm:[&>.portal-card]:border'
              : 'block [&>.portal-card]:rounded-t-none [&>.portal-card]:border-t-0 sm:[&>.portal-card]:rounded-xl sm:[&>.portal-card]:border-t'
            : 'hidden sm:block'
        }
      >
        {children}
      </div>
    </div>
  );
};
