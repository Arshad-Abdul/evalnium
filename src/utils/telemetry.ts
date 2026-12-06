// Lightweight frontend crash & error telemetry reporter (deduplicated to prevent spam)
const recentReports = new Map<string, number>();

export function reportClientError(payload: {
  source: 'react_boundary' | 'window_error' | 'unhandled_rejection';
  message: string;
  stack?: string;
}) {
  if (typeof window === 'undefined') return;
  try {
    const cleanMsg = String(payload.message || 'Unknown error').slice(0, 300);
    // Ignore benign browser resize observer noise
    if (/ResizeObserver loop/i.test(cleanMsg)) return;

    const dedupeKey = `${payload.source}:${cleanMsg}`;
    const lastSent = recentReports.get(dedupeKey) || 0;
    if (Date.now() - lastSent < 30000) return;
    recentReports.set(dedupeKey, Date.now());

    fetch('/api/telemetry/client-error', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      keepalive: true,
      body: JSON.stringify({
        source: payload.source,
        message: cleanMsg,
        stack: String(payload.stack || '').slice(0, 500),
        route: window.location.pathname + window.location.hash,
      }),
    }).catch(() => {});
  } catch {
    // Never let telemetry throw
  }
}

export function installGlobalErrorTelemetry() {
  if (typeof window === 'undefined') return;
  window.addEventListener('error', (event) => {
    reportClientError({
      source: 'window_error',
      message: event.message || event.error?.message || 'Script error',
      stack: event.error?.stack || `${event.filename || ''}:${event.lineno || ''}:${event.colno || ''}`,
    });
  });
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    reportClientError({
      source: 'unhandled_rejection',
      message: reason?.message || String(reason || 'Unhandled promise rejection'),
      stack: reason?.stack || '',
    });
  });
}
