export type ToastVariant = 'info' | 'success' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  message: string;
  variant: ToastVariant;
  durationMs: number;
}

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  variant?: 'primary' | 'danger';
}

export interface PromptOptions {
  title: string;
  message?: string;
  defaultValue?: string;
  placeholder?: string;
  confirmText?: string;
  cancelText?: string;
}

export interface DialogRequest {
  kind: 'confirm' | 'prompt';
  title: string;
  message: string;
  confirmText: string;
  cancelText: string;
  variant: 'primary' | 'danger';
  defaultValue?: string;
  placeholder?: string;
  resolve: (value: any) => void;
}

type ToastListener = (toast: ToastItem) => void;
type DialogListener = (req: DialogRequest) => void;

const toastListeners = new Set<ToastListener>();
const dialogListeners = new Set<DialogListener>();

export function subscribeToasts(fn: ToastListener): () => void {
  toastListeners.add(fn);
  return () => toastListeners.delete(fn);
}

export function subscribeDialogs(fn: DialogListener): () => void {
  dialogListeners.add(fn);
  return () => dialogListeners.delete(fn);
}

export function showToast(
  message: string,
  variant: ToastVariant = 'info',
  durationMs = 3800
): void {
  const clean = String(message || '').trim();
  if (!clean) return;
  const item: ToastItem = {
    id: `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    message: clean,
    variant,
    durationMs: variant === 'error' ? Math.max(durationMs, 4800) : durationMs,
  };
  toastListeners.forEach((fn) => fn(item));
}

export const toast = {
  info: (msg: string, ms?: number) => showToast(msg, 'info', ms),
  success: (msg: string, ms?: number) => showToast(msg, 'success', ms),
  warning: (msg: string, ms?: number) => showToast(msg, 'warning', ms),
  error: (msg: string, ms?: number) => showToast(msg, 'error', ms),
};

export function confirmDialog(options: string | ConfirmOptions): Promise<boolean> {
  const normalized: ConfirmOptions =
    typeof options === 'string' ? { message: options } : options;

  if (dialogListeners.size === 0) {
    // Graceful fallback only if FeedbackHost is not mounted
    return Promise.resolve(typeof window !== 'undefined' ? window.confirm(normalized.message) : false);
  }

  return new Promise<boolean>((resolve) => {
    const req: DialogRequest = {
      kind: 'confirm',
      title: normalized.title || 'Confirm Action',
      message: normalized.message,
      confirmText: normalized.confirmText || 'Confirm',
      cancelText: normalized.cancelText || 'Cancel',
      variant: normalized.variant || 'primary',
      resolve,
    };
    dialogListeners.forEach((fn) => fn(req));
  });
}

export function promptDialog(options: PromptOptions): Promise<string | null> {
  if (dialogListeners.size === 0) {
    return Promise.resolve(
      typeof window !== 'undefined'
        ? window.prompt(options.message || options.title, options.defaultValue || '')
        : null
    );
  }

  return new Promise<string | null>((resolve) => {
    const req: DialogRequest = {
      kind: 'prompt',
      title: options.title,
      message: options.message || '',
      confirmText: options.confirmText || 'Continue',
      cancelText: options.cancelText || 'Cancel',
      variant: 'primary',
      defaultValue: options.defaultValue || '',
      placeholder: options.placeholder || '',
      resolve,
    };
    dialogListeners.forEach((fn) => fn(req));
  });
}
