'use client';

import { useEffect, useState, useCallback } from 'react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

interface Doctor {
  id: string;
  specialty: string;
  user: { fullName: string };
}

interface QueueAppointment {
  id: string;
  serialNumber: number;
  startTime: string;
  endTime: string;
  visitType: string;
  notes?: string | null;
  status: string;
  patient: { fullName: string; phone?: string | null };
  doctor: { user: { fullName: string } };
}

const STATUS_CHIP: Record<string, string> = {
  BOOKED: 'bg-slate-100 text-slate-800',
  CHECKED_IN: 'bg-amber-100 text-amber-900',
  IN_CONSULTATION: 'bg-[#0F172A] text-amber-400',
  COMPLETED: 'bg-emerald-100 text-emerald-800',
  CANCELLED: 'bg-red-100 text-red-700',
  NO_SHOW: 'bg-red-100 text-red-700',
  RESCHEDULE_REQUIRED: 'bg-amber-100 text-amber-900',
};

export default function ReceptionistQueuePage() {
  const { user, loading: authLoading } = useAuth();
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [selectedDoctorId, setSelectedDoctorId] = useState<string>('');
  const [appointments, setAppointments] = useState<QueueAppointment[]>([]);
  const [currentServing, setCurrentServing] = useState<number | null>(null);
  const [nextEligible, setNextEligible] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ doctors: Doctor[] }>('/doctors')
      .then((res) => {
        setDoctors(res.doctors);
        if (res.doctors.length > 0 && !selectedDoctorId) {
          setSelectedDoctorId(res.doctors[0].id);
        }
      })
      .catch(() => {});
  }, [selectedDoctorId]);

  const fetchQueue = useCallback(async () => {
    try {
      const query = selectedDoctorId ? `?doctorId=${selectedDoctorId}` : '';
      const res = await apiFetch<{
        currentServingSerial: number | null;
        nextEligibleSerial: number | null;
        appointments: QueueAppointment[];
      }>(`/queue/today${query}`);
      setAppointments(res.appointments);
      setCurrentServing(res.currentServingSerial);
      setNextEligible(res.nextEligibleSerial);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load queue');
    } finally {
      setLoading(false);
    }
  }, [selectedDoctorId]);

  useEffect(() => {
    if (authLoading) return;
    if (!user || !['RECEPTIONIST', 'DOCTOR', 'ADMIN'].includes(user.role)) {
      setLoading(false);
      return;
    }

    fetchQueue();
    const interval = setInterval(fetchQueue, 5000);
    return () => clearInterval(interval);
  }, [user, authLoading, fetchQueue]);

  const updateStatus = async (appointmentId: string, status: string) => {
    setUpdatingId(appointmentId);
    setError(null);
    try {
      await apiFetch(`/queue/${appointmentId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await fetchQueue();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status');
    } finally {
      setUpdatingId(null);
    }
  };

  if (authLoading || loading) {
    return (
      <div className="space-y-4">
        <div className="h-24 animate-pulse rounded-xl bg-slate-200" />
        <div className="h-64 animate-pulse rounded-xl bg-slate-200" />
      </div>
    );
  }

  if (!user || !['RECEPTIONIST', 'DOCTOR', 'ADMIN'].includes(user.role)) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        Access restricted to Receptionist, Doctor, or Admin accounts.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Front-Desk Queue Board (Today)
          </h1>
          <p className="text-xs text-slate-500">
            Auto-refreshes every 5 seconds • Asia/Dhaka
          </p>
        </div>

        <select
          aria-label="Filter by doctor"
          value={selectedDoctorId}
          onChange={(e) => setSelectedDoctorId(e.target.value)}
          className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
        >
          <option value="">All Doctors</option>
          {doctors.map((d) => (
            <option key={d.id} value={d.id}>
              {d.user.fullName} ({d.specialty})
            </option>
          ))}
        </select>
      </div>

      {/* Dense Front-Desk Status Bar */}
      <div className="grid grid-cols-3 gap-3 rounded-xl bg-[#0F172A] p-4 text-white shadow-sm">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Now Serving
          </div>
          <div className="mt-0.5 text-xl font-extrabold text-amber-400 sm:text-3xl">
            {currentServing !== null ? `#${currentServing}` : 'Queue not started yet'}
          </div>
        </div>
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Next Checked-In
          </div>
          <div className="mt-0.5 text-xl font-extrabold text-white sm:text-3xl">
            {nextEligible !== null ? `#${nextEligible}` : 'Queue not started yet'}
          </div>
        </div>
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Total Today
          </div>
          <div className="mt-0.5 text-3xl font-extrabold text-slate-200">
            {appointments.length}
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      {appointments.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          আজকের জন্য কোনো অ্যাপয়েন্টমেন্ট নেই।
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-100/80 text-[11px] font-bold uppercase tracking-wider text-slate-600">
              <tr>
                <th className="px-4 py-3">Serial</th>
                <th className="px-4 py-3">Patient</th>
                <th className="px-4 py-3">Visit Type &amp; Note</th>
                <th className="px-4 py-3">Doctor</th>
                <th className="px-4 py-3">Session</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {appointments.map((appt) => (
                <tr key={appt.id} className="hover:bg-[#FAF8F5]">
                  <td className="px-4 py-3 text-base font-extrabold text-slate-900">
                    #{appt.serialNumber}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">
                      {appt.patient.fullName}
                    </div>
                    <div className="text-xs text-slate-500">
                      {appt.patient.phone || 'No phone'}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className="inline-block rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-800">
                      {appt.visitType}
                    </span>
                    {appt.notes && (
                      <div className="mt-1 max-w-xs truncate text-xs text-slate-600">
                        {appt.notes}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    {appt.doctor.user.fullName}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600">
                    {appt.startTime}–{appt.endTime}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-block rounded-md px-2.5 py-1 text-xs font-bold ${
                        STATUS_CHIP[appt.status] || 'bg-slate-100 text-slate-800'
                      }`}
                    >
                      {appt.status}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap justify-end gap-2">
                      {appt.status === 'BOOKED' && (
                        <>
                          <button
                            disabled={updatingId === appt.id}
                            onClick={() => updateStatus(appt.id, 'CHECKED_IN')}
                            className="min-h-[36px] rounded-md bg-[#0F172A] px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                          >
                            Check In
                          </button>
                          <button
                            disabled={updatingId === appt.id}
                            onClick={() => updateStatus(appt.id, 'NO_SHOW')}
                            className="min-h-[36px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            No-Show
                          </button>
                        </>
                      )}
                      {appt.status === 'CHECKED_IN' && (
                        <>
                          <button
                            disabled={updatingId === appt.id}
                            onClick={() => updateStatus(appt.id, 'IN_CONSULTATION')}
                            className="min-h-[36px] rounded-md bg-amber-500 px-3.5 py-1.5 text-xs font-extrabold text-slate-950 shadow-sm hover:bg-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                          >
                            Call Next
                          </button>
                          <button
                            disabled={updatingId === appt.id}
                            onClick={() => updateStatus(appt.id, 'NO_SHOW')}
                            className="min-h-[36px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            No-Show
                          </button>
                        </>
                      )}
                      {appt.status === 'IN_CONSULTATION' && (
                        <button
                          disabled={updatingId === appt.id}
                          onClick={() => updateStatus(appt.id, 'COMPLETED')}
                          className="min-h-[36px] rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                        >
                          Complete
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
