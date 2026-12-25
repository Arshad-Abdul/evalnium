export interface CatalogDisplaySettings {
  showLiveContestsStrip: boolean;
  liveContestsHeading: string;
  upcomingHoursWindow: number;
  showRecentQuizzesStrip: boolean;
  recentQuizzesHeading: string;
  recentDaysWindow: number;
  recentMaxItems: number;
  showFolderNewBadge: boolean;
  folderNewHours: number;
  showFolderLiveBadge: boolean;
  folderOrder: string[];
}

export const DEFAULT_CATALOG_DISPLAY_SETTINGS: CatalogDisplaySettings = {
  showLiveContestsStrip: true,
  liveContestsHeading: 'Live & Upcoming Contests',
  upcomingHoursWindow: 48,
  showRecentQuizzesStrip: true,
  recentQuizzesHeading: 'Recently Added Tests',
  recentDaysWindow: 7,
  recentMaxItems: 6,
  showFolderNewBadge: true,
  folderNewHours: 72,
  showFolderLiveBadge: true,
  folderOrder: ['Live Contest', 'Daily Quiz', 'PYQ Archive', 'Full Mock Test', 'Topic & Practice Tests'],
};

export function normalizeCatalogDisplaySettings(raw: unknown): CatalogDisplaySettings {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const clamp = (val: unknown, fallback: number, min: number, max: number) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  };
  const cleanText = (val: unknown, fallback: string, maxLen = 64) => {
    const s = typeof val === 'string' ? val.trim() : '';
    return s ? s.slice(0, maxLen) : fallback;
  };
  return {
    showLiveContestsStrip:
      typeof src.showLiveContestsStrip === 'boolean'
        ? src.showLiveContestsStrip
        : DEFAULT_CATALOG_DISPLAY_SETTINGS.showLiveContestsStrip,
    liveContestsHeading: cleanText(src.liveContestsHeading, DEFAULT_CATALOG_DISPLAY_SETTINGS.liveContestsHeading),
    upcomingHoursWindow: clamp(src.upcomingHoursWindow, DEFAULT_CATALOG_DISPLAY_SETTINGS.upcomingHoursWindow, 1, 720),
    showRecentQuizzesStrip:
      typeof src.showRecentQuizzesStrip === 'boolean'
        ? src.showRecentQuizzesStrip
        : DEFAULT_CATALOG_DISPLAY_SETTINGS.showRecentQuizzesStrip,
    recentQuizzesHeading: cleanText(src.recentQuizzesHeading, DEFAULT_CATALOG_DISPLAY_SETTINGS.recentQuizzesHeading),
    recentDaysWindow: clamp(src.recentDaysWindow, DEFAULT_CATALOG_DISPLAY_SETTINGS.recentDaysWindow, 1, 90),
    recentMaxItems: clamp(src.recentMaxItems, DEFAULT_CATALOG_DISPLAY_SETTINGS.recentMaxItems, 2, 12),
    showFolderNewBadge:
      typeof src.showFolderNewBadge === 'boolean'
        ? src.showFolderNewBadge
        : DEFAULT_CATALOG_DISPLAY_SETTINGS.showFolderNewBadge,
    folderNewHours: clamp(src.folderNewHours, DEFAULT_CATALOG_DISPLAY_SETTINGS.folderNewHours, 1, 720),
    showFolderLiveBadge:
      typeof src.showFolderLiveBadge === 'boolean'
        ? src.showFolderLiveBadge
        : DEFAULT_CATALOG_DISPLAY_SETTINGS.showFolderLiveBadge,
    folderOrder: Array.isArray(src.folderOrder)
      ? Array.from(new Set(src.folderOrder.map((x) => String(x || '').trim()).filter(Boolean)))
      : DEFAULT_CATALOG_DISPLAY_SETTINGS.folderOrder,
  };
}
