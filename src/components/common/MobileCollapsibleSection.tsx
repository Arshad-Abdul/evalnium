import React, { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

interface MobileCollapsibleSectionProps {
  title: string;
  subtitle?: string;
  badge?: string;
  defaultOpenMobile?: boolean;
  children: React.ReactNode;
}

/**
 * On desktop (`sm:` and up), renders `children` directly with zero extra chrome.
 * On mobile (`< 640px`), collapses heavy analytics/widgets into a clean 1-tap card
 * with title + summary badge so the mobile screen stays calm, scannable, and clutter-free.
 */
export const MobileCollapsibleSection: React.FC<MobileCollapsibleSectionProps> = ({
  title,
  subtitle,
  badge,
  defaultOpenMobile = false,
  children,
}) => {
  const [openMobile, setOpenMobile] = useState(defaultOpenMobile);

  return (
    <>
      {/* Desktop (sm+): 100% untouched */}
      <div className="hidden sm:block">{children}</div>

      {/* Mobile (< 640px): Calm, 1-tap expandable section */}
      <div className="sm:hidden">
        {!openMobile ? (
          <button
            type="button"
            onClick={() => setOpenMobile(true)}
            className="w-full bg-white border border-slate-200 rounded-xl px-3.5 py-3 flex items-center justify-between gap-2.5 text-left active:bg-slate-50 cursor-pointer"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[13.5px] font-bold text-slate-900 truncate">{title}</span>
                {badge && (
                  <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10.5px] font-mono font-semibold text-slate-600 shrink-0">
                    {badge}
                  </span>
                )}
              </div>
              {subtitle && <p className="text-[11.5px] text-slate-500 truncate mt-0.5">{subtitle}</p>}
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 shrink-0">
              <span>View</span>
              <ChevronDown className="w-4 h-4" />
            </span>
          </button>
        ) : (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between px-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{title}</span>
              <button
                type="button"
                onClick={() => setOpenMobile(false)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <span>Collapse</span>
                <ChevronUp className="w-3.5 h-3.5" />
              </button>
            </div>
            {children}
          </div>
        )}
      </div>
    </>
  );
};
