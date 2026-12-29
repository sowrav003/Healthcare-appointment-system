'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch, ApiError, getDhakaToday } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

interface Doctor {
  id: string;
  specialty: string;
  avgConsultMinutes: number;
  branch: string;
  user: {
    id: string;
    fullName: string;
    email: string;
  };
}

interface SessionItem {
  id: string;
  sessionName: string;
  sessionDate: string;
  startTime: string;
  endTime: string;
  capacity: number;
  lastSerial: number;
  remainingSpots: number;
  isFull: boolean;
  isEnded: boolean;
  isBookable: boolean;
}

interface BookedConfirmation {
  id: string;
  appointmentDate: string;
  startTime: string;
  endTime: string;
  serialNumber: number;
  visitType: string;
  notes?: string | null;
  doctor: {
    user: { fullName: string };
  };
  scheduleSession?: {
    sessionName: string;
    startTime: string;
    endTime: string;
  };
}

const VISIT_TYPES = [
  'New Problem',
  'Report Discussion',
  'Follow-up / Progress',
] as const;

export default function DoctorsPage() {
  const { user } = useAuth();
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [selectedDoctor, setSelectedDoctor] = useState<Doctor | null>(null);
  const [date, setDate] = useState(getDhakaToday());
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [selectedSession, setSelectedSession] = useState<SessionItem | null>(null);
  const [visitType, setVisitType] = useState<string>('New Problem');
  const [notes, setNotes] = useState<string>('');
  const [loadingDoctors, setLoadingDoctors] = useState(true);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<BookedConfirmation | null>(null);

  useEffect(() => {
    apiFetch<{ doctors: Doctor[] }>('/doctors')
      .then((res) => {
        setDoctors(res.doctors);
        if (res.doctors.length > 0) {
          setSelectedDoctor(res.doctors[0]);
        }
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoadingDoctors(false));
  }, []);

  useEffect(() => {
    if (!selectedDoctor) return;
    setLoadingSessions(true);
    setSelectedSession(null);
    setError(null);
    apiFetch<{ sessions: SessionItem[] }>(
      `/doctors/${selectedDoctor.id}/availability?date=${date}`
    )
      .then((res) => {
        setSessions(res.sessions || []);
        const firstBookable = (res.sessions || []).find((s) => s.isBookable) || null;
        setSelectedSession(firstBookable);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoadingSessions(false));
  }, [selectedDoctor, date]);

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDoctor || !selectedSession) return;
    if (!user) {
      setError(
        'সিরিয়াল নিতে অনুগ্রহ করে Patient হিসেবে Sign In করুন। (Please sign in as a Patient to book.)'
      );
      return;
    }
    if (user.role !== 'PATIENT') {
      setError(
        'শুধুমাত্র Patient অ্যাকাউন্ট থেকে সিরিয়াল নেওয়া যাবে। (Only Patient accounts can book here.)'
      );
      return;
    }

    setError(null);
    setSubmitting(true);
    const idempotencyKey = `book-${selectedSession.id}-${Date.now()}`;

    try {
      const res = await apiFetch<{ appointment: BookedConfirmation }>('/appointments', {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify({
          scheduleSessionId: selectedSession.id,
          visitType,
          notes: notes.trim() || undefined,
        }),
      });
      setConfirmation(res.appointment);
      setNotes('');
      const avail = await apiFetch<{ sessions: SessionItem[] }>(
        `/doctors/${selectedDoctor.id}/availability?date=${date}`
      );
      setSessions(avail.sessions || []);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Booking failed');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          ডাক্তার ও সেশন নির্বাচন করুন (Get Serial Token)
        </h1>
        <p className="text-sm text-slate-600">
          Select a doctor, date, and session window (Morning / Evening) to receive your
          serial token.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-700"
        >
          {error}
        </div>
      )}

      {loadingDoctors ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-24 animate-pulse rounded-xl bg-slate-200" />
            ))}
          </div>
          <div className="h-72 animate-pulse rounded-xl bg-slate-200 lg:col-span-2" />
        </div>
      ) : doctors.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          No active doctors found.
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Doctor Cards */}
          <div className="space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Select Doctor
            </h2>
            {doctors.map((doc) => {
              const isSelected = selectedDoctor?.id === doc.id;
              return (
                <button
                  key={doc.id}
                  onClick={() => setSelectedDoctor(doc)}
                  className={`w-full rounded-xl border p-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                    isSelected
                      ? 'border-slate-900 bg-[#0F172A] text-white shadow-md'
                      : 'border-slate-200 bg-white text-slate-900 hover:border-slate-400'
                  }`}
                >
                  <div className="font-bold">{doc.user.fullName}</div>
                  <div
                    className={`text-sm font-medium ${
                      isSelected ? 'text-amber-400' : 'text-slate-600'
                    }`}
                  >
                    {doc.specialty}
                  </div>
                  <div
                    className={`mt-1.5 text-xs ${
                      isSelected ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    Avg. {doc.avgConsultMinutes} mins/patient • {doc.branch}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Session & Booking Form */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {selectedDoctor?.user.fullName}
                </h2>
                <p className="text-sm text-slate-500">{selectedDoctor?.specialty}</p>
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="booking-date" className="text-sm font-medium text-slate-700">
                  Date:
                </label>
                <input
                  id="booking-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="min-h-[40px] rounded-lg border border-slate-300 bg-[#FAF8F5] px-3 py-1.5 text-sm focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
            </div>

            <form onSubmit={handleBook} className="mt-6 space-y-6">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                  1. Choose Session Window
                </label>
                {loadingSessions ? (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div className="h-20 animate-pulse rounded-xl bg-slate-200" />
                    <div className="h-20 animate-pulse rounded-xl bg-slate-200" />
                  </div>
                ) : sessions.length === 0 ? (
                  <div className="mt-3 rounded-xl border border-dashed border-slate-300 bg-[#FAF8F5] p-6 text-center text-sm text-slate-600">
                    এই তারিখে কোনো অ্যাক্টিভ সেশন নেই। অনুগ্রহ করে অন্য তারিখ বেছে নিন।
                  </div>
                ) : (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    {sessions.map((s) => {
                      const active = selectedSession?.id === s.id;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          disabled={!s.isBookable}
                          onClick={() => setSelectedSession(s)}
                          className={`min-h-[68px] rounded-xl border p-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                            !s.isBookable
                              ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400'
                              : active
                              ? 'border-amber-500 bg-[#0F172A] text-white shadow-sm'
                              : 'border-slate-300 bg-[#FAF8F5] text-slate-900 hover:border-slate-900'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-bold">{s.sessionName}</span>
                            {s.isEnded ? (
                              <span className="rounded bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                                Ended
                              </span>
                            ) : s.isFull ? (
                              <span className="rounded bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                                Full
                              </span>
                            ) : (
                              <span
                                className={`text-xs font-semibold ${
                                  active ? 'text-amber-400' : 'text-emerald-700'
                                }`}
                              >
                                {s.remainingSpots} spots left
                              </span>
                            )}
                          </div>
                          <div
                            className={`mt-1 font-mono text-xs ${
                              active ? 'text-slate-300' : 'text-slate-600'
                            }`}
                          >
                            {s.startTime} – {s.endTime} (Cap: {s.capacity})
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                  2. Visit Type (Required)
                </label>
                <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
                  {VISIT_TYPES.map((vt) => (
                    <button
                      key={vt}
                      type="button"
                      onClick={() => setVisitType(vt)}
                      className={`min-h-[44px] rounded-lg border px-3 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                        visitType === vt
                          ? 'border-slate-900 bg-[#0F172A] text-amber-400'
                          : 'border-slate-300 bg-[#FAF8F5] text-slate-800 hover:border-slate-500'
                      }`}
                    >
                      {vt}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="visit-notes"
                  className="block text-xs font-bold uppercase tracking-wider text-slate-500"
                >
                  3. Short Note (Optional)
                </label>
                <input
                  id="visit-notes"
                  type="text"
                  maxLength={500}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder='e.g. "Fever for 3 days" or "Discuss blood test report"'
                  className="mt-2 min-h-[44px] w-full rounded-lg border border-slate-300 bg-[#FAF8F5] px-3 py-2 text-sm focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <button
                type="submit"
                disabled={!selectedSession || !selectedSession.isBookable || submitting}
                className="min-h-[48px] w-full rounded-xl bg-amber-500 px-6 py-3 text-sm font-bold text-slate-950 shadow-sm transition hover:bg-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? 'Assigning Serial Token...' : 'Confirm & Get Serial Token'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
              Serial Token Assigned ✓
            </span>
            <div className="mt-4 rounded-xl bg-[#0F172A] p-4 text-center text-white">
              <div className="text-xs uppercase tracking-widest text-slate-400">
                Your Serial Token
              </div>
              <div className="mt-1 text-5xl font-extrabold text-amber-400">
                #{confirmation.serialNumber}
              </div>
            </div>
            <div className="mt-4 space-y-1.5 text-sm text-slate-700">
              <p>
                <span className="font-semibold text-slate-900">Doctor:</span>{' '}
                {confirmation.doctor.user.fullName}
              </p>
              <p>
                <span className="font-semibold text-slate-900">Session:</span>{' '}
                {confirmation.scheduleSession?.sessionName || 'Session'} •{' '}
                {confirmation.startTime} – {confirmation.endTime}
              </p>
              <p>
                <span className="font-semibold text-slate-900">Date:</span>{' '}
                {confirmation.appointmentDate}
              </p>
              <p>
                <span className="font-semibold text-slate-900">Visit Type:</span>{' '}
                {confirmation.visitType}
              </p>
              {confirmation.notes && (
                <p>
                  <span className="font-semibold text-slate-900">Note:</span>{' '}
                  {confirmation.notes}
                </p>
              )}
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button
                onClick={() => setConfirmation(null)}
                className="min-h-[44px] rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
              <Link
                href="/appointments"
                className="inline-flex min-h-[44px] items-center rounded-lg bg-amber-500 px-5 py-2 text-sm font-bold text-slate-950 hover:bg-amber-400"
              >
                View My Serial
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
