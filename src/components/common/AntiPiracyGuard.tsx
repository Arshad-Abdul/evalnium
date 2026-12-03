import React, { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';

interface AntiPiracyOptions {
  preventCopy?: boolean;
  preventScreenshot?: boolean;
  allowInputs?: boolean;
}

/**
 * Shared client-side anti-piracy hook used across ExamRunner, ExamResultView,
 * and RevisionHub to block text copying, print/save shortcuts, and Snipping Tool focus-loss.
 */
export function useAntiPiracyGuard({
  preventCopy = true,
  preventScreenshot = true,
  allowInputs = true,
}: AntiPiracyOptions) {
  const [isWindowBlurred, setIsWindowBlurred] = useState(false);

  useEffect(() => {
    if (!preventCopy && !preventScreenshot) {
      setIsWindowBlurred(false);
      return;
    }

    const isEditableTarget = (target: EventTarget | null) => {
      if (!allowInputs || !(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
    };

    const handleContextMenu = (e: MouseEvent) => {
      if (preventCopy && !isEditableTarget(e.target)) {
        e.preventDefault();
      }
    };

    const handleCopyCut = (e: ClipboardEvent) => {
      if (preventCopy && !isEditableTarget(e.target)) {
        e.preventDefault();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (preventCopy && !isEditableTarget(e.target) && (e.ctrlKey || e.metaKey) && (key === 'c' || key === 'x' || key === 'u' || key === 's')) {
        e.preventDefault();
      }
      if (preventScreenshot && ((e.ctrlKey || e.metaKey) && key === 'p')) {
        e.preventDefault();
      }
      if (preventScreenshot && e.key === 'PrintScreen') {
        e.preventDefault();
        try {
          navigator.clipboard.writeText('Screen capture and question copying are prohibited on Evalnium.');
        } catch { /* ignore */ }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (preventScreenshot && e.key === 'PrintScreen') {
        try {
          navigator.clipboard.writeText('Screen capture and question copying are prohibited on Evalnium.');
        } catch { /* ignore */ }
      }
    };

    const handleWindowBlur = () => {
      if (preventScreenshot) setIsWindowBlurred(true);
    };

    const handleWindowFocus = () => {
      setIsWindowBlurred(false);
    };

    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('copy', handleCopyCut);
    document.addEventListener('cut', handleCopyCut);
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);

    return () => {
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('copy', handleCopyCut);
      document.removeEventListener('cut', handleCopyCut);
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('focus', handleWindowFocus);
    };
  }, [preventCopy, preventScreenshot, allowInputs]);

  return { isWindowBlurred };
}

interface ForensicWatermarkProps {
  candidateName?: string;
  candidateEmail?: string;
  uid?: string;
}

/**
 * Forensic diagonal watermark overlay rendered above question cards (z-20, pointer-events-none)
 * so it remains visible on screenshots without blocking clicks or hurting readability.
 */
export const ForensicWatermark: React.FC<ForensicWatermarkProps> = ({
  candidateName,
  candidateEmail,
  uid,
}) => {
  const label = `EVALNIUM • ${candidateName || 'Candidate'} • ${candidateEmail || 'Member'} • UID:${uid ? uid.slice(-6) : 'CBT'}`;
  return (
    <div
      className="absolute inset-0 pointer-events-none select-none overflow-hidden z-20 flex flex-wrap items-center justify-around opacity-[0.065] rotate-[-22deg] scale-125"
      aria-hidden="true"
    >
      {Array.from({ length: 18 }).map((_, i) => (
        <div key={i} className="p-7 text-[11px] font-mono font-bold text-slate-900 tracking-wider whitespace-nowrap">
          {label}
        </div>
      ))}
    </div>
  );
};

export const ScreenshotBlurShield: React.FC<{ visible: boolean }> = ({ visible }) => {
  if (!visible) return null;
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center text-white space-y-3">
      <div className="w-12 h-12 rounded-full bg-amber-500/20 border border-amber-400/40 flex items-center justify-center">
        <ShieldAlert className="w-6 h-6 text-amber-400 animate-pulse" />
      </div>
      <div className="text-base font-extrabold tracking-tight">Capture Shield Active</div>
      <p className="text-xs text-slate-300 max-w-sm leading-relaxed">
        Screen capture or window switching is restricted to protect question bank integrity. Click inside this window to resume.
      </p>
    </div>
  );
};

