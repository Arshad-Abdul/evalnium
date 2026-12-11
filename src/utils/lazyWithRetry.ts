import { lazy } from 'react';
import type React from 'react';

/**
 * Resilient lazy loader: retries transient chunk fetch failures once and auto-reloads
 * (throttled to 15s) when a fresh deploy invalidates an older chunk hash.
 */
export const lazyWithRetry = <T extends React.ComponentType<any>>(
  componentImport: () => Promise<{ default: T }>
) =>
  lazy(async () => {
    try {
      return await componentImport();
    } catch (error: any) {
      console.warn('Initial dynamic import failed. Checking origin and retrying...', error);
      // Auto-recover if the browser was loaded on legacy port 5173
      if (typeof window !== 'undefined' && window.location.port === '5173') {
        window.location.port = '5175';
        return { default: (() => null) as unknown as T };
      }
      await new Promise((res) => setTimeout(res, 300));
      try {
        return await componentImport();
      } catch (retryError: any) {
        const msg = String(retryError?.message || error?.message || '');
        const isChunkError =
          msg.includes('dynamically imported module') ||
          msg.includes('Loading chunk') ||
          msg.includes('module script');
        if (typeof window !== 'undefined' && isChunkError) {
          const lastReload = Number(sessionStorage.getItem('evalnium_chunk_reload_ts') || '0');
          if (Date.now() - lastReload > 15000) {
            sessionStorage.setItem('evalnium_chunk_reload_ts', String(Date.now()));
            window.location.reload();
            return { default: (() => null) as unknown as T };
          }
        }
        throw retryError;
      }
    }
  });
