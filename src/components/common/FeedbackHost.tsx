import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Info,
  X,
} from 'lucide-react';
import {
  subscribeToasts,
  subscribeDialogs,
  type ToastItem,
  type DialogRequest,
} from '../../utils/feedback';

export const FeedbackHost: React.FC = () => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [dialogQueue, setDialogQueue] = useState<DialogRequest[]>([]);
  const [promptValue, setPromptValue] = useState<string>('');
  const inputRef = useRef<HTMLInputElement>(null);

  const activeDialog = dialogQueue[0] || null;

  useEffect(() => {
    const unsubToasts = subscribeToasts((item) => {
      setToasts((prev) => [...prev.slice(-2), item]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== item.id));
      }, item.durationMs);
    });

    const unsubDialogs = subscribeDialogs((req) => {
      setDialogQueue((prev) => [...prev, req]);
    });

    return () => {
      unsubToasts();
      unsubDialogs();
    };
  }, []);

  useEffect(() => {
    if (activeDialog?.kind === 'prompt') {
      setPromptValue(activeDialog.defaultValue || '');
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 30);
    }
  }, [activeDialog]);

  const closeActiveDialog = (value: boolean | string | null) => {
    if (!activeDialog) return;
    activeDialog.resolve(value);
    setDialogQueue((prev) => prev.slice(1));
  };

  useEffect(() => {
    if (!activeDialog) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeActiveDialog(activeDialog.kind === 'prompt' ? null : false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeDialog]);

  const dismissToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  const getToastVisuals = (variant: ToastItem['variant']) => {
    switch (variant) {
      case 'success':
        return {
          wrap: 'bg-white border-emerald-200 text-slate-900',
          icon: <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />,
        };
      case 'error':
        return {
          wrap: 'bg-white border-rose-200 text-slate-900',
          icon: <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />,
        };
      case 'warning':
        return {
          wrap: 'bg-white border-amber-200 text-slate-900',
          icon: <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />,
        };
      default:
        return {
          wrap: 'bg-white border-slate-200 text-slate-900',
          icon: <Info className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />,
        };
    }
  };

  return (
    <>
      {/* Toast Notification Stack (positioned cleanly above mobile bottom nav) */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          aria-atomic="false"
          className="fixed bottom-[72px] sm:bottom-5 right-3 sm:right-5 left-3 sm:left-auto z-[120] flex flex-col gap-2 sm:w-[360px] pointer-events-none"
        >
          {toasts.map((t) => {
            const visuals = getToastVisuals(t.variant);
            return (
              <div
                key={t.id}
                role="status"
                className={`pointer-events-auto flex items-start gap-2.5 px-3.5 py-3 rounded-xl border shadow-lg text-[13px] leading-snug font-medium ${visuals.wrap}`}
              >
                {visuals.icon}
                <div className="flex-1 min-w-0 break-words">{t.message}</div>
                <button
                  type="button"
                  onClick={() => dismissToast(t.id)}
                  aria-label="Dismiss notification"
                  className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Custom Confirm / Prompt Modal Dialog */}
      {activeDialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="evalnium-dialog-title"
          className="fixed inset-0 z-[130] bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              closeActiveDialog(activeDialog.kind === 'prompt' ? null : false);
            }
          }}
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <h3
                  id="evalnium-dialog-title"
                  className="text-base font-bold text-slate-900 leading-snug"
                >
                  {activeDialog.title}
                </h3>
                <button
                  type="button"
                  onClick={() => closeActiveDialog(activeDialog.kind === 'prompt' ? null : false)}
                  aria-label="Close dialog"
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {activeDialog.message && (
                <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-line">
                  {activeDialog.message}
                </p>
              )}

              {activeDialog.kind === 'prompt' && (
                <input
                  ref={inputRef}
                  type="text"
                  value={promptValue}
                  placeholder={activeDialog.placeholder}
                  onChange={(e) => setPromptValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      closeActiveDialog(promptValue);
                    }
                  }}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                />
              )}
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => closeActiveDialog(activeDialog.kind === 'prompt' ? null : false)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer transition-colors"
              >
                {activeDialog.cancelText}
              </button>
              <button
                type="button"
                onClick={() =>
                  closeActiveDialog(activeDialog.kind === 'prompt' ? promptValue : true)
                }
                className={`px-4 py-2 rounded-lg text-xs font-bold text-white cursor-pointer transition-colors ${
                  activeDialog.variant === 'danger'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-blue-700 hover:bg-blue-800'
                }`}
              >
                {activeDialog.confirmText}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
