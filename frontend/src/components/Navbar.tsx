'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { apiFetch } from '@/lib/api';

export function Navbar() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (!user) {
      setUnreadCount(0);
      return;
    }

    const fetchUnread = () => {
      apiFetch<{ unreadCount: number }>('/notifications/my/unread-count')
        .then((res) => setUnreadCount(res.unreadCount))
        .catch(() => {});
    };

    fetchUnread();
    const interval = setInterval(fetchUnread, 5000);
    return () => clearInterval(interval);
  }, [user]);

  const handleLogout = () => {
    logout();
    router.push('/');
  };

  return (
    <nav className="border-b border-slate-800 bg-[#0F172A] text-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <Link
          href="/"
          className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded-md px-1"
        >
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-amber-500 text-xs font-extrabold text-slate-950">
            CQ
          </span>
          <span>CareQueue</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2 sm:gap-4 text-sm font-medium text-slate-200">
          <Link
            href="/doctors"
            className="rounded-md px-2.5 py-2 hover:bg-slate-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
          >
            Doctors &amp; Slots
          </Link>

          {user?.role === 'PATIENT' && (
            <>
              <Link
                href="/appointments"
                className="rounded-md px-2.5 py-2 hover:bg-slate-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              >
                My Serial
              </Link>
              <Link
                href="/notifications"
                className="relative rounded-md px-2.5 py-2 hover:bg-slate-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              >
                Alerts
                {unreadCount > 0 && (
                  <span className="ml-1.5 inline-flex items-center rounded-full bg-amber-500 px-2 py-0.5 text-xs font-bold text-slate-950">
                    {unreadCount}
                  </span>
                )}
              </Link>
            </>
          )}

          {user?.role === 'RECEPTIONIST' && (
            <Link
              href="/receptionist"
              className="rounded-md px-2.5 py-2 hover:bg-slate-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            >
              Queue Board
            </Link>
          )}

          {user?.role === 'DOCTOR' && (
            <>
              <Link
                href="/doctor/schedules"
                className="rounded-md px-2.5 py-2 hover:bg-slate-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              >
                My Schedules
              </Link>
              <Link
                href="/receptionist"
                className="rounded-md px-2.5 py-2 hover:bg-slate-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              >
                Today&apos;s Queue
              </Link>
            </>
          )}

          {user?.role === 'ADMIN' && (
            <>
              <Link
                href="/admin"
                className="rounded-md px-2.5 py-2 hover:bg-slate-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              >
                Admin
              </Link>
              <Link
                href="/receptionist"
                className="rounded-md px-2.5 py-2 hover:bg-slate-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              >
                Queue Board
              </Link>
            </>
          )}

          {user ? (
            <div className="flex items-center gap-3 border-l border-slate-700 pl-3">
              <span className="hidden text-xs text-slate-400 sm:inline">
                {user.fullName} ({user.role})
              </span>
              <button
                onClick={handleLogout}
                className="min-h-[36px] rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              >
                Logout
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                href="/login"
                className="min-h-[36px] rounded-md px-3 py-1.5 text-slate-200 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              >
                Login
              </Link>
              <Link
                href="/register"
                className="min-h-[36px] rounded-md bg-amber-500 px-3.5 py-1.5 font-semibold text-slate-950 hover:bg-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
              >
                Register
              </Link>
            </div>
          )}
        </div>
      </div>
    </nav>
  );
}
