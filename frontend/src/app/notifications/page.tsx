'use client';

import { useEffect, useState, useCallback } from 'react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  type: string;
  isRead: boolean;
  createdAt: string;
}

export default function NotificationsPage() {
  const { user, loading: authLoading } = useAuth();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchNotifications = useCallback(async () => {
    try {
      const res = await apiFetch<{ notifications: NotificationItem[] }>(
        '/notifications/my'
      );
      setNotifications(res.notifications);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load notifications');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setLoading(false);
      return;
    }
    fetchNotifications();
    const interval = setInterval(fetchNotifications, 5000);
    return () => clearInterval(interval);
  }, [user, authLoading, fetchNotifications]);

  const markRead = async (id: string) => {
    try {
      await apiFetch(`/notifications/${id}/read`, { method: 'PATCH' });
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to mark as read');
    }
  };

  if (authLoading || loading) {
    return (
      <div className="space-y-3">
        <div className="h-8 w-44 animate-pulse rounded-lg bg-slate-200" />
        <div className="h-24 animate-pulse rounded-xl bg-slate-200" />
        <div className="h-24 animate-pulse rounded-xl bg-slate-200" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        Please sign in to view your notifications.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          নোটিফিকেশন (Alerts &amp; Updates)
        </h1>
        <p className="text-sm text-slate-600">
          Automatic alerts when a doctor&apos;s schedule changes or is cancelled.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      {notifications.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          এখনো কোনো নোটিফিকেশন নেই।
        </div>
      ) : (
        <div className="space-y-3">
          {notifications.map((n) => {
            const isScheduleChange = n.type === 'SCHEDULE_CHANGE';
            return (
              <div
                key={n.id}
                className={`rounded-xl border p-5 shadow-sm transition ${
                  !n.isRead && isScheduleChange
                    ? 'border-l-4 border-amber-500 bg-amber-50/70'
                    : !n.isRead
                    ? 'border-l-4 border-slate-900 bg-white'
                    : 'border-slate-200 bg-white/80 opacity-85'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      {isScheduleChange && (
                        <span className="rounded bg-amber-500 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-950">
                          Schedule Alert
                        </span>
                      )}
                      {!n.isRead && (
                        <span className="rounded bg-[#0F172A] px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                          Unread
                        </span>
                      )}
                      <h2 className="font-bold text-slate-900">{n.title}</h2>
                    </div>
                    <p className="text-sm text-slate-700">{n.message}</p>
                    <p className="pt-1 text-xs text-slate-500">
                      {new Date(n.createdAt).toLocaleString()}
                    </p>
                  </div>
                  {!n.isRead && (
                    <button
                      onClick={() => markRead(n.id)}
                      className="min-h-[38px] shrink-0 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                    >
                      Mark as Read
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
