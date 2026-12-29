'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useAuth } from '@/context/AuthContext';

const DEMO_ACCOUNTS = [
  {
    label: 'Patient',
    email: 'patient@hos.demo',
    redirect: '/doctors',
    hint: 'Book slot & track serial',
  },
  {
    label: 'Receptionist',
    email: 'receptionist@hos.demo',
    redirect: '/receptionist',
    hint: 'Front-desk queue board',
  },
  {
    label: 'Doctor',
    email: 'doctor@hos.demo',
    redirect: '/doctor/schedules',
    hint: 'Manage & cancel sessions',
  },
  {
    label: 'Admin',
    email: 'admin@hos.demo',
    redirect: '/admin',
    hint: 'Operational summary',
  },
];

export default function HomePage() {
  const { login } = useAuth();
  const router = useRouter();
  const [loadingEmail, setLoadingEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleDemoLogin = async (email: string, redirect: string) => {
    setError(null);
    setLoadingEmail(email);
    try {
      await login(email, 'Demo@1234');
      router.push(redirect);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed');
    } finally {
      setLoadingEmail(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Hero: Live Queue Board + Bangla/English Headline */}
      <section className="overflow-hidden rounded-2xl bg-[#0F172A] text-white shadow-lg">
        <div className="grid gap-8 p-6 sm:p-10 lg:grid-cols-12 lg:items-center">
          <div className="space-y-5 lg:col-span-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-slate-700 bg-slate-800/80 px-3 py-1 text-xs font-medium text-slate-300">
              <span className="h-2 w-2 rounded-full bg-amber-500" />
              Live Clinic Queue • Asia/Dhaka
            </div>
            <h1 className="text-3xl font-bold leading-tight tracking-tight text-white sm:text-4xl lg:text-5xl">
              সিরিয়াল নিন, লাইনে দাঁড়াবেন না
            </h1>
            <p className="text-base text-slate-300 sm:text-lg">
              Book your doctor slot with zero double-booking, track your live serial &amp;
              estimated wait time, and get instant alerts if a schedule changes.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link
                href="/doctors"
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-amber-500 px-6 py-3 text-sm font-bold text-slate-950 shadow-sm transition hover:bg-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
              >
                Book Appointment
              </Link>
              <Link
                href="/login"
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-600 bg-slate-800/60 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              >
                Sign In
              </Link>
            </div>
          </div>

          {/* Live Queue Board Preview */}
          <div className="lg:col-span-6">
            <div className="rounded-xl border border-slate-700/80 bg-slate-900/90 p-5 sm:p-6 shadow-inner">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Dr. Mahmudul Hasan • Cardiology
                  </div>
                  <div className="text-xs text-slate-500">Room 204 • Main Branch</div>
                </div>
                <span className="rounded-md bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-300">
                  Live Board
                </span>
              </div>

              <div className="my-5 flex flex-col items-center justify-center rounded-xl border border-amber-500/30 bg-slate-950/70 py-6 text-center">
                <span className="text-xs font-bold uppercase tracking-widest text-amber-400">
                  NOW SERVING
                </span>
                <div className="mt-1 text-6xl font-extrabold tracking-tight text-amber-400 sm:text-7xl">
                  #01
                </div>
                <span className="mt-1 text-xs text-slate-400">
                  In Consultation • Updated every 5s
                </span>
              </div>

              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="rounded-lg bg-slate-800/70 p-3">
                  <div className="text-[11px] font-medium uppercase text-slate-400">
                    Next Serial
                  </div>
                  <div className="mt-1 text-xl font-bold text-white">#02</div>
                </div>
                <div className="rounded-lg bg-slate-800/70 p-3">
                  <div className="text-[11px] font-medium uppercase text-slate-400">
                    Patients Ahead
                  </div>
                  <div className="mt-1 text-xl font-bold text-white">2</div>
                </div>
                <div className="rounded-lg bg-slate-800/70 p-3">
                  <div className="text-[11px] font-medium uppercase text-slate-400">
                    Est. Wait
                  </div>
                  <div className="mt-1 text-xl font-bold text-white">~30m</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Quick Demo Role Switcher */}
      {process.env.NEXT_PUBLIC_DEMO_LOGIN === 'true' && (
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Quick Demo Access (One-Click Login)
            </h2>
            <p className="text-xs text-slate-500">
              Test each role immediately using seeded demo accounts.
            </p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
          >
            {error}
          </div>
        )}

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {DEMO_ACCOUNTS.map((acc) => (
            <button
              key={acc.email}
              onClick={() => handleDemoLogin(acc.email, acc.redirect)}
              disabled={loadingEmail !== null}
              className="flex min-h-[56px] flex-col items-start justify-center rounded-xl border border-slate-200 bg-[#FAF8F5] px-4 py-3 text-left transition hover:border-slate-900 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-60"
            >
              <div className="flex w-full items-center justify-between">
                <span className="text-sm font-bold text-slate-900">
                  {loadingEmail === acc.email ? 'Signing in...' : acc.label}
                </span>
                <span className="text-xs font-medium text-slate-500">→</span>
              </div>
              <span className="mt-0.5 text-xs text-slate-600">{acc.hint}</span>
            </button>
          ))}
        </div>
      </section>
      )}
    </div>
  );
}
