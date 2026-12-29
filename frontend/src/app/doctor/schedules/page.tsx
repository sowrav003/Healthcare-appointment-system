'use client';

import { useEffect, useState, useCallback } from 'react';
import { apiFetch, getDhakaToday } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

interface ScheduleSession {
  id: string;
  sessionDate: string;
  startTime: string;
  endTime: string;
  slotDurationMinutes: number;
  status: 'ACTIVE' | 'CANCELLED';
  cancelReason?: string | null;
  version: number;
  _count: { appointments: number };
}

export default function DoctorSchedulesPage() {
  const { user, loading: authLoading } = useAuth();
  const [sessions, setSessions] = useState<ScheduleSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [sessionDate, setSessionDate] = useState(getDhakaToday());
  const [startTime, setStartTime] = useState('14:00');
  const [endTime, setEndTime] = useState('16:00');
  const [slotDuration, setSlotDuration] = useState(15);

  const [cancelTarget, setCancelTarget] = useState<ScheduleSession | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const fetchSchedules = useCallback(async () => {
    try {
      const res = await apiFetch<{ sessions: ScheduleSession[] }>('/schedules');
      setSessions(res.sessions);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load schedules');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!user || user.role !== 'DOCTOR') {
      setLoading(false);
      return;
    }
    fetchSchedules();
  }, [user, authLoading, fetchSchedules]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    try {
      await apiFetch('/schedules', {
        method: 'POST',
        body: JSON.stringify({
          sessionDate,
          startTime,
          endTime,
          slotDurationMinutes: Number(slotDuration),
        }),
      });
      setSuccessMsg('Schedule session created.');
      await fetchSchedules();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create schedule');
    }
  };

  const handleCancelSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await apiFetch<{ affectedCount: number }>(
        `/schedules/${cancelTarget.id}/cancel`,
        {
          method: 'POST',
          body: JSON.stringify({ reason: cancelReason }),
        }
      );
      setSuccessMsg(
        `Schedule cancelled. ${res.affectedCount} affected patient(s) notified automatically.`
      );
      setCancelTarget(null);
      setCancelReason('');
      await fetchSchedules();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cancel schedule');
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

  if (!user || user.role !== 'DOCTOR') {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        Access restricted to Doctor accounts.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">My Schedule Sessions</h1>
        <p className="text-sm text-slate-600">
          Create or cancel schedule sessions. Cancelling a session automatically notifies
          all affected patients.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          {error}
        </div>
      )}
      {successMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-800">
          {successMsg}
        </div>
      )}

      <form
        onSubmit={handleCreate}
        className="grid gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-5"
      >
        <div>
          <label className="block text-xs font-semibold text-slate-600">Date</label>
          <input
            type="date"
            required
            value={sessionDate}
            onChange={(e) => setSessionDate(e.target.value)}
            className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-[#FAF8F5] px-3 py-1.5 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600">Start Time</label>
          <input
            type="time"
            required
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
            className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-[#FAF8F5] px-3 py-1.5 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600">End Time</label>
          <input
            type="time"
            required
            value={endTime}
            onChange={(e) => setEndTime(e.target.value)}
            className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-[#FAF8F5] px-3 py-1.5 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600">
            Slot (mins)
          </label>
          <input
            type="number"
            min={5}
            max={120}
            required
            value={slotDuration}
            onChange={(e) => setSlotDuration(Number(e.target.value))}
            className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-[#FAF8F5] px-3 py-1.5 text-sm"
          />
        </div>
        <div className="flex items-end">
          <button
            type="submit"
            className="min-h-[40px] w-full rounded-lg bg-amber-500 py-2 text-sm font-bold text-slate-950 hover:bg-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
          >
            Add Session
          </button>
        </div>
      </form>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-100/80 text-[11px] font-bold uppercase tracking-wider text-slate-600">
            <tr>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Time</th>
              <th className="px-4 py-3">Slot</th>
              <th className="px-4 py-3">Booked</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {sessions.map((s) => (
              <tr key={s.id} className="hover:bg-[#FAF8F5]">
                <td className="px-4 py-3 font-semibold text-slate-900">{s.sessionDate}</td>
                <td className="px-4 py-3 font-mono text-xs text-slate-700">
                  {s.startTime}–{s.endTime}
                </td>
                <td className="px-4 py-3 text-slate-600">{s.slotDurationMinutes}m</td>
                <td className="px-4 py-3 font-semibold text-slate-800">
                  {s._count.appointments}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-md px-2.5 py-1 text-xs font-bold ${
                      s.status === 'ACTIVE'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-red-100 text-red-700'
                    }`}
                  >
                    {s.status}
                  </span>
                  {s.cancelReason && (
                    <div className="mt-1 text-xs text-slate-500">
                      Reason: {s.cancelReason}
                    </div>
                  )}
                </td>
                <td className="px-4 py-3 text-right">
                  {s.status === 'ACTIVE' && (
                    <button
                      onClick={() => setCancelTarget(s)}
                      className="min-h-[36px] rounded-lg border border-red-200 bg-red-50 px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-100"
                    >
                      Cancel Session
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleCancelSession}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"
          >
            <h3 className="text-lg font-bold text-slate-900">
              Cancel Schedule ({cancelTarget.sessionDate} {cancelTarget.startTime})
            </h3>
            <p className="mt-1 text-sm text-slate-600">
              All booked patients in this session will be marked{' '}
              <code>RESCHEDULE_REQUIRED</code> and notified automatically.
            </p>
            <div className="mt-4">
              <label className="block text-sm font-medium text-slate-700">
                Reason for cancellation
              </label>
              <input
                type="text"
                required
                minLength={3}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="e.g. Emergency surgery"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-[#FAF8F5] px-3 py-2 text-sm"
              />
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setCancelTarget(null);
                  setCancelReason('');
                }}
                className="min-h-[40px] rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
              >
                Back
              </button>
              <button
                type="submit"
                className="min-h-[40px] rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700"
              >
                Confirm Cancel
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
