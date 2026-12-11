import { useEffect, useState } from 'react';
import type { BannerItem } from '../components/home/HeroBannerCarousel';

/**
 * Shared banner feed.
 *
 * Several components (HeaderAdBanner — mounted more than once —, HeroBannerCarousel,
 * CatalogAdCard) display banners for a given slot. Previously each instance polled
 * `/api/banners?slot=X` every 30s and on every window focus. This module keeps a
 * module-level cache per slot, dedupes in-flight requests and runs a single
 * visibility-aware poller per slot no matter how many components subscribe.
 */

/** Cached data younger than this is served without hitting the network. */
export const BANNER_FRESH_MS = 60_000;
/** Background poll interval (only while the tab is visible). */
export const BANNER_POLL_MS = 60_000;

export const BANNERS_UPDATED_EVENT = 'evalnium_banners_updated';

type Listener = (data: BannerItem[]) => void;

interface SlotEntry {
  data: BannerItem[] | null;
  fetchedAt: number;
  inflight: Promise<BannerItem[] | null> | null;
  /** Monotonic request id so that only the latest response is applied. */
  seq: number;
  listeners: Set<Listener>;
  teardown: (() => void) | null;
}

const DEFAULT_API_BASE = '/api';
const slots = new Map<string, SlotEntry>();

const slotKey = (apiBaseUrl: string, slot: string) => `${apiBaseUrl}|${slot}`;

const getEntry = (apiBaseUrl: string, slot: string): SlotEntry => {
  const key = slotKey(apiBaseUrl, slot);
  let entry = slots.get(key);
  if (!entry) {
    entry = { data: null, fetchedAt: 0, inflight: null, seq: 0, listeners: new Set(), teardown: null };
    slots.set(key, entry);
  }
  return entry;
};

export interface FetchBannersOptions {
  /** Bypass the freshness window and in-flight dedupe (e.g. after an admin edit). */
  force?: boolean;
  /** Override the freshness window (ms). Defaults to BANNER_FRESH_MS. */
  maxAgeMs?: number;
  apiBaseUrl?: string;
}

/**
 * Fetch banners for a slot, returning cached data if it is fresh enough and
 * sharing a single in-flight request between concurrent callers.
 * Resolves to the latest known data (or null if nothing was ever loaded).
 */
export function fetchBannersForSlot(slot: string, options: FetchBannersOptions = {}): Promise<BannerItem[] | null> {
  const { force = false, maxAgeMs = BANNER_FRESH_MS, apiBaseUrl = DEFAULT_API_BASE } = options;
  const entry = getEntry(apiBaseUrl, slot);

  if (!force) {
    if (entry.data && Date.now() - entry.fetchedAt < maxAgeMs) return Promise.resolve(entry.data);
    if (entry.inflight) return entry.inflight;
  }

  const requestId = ++entry.seq;
  const request = (async () => {
    try {
      const res = await fetch(`${apiBaseUrl}/banners?slot=${slot}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          // A newer (forced) request superseded this one — let it win.
          if (requestId !== entry.seq) return entry.data;
          entry.data = data;
          entry.fetchedAt = Date.now();
          entry.listeners.forEach((listener) => listener(data));
          return data;
        }
      }
    } catch (err) {
      console.error(`Failed to fetch banners for slot "${slot}":`, err);
    }
    return entry.data;
  })();

  entry.inflight = request;
  request.finally(() => {
    if (entry.inflight === request) entry.inflight = null;
  });
  return request;
}

/** Last successfully fetched data for a slot (module cache), if any. */
export function getCachedBanners(slot: string, apiBaseUrl: string = DEFAULT_API_BASE): BannerItem[] | null {
  return slots.get(slotKey(apiBaseUrl, slot))?.data ?? null;
}

/**
 * Seed a banner slot from the unified `/api/bootstrap` payload so mounted banner components
 * render immediately without firing separate `/api/banners?slot=...` requests.
 */
export function seedBannerSlot(
  slot: string,
  data: BannerItem[],
  cacheKey?: string,
  apiBaseUrl: string = DEFAULT_API_BASE
): void {
  if (!Array.isArray(data)) return;
  const entry = getEntry(apiBaseUrl, slot);
  entry.data = data;
  entry.fetchedAt = Date.now();
  entry.seq += 1;
  if (cacheKey) writeLocalCache(cacheKey, data);
  entry.listeners.forEach((listener) => listener(data));
}

/** Starts the single shared poller/listeners for a slot. */
const startSlotFeed = (apiBaseUrl: string, slot: string): (() => void) => {
  const interval = setInterval(() => {
    if (typeof document !== 'undefined' && document.hidden) return;
    // Half-interval freshness so timer jitter never skips a scheduled poll
    fetchBannersForSlot(slot, { apiBaseUrl, maxAgeMs: BANNER_POLL_MS / 2 });
  }, BANNER_POLL_MS);

  const handleUpdated = () => {
    fetchBannersForSlot(slot, { apiBaseUrl, force: true });
  };
  const handleVisibility = () => {
    if (!document.hidden) fetchBannersForSlot(slot, { apiBaseUrl });
  };

  window.addEventListener(BANNERS_UPDATED_EVENT, handleUpdated);
  document.addEventListener('visibilitychange', handleVisibility);

  return () => {
    clearInterval(interval);
    window.removeEventListener(BANNERS_UPDATED_EVENT, handleUpdated);
    document.removeEventListener('visibilitychange', handleVisibility);
  };
};

const subscribe = (apiBaseUrl: string, slot: string, listener: Listener): (() => void) => {
  const entry = getEntry(apiBaseUrl, slot);
  entry.listeners.add(listener);
  if (!entry.teardown) entry.teardown = startSlotFeed(apiBaseUrl, slot);
  return () => {
    entry.listeners.delete(listener);
    if (entry.listeners.size === 0 && entry.teardown) {
      entry.teardown();
      entry.teardown = null;
    }
  };
};

const readLocalCache = (cacheKey: string): BannerItem[] => {
  if (typeof window === 'undefined') return [];
  try {
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  return [];
};

const writeLocalCache = (cacheKey: string, data: BannerItem[]) => {
  try {
    localStorage.setItem(cacheKey, JSON.stringify(data));
  } catch {}
};

/**
 * Subscribe a component to the shared banner feed for `slot`.
 * Hydrates from the module cache or the component's existing localStorage key,
 * persists every fresh response back under that key.
 */
export function useBannerSlot(slot: string, cacheKey: string, apiBaseUrl?: string): BannerItem[] {
  const base = apiBaseUrl || DEFAULT_API_BASE;
  const [banners, setBanners] = useState<BannerItem[]>(
    () => getCachedBanners(slot, base) ?? readLocalCache(cacheKey)
  );

  useEffect(() => {
    const unsubscribe = subscribe(base, slot, (data) => {
      setBanners(data);
      writeLocalCache(cacheKey, data);
    });

    // Apply whatever the shared cache already holds, then refresh if stale.
    // If the early /api/bootstrap prefetch is in flight, let it seed this slot instead of firing a duplicate request.
    const cached = getCachedBanners(slot, base);
    if (cached) {
      setBanners(cached);
    } else if (typeof window !== 'undefined' && (window as any).__EVALNIUM_BOOTSTRAP__) {
      let active = true;
      Promise.resolve((window as any).__EVALNIUM_BOOTSTRAP__).finally(() => {
        if (!active) return;
        const seeded = getCachedBanners(slot, base);
        if (seeded) {
          setBanners(seeded);
        } else {
          fetchBannersForSlot(slot, { apiBaseUrl: base });
        }
      });
      return () => {
        active = false;
        unsubscribe();
      };
    } else {
      fetchBannersForSlot(slot, { apiBaseUrl: base });
    }

    return unsubscribe;
  }, [slot, cacheKey, base]);

  return banners;
}
