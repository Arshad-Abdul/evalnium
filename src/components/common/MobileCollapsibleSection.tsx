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
 * On mobile (`< 640px`), keeps `children` mounted ONCE and CSS-hidden while collapsed,
 * so background fetches complete upfront and tapping "View" opens in 0ms with zero blank flash.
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
    <div className="w-full">
      {/* Mobile (< 640px) Collapsed Row OR Minimal Collapse Strip */}
      <div className="sm:hidden">
        {!openMobile ? (
          <button
            type="button"
            onClick={() => setOpenMobile(true)}
            className="w-full bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-left active:bg-slate-50 cursor-pointer transition-colors"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[13.5px] font-semibold text-slate-900 truncate">{title}</span>
                {badge && (
                  <span className="px-1.5 py-0.5 rounded-md bg-slate-100 border border-slate-200/80 text-[10.5px] font-medium text-slate-600 shrink-0">
                    {badge}
                  </span>
                )}
              </div>
              {subtitle && <p className="text-[11.5px] text-slate-500 truncate mt-0.5">{subtitle}</p>}
            </div>
            <span className="inline-flex items-center gap-0.5 text-[11.5px] font-semibold text-blue-700 shrink-0">
              <span>View</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </span>
          </button>
        ) : (
          <div className="flex items-center justify-end px-1 pb-1">
            <button
              type="button"
              onClick={() => setOpenMobile(false)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold text-slate-500 hover:text-slate-900 bg-slate-100/80 cursor-pointer"
            >
              <span>Hide {title}</span>
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Single-Mounted Content: Always visible on sm+, toggled via CSS on mobile for 0ms instant open */}
      <div className={openMobile ? 'block' : 'hidden sm:block'}>{children}</div>
    </div>
  );
};
