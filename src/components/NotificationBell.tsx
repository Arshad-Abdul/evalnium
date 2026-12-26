import React, { useEffect, useRef, useState } from 'react';
import { Bell, BookOpen, Briefcase, CheckCheck, MessageSquare, Trash2, Radio } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export interface AppNotificationItem {
  id: string;
  type: 'new_quiz' | 'live_contest' | 'new_job' | 'doubt_reply';
  title: string;
  subtitle: string;
  targetTab: 'user' | 'jobs' | 'doubts';
  targetId?: string;
  createdAt: string;
  isRead: boolean;
}

interface NotificationBellProps {
  onNavigateTab: (tab: any) => void;
}

function formatRelative(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return 'Just now';
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export const NotificationBell: React.FC<NotificationBellProps> = ({ onNavigateTab }) => {
  const { currentUser } = useAuth();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [clearing, setClearing] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const fetchNotifications = async () => {
    if (!currentUser?.email) return;
    setLoading(true);
    try {
      const res = await fetch('/api/notifications', { credentials: 'include' });
      if (!res.ok) return;
      const data = await res.json();
      setItems(Array.isArray(data.items) ? data.items : []);
      setUnreadCount(Number(data.unreadCount || 0));
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!currentUser?.email) {
      setItems([]);
      setUnreadCount(0);
      return;
    }
    fetchNotifications();
    const timer = window.setInterval(() => {
      if (!document.hidden) fetchNotifications();
    }, 90 * 1000);
    return () => window.clearInterval(timer);
  }, [currentUser?.email]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [open]);

  if (!currentUser) return null;

  const handleMarkAllRead = async () => {
    const unreadIds = items.filter((i) => !i.isRead).map((i) => i.id);
    if (unreadIds.length === 0) return;
    setItems((prev) => prev.map((it) => ({ ...it, isRead: true })));
    setUnreadCount(0);
    try {
      await fetch('/api/notifications/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ ids: unreadIds }),
      });
    } catch { /* ignore */ }
  };

  const handleClearAll = async () => {
    setClearing(true);
    try {
      const res = await fetch('/api/notifications/clear', {
        method: 'POST',
        credentials: 'include',
      });
      if (res.ok) {
        setItems([]);
        setUnreadCount(0);
      }
    } finally {
      setClearing(false);
    }
  };

  const handleItemClick = async (item: AppNotificationItem) => {
    if (!item.isRead) {
      setItems((prev) => prev.map((it) => (it.id === item.id ? { ...it, isRead: true } : it)));
      setUnreadCount((c) => Math.max(0, c - 1));
      fetch('/api/notifications/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ id: item.id }),
      }).catch(() => {});
    }
    setOpen(false);
    onNavigateTab(item.targetTab);
  };

  const renderIcon = (type: AppNotificationItem['type']) => {
    if (type === 'live_contest') return <Radio className="w-3.5 h-3.5 text-rose-600 shrink-0" />;
    if (type === 'new_job') return <Briefcase className="w-3.5 h-3.5 text-emerald-600 shrink-0" />;
    if (type === 'doubt_reply') return <MessageSquare className="w-3.5 h-3.5 text-amber-600 shrink-0" />;
    return <BookOpen className="w-3.5 h-3.5 text-indigo-600 shrink-0" />;
  };

  return (
    <div className="relative" ref={wrapRef}>
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) fetchNotifications();
        }}
        className="relative p-2 rounded-full text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer inline-flex items-center justify-center"
        title="Notifications"
        aria-label="Notifications"
      >
        <Bell className="w-[18px] h-[18px]" />
        {unreadCount > 0 && (
          <span className="absolute top-0.5 right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-600 text-white text-[9.5px] font-bold font-mono flex items-center justify-center leading-none ring-2 ring-white">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-[310px] sm:w-[350px] max-w-[calc(100vw-24px)] bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden z-50">
          <div className="px-3.5 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/70">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold text-slate-900">Notifications</span>
              {unreadCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-rose-50 text-rose-700 text-[10px] font-bold font-mono">
                  {unreadCount} new
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold text-indigo-600 hover:bg-indigo-50 cursor-pointer"
                  title="Mark all as read"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>Read all</span>
                </button>
              )}
              {items.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearAll}
                  disabled={clearing}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer disabled:opacity-50"
                  title="Clear all notifications permanently"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>{clearing ? 'Clearing...' : 'Clear'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="max-h-[360px] overflow-y-auto divide-y divide-slate-100">
            {loading && items.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">Checking updates...</div>
            ) : items.length === 0 ? (
              <div className="p-7 text-center space-y-1">
                <Bell className="w-6 h-6 text-slate-300 mx-auto" />
                <p className="text-xs font-semibold text-slate-600">All caught up</p>
                <p className="text-[11px] text-slate-400">New mock tests, LIS jobs &amp; doubt replies will appear here.</p>
              </div>
            ) : (
              items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleItemClick(item)}
                  className={`w-full text-left px-3.5 py-3 hover:bg-slate-50 transition-colors flex items-start gap-2.5 cursor-pointer ${
                    !item.isRead ? 'bg-indigo-50/30' : ''
                  }`}
                >
                  <div className="mt-0.5">{renderIcon(item.type)}</div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className={`text-xs leading-snug line-clamp-2 ${!item.isRead ? 'font-bold text-slate-900' : 'font-medium text-slate-700'}`}>
                        {item.title}
                      </span>
                      {!item.isRead && <span className="w-2 h-2 rounded-full bg-indigo-600 shrink-0 mt-1" />}
                    </div>
                    {item.subtitle && (
                      <p className="text-[11px] text-slate-500 truncate">{item.subtitle}</p>
                    )}
                    <div className="text-[10px] font-mono text-slate-400">{formatRelative(item.createdAt)}</div>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
