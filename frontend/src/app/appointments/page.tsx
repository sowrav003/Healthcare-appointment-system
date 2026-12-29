'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

interface AppointmentItem {
  id: string;
  appointmentDate: string;
  startTime: string;
  endTime: string;
  serialNumber: number;
  visitType: string;
  notes?: string | null;
  status: string;
  doctor: {
    specialty: string;
    user: { fullName: string };
  };
  scheduleSession?: {
    sessionName: string;
    startTime: string;
    endTime: string;
  };
  queue: {
    patientsAhead: number;
    currentServingSerial: number | null;
    nextEligibleSerial: number | null;
    estimatedWaitMinutes: number;
  };
}

export default function MyAppointmentsPage() {
  const { user, loading: authLoading } = useAuth();
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const fetchAppointments = useCallback(async () => {
    try {
      const res = await apiFetch<{ appointments: AppointmentItem[] }>('/appointments/my');
      setAppointments(res.appointments);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load appointments');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!user || user.role !== 'PATIENT') {
      setLoading(false);
      return;
    }

    fetchAppointments();
    const interval = setInterval(fetchAppointments, 5000);
    return () => clearInterval(interval);
  }, [user, authLoading, fetchAppointments]);

  const handleCancel = async (id: string) => {
    setCancellingId(id);
    setError(null);
    try {
      await apiFetch(`/appointments/${id}/cancel`, { method: 'PATCH' });
      await fetchAppointments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cancel appointment');
    } finally {
      setCancellingId(null);
    }
  };

  if (authLoading || loading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-48 animate-pulse rounded-lg bg-slate-200" />
        <div className="h-52 animate-pulse rounded-2xl bg-slate-200" />
      </div>
    );
  }

  if (!user || user.role !== 'PATIENT') {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
        <p className="text-sm text-slate-600">
          Please sign in as a Patient to view your serial tickets.
        </p>
        <Link
          href="/login"
          className="mt-4 inline-flex min-h-[44px] items-center rounded-lg bg-amber-500 px-5 py-2 text-sm font-bold text-slate-950"
        >
          Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            আমার সিরিয়াল (My Appointments)
          </h1>
          <p className="text-sm text-slate-600">
            Live queue status updates automatically every 5 seconds.
          </p>
        </div>
        <Link
          href="/doctors"
          className="inline-flex min-h-[44px] items-center rounded-lg bg-amber-500 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-amber-400"
        >
          Book New Slot
        </Link>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      {appointments.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          আপনার কোনো অ্যাপয়েন্টমেন্ট নেই। নতুন স্লট বুক করতে &ldquo;Book New Slot&rdquo; বাটনে ক্লিক করুন।
        </div>
      ) : (
        <div className="grid gap-5">
          {appointments.map((appt) => {
            const canCancel =
              appt.status === 'BOOKED' || appt.status === 'RESCHEDULE_REQUIRED';
            const isActiveQueue =
              appt.status === 'BOOKED' ||
              appt.status === 'CHECKED_IN' ||
              appt.status === 'IN_CONSULTATION';

            return (
              <div
                key={appt.id}
                className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
              >
                <div className="grid md:grid-cols-12">
                  {/* Left Ticket Stub: Biggest Element = My Serial */}
                  <div className="flex flex-col items-center justify-center bg-[#0F172A] p-6 text-center text-white md:col-span-4">
                    <span className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
                      My Serial
                    </span>
                    <div className="mt-1 text-6xl font-extrabold tracking-tight text-amber-400">
                      #{appt.serialNumber}
                    </div>
                    <span
                      className={`mt-3 rounded-full px-3 py-1 text-xs font-bold ${
                        appt.status === 'RESCHEDULE_REQUIRED'
                          ? 'bg-amber-500/20 text-amber-300'
                          : appt.status === 'CANCELLED' || appt.status === 'NO_SHOW'
                          ? 'bg-red-500/20 text-red-300'
                          : appt.status === 'COMPLETED'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-slate-800 text-slate-200'
                      }`}
                    >
                      {appt.status}
                    </span>
                  </div>

                  {/* Right Ticket Body */}
                  <div className="flex flex-col justify-between p-6 md:col-span-8">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <h2 className="text-lg font-bold text-slate-900">
                          {appt.doctor.user.fullName}
                        </h2>
                        <p className="text-sm text-slate-600">
                          {appt.doctor.specialty} • {appt.appointmentDate} •{' '}
                          {appt.scheduleSession?.sessionName || 'Session'} (
                          {appt.startTime} – {appt.endTime})
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                          <span className="rounded-md bg-slate-100 px-2.5 py-1 font-semibold text-slate-800">
                            {appt.visitType}
                          </span>
                          {appt.notes && (
                            <span className="text-slate-600">
                              Note: {appt.notes}
                            </span>
                          )}
                        </div>
                      </div>

                      {canCancel && (
                        <button
                          onClick={() => handleCancel(appt.id)}
                          disabled={cancellingId === appt.id}
                          className="min-h-[40px] rounded-lg border border-red-200 bg-red-50 px-3.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 disabled:opacity-60"
                        >
                          {cancellingId === appt.id ? 'Cancelling...' : 'Cancel'}
                        </button>
                      )}
                    </div>

                    {isActiveQueue && (
                      <div className="mt-5 grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-[#FAF8F5] p-4 sm:grid-cols-4">
                        <div>
                          <div className="text-[11px] font-semibold uppercase text-slate-500">
                            Patients Ahead
                          </div>
                          <div className="mt-1 text-2xl font-bold text-slate-900">
                            {appt.queue.patientsAhead}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] font-semibold uppercase text-slate-500">
                            Now Serving
                          </div>
                          <div className="mt-1 text-lg font-bold text-amber-600 sm:text-2xl">
                            {appt.queue.currentServingSerial !== null
                              ? `#${appt.queue.currentServingSerial}`
                              : 'Queue not started yet'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] font-semibold uppercase text-slate-500">
                            Next Checked-In
                          </div>
                          <div className="mt-1 text-lg font-bold text-slate-900 sm:text-2xl">
                            {appt.queue.nextEligibleSerial !== null
                              ? `#${appt.queue.nextEligibleSerial}`
                              : 'Queue not started yet'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] font-semibold uppercase text-slate-500">
                            Est. Wait
                          </div>
                          <div className="mt-1 text-2xl font-bold text-slate-900">
                            ~{appt.queue.estimatedWaitMinutes}m
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <footer className="border-t border-slate-200 pt-6 text-center text-xs text-slate-500">
        CareQueue • Live serial updates every 5 seconds • All times in Asia/Dhaka
      </footer>
    </div>
  );
}
