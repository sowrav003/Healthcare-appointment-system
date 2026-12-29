'use client';

import { useEffect, useState, useCallback } from 'react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

interface Summary {
  date: string;
  todayAppointments: number;
  checkedInCount: number;
  completedCount: number;
  cancelledCount: number;
  scheduleChangesCount: number;
}

interface AdminDoctor {
  id: string;
  specialty: string;
  avgConsultMinutes: number;
  isActive: boolean;
  user: {
    fullName: string;
    email: string;
  };
}

export default function AdminDashboardPage() {
  const { user, loading: authLoading } = useAuth();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [doctors, setDoctors] = useState<AdminDoctor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [avgConsultMinutes, setAvgConsultMinutes] = useState(15);

  const fetchData = useCallback(async () => {
    try {
      const [sumRes, docRes] = await Promise.all([
        apiFetch<Summary>('/admin/summary'),
        apiFetch<{ doctors: AdminDoctor[] }>('/admin/doctors'),
      ]);
      setSummary(sumRes);
      setDoctors(docRes.doctors);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admin data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!user || user.role !== 'ADMIN') {
      setLoading(false);
      return;
    }
    fetchData();
  }, [user, authLoading, fetchData]);

  const handleCreateDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/admin/doctors', {
        method: 'POST',
        body: JSON.stringify({
          fullName,
          email,
          specialty,
          avgConsultMinutes: Number(avgConsultMinutes),
        }),
      });
      setFullName('');
      setEmail('');
      setSpecialty('');
      await fetchData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create doctor');
    }
  };

  const toggleActive = async (doc: AdminDoctor) => {
    try {
      await apiFetch(`/admin/doctors/${doc.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !doc.isActive }),
      });
      await fetchData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update doctor');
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

  if (!user || user.role !== 'ADMIN') {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        Access restricted to Admin accounts.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Admin Dashboard</h1>
        <p className="text-sm text-slate-600">
          Real-time database operational summary ({summary?.date}) and doctor management.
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

      {summary && (
        <div className="grid grid-cols-2 gap-3 rounded-xl bg-[#0F172A] p-5 text-white sm:grid-cols-5">
          <div>
            <div className="text-[11px] font-bold uppercase text-slate-400">
              Today&apos;s Total
            </div>
            <div className="mt-1 text-2xl font-extrabold text-white">
              {summary.todayAppointments}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-bold uppercase text-slate-400">
              Checked In
            </div>
            <div className="mt-1 text-2xl font-extrabold text-amber-400">
              {summary.checkedInCount}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-bold uppercase text-slate-400">
              Completed
            </div>
            <div className="mt-1 text-2xl font-extrabold text-emerald-400">
              {summary.completedCount}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-bold uppercase text-slate-400">
              Cancelled
            </div>
            <div className="mt-1 text-2xl font-extrabold text-red-400">
              {summary.cancelledCount}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-bold uppercase text-slate-400">
              Schedule Changes
            </div>
            <div className="mt-1 text-2xl font-extrabold text-amber-300">
              {summary.scheduleChangesCount}
            </div>
          </div>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-base font-bold text-slate-900">Add New Doctor</h2>
        <form onSubmit={handleCreateDoctor} className="mt-4 grid gap-3 sm:grid-cols-5">
          <input
            type="text"
            required
            placeholder="Full Name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="min-h-[40px] rounded-lg border border-slate-300 bg-[#FAF8F5] px-3 py-2 text-sm"
          />
          <input
            type="email"
            required
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="min-h-[40px] rounded-lg border border-slate-300 bg-[#FAF8F5] px-3 py-2 text-sm"
          />
          <input
            type="text"
            required
            placeholder="Specialty"
            value={specialty}
            onChange={(e) => setSpecialty(e.target.value)}
            className="min-h-[40px] rounded-lg border border-slate-300 bg-[#FAF8F5] px-3 py-2 text-sm"
          />
          <input
            type="number"
            min={5}
            max={120}
            required
            placeholder="Avg Mins"
            value={avgConsultMinutes}
            onChange={(e) => setAvgConsultMinutes(Number(e.target.value))}
            className="min-h-[40px] rounded-lg border border-slate-300 bg-[#FAF8F5] px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="min-h-[40px] rounded-lg bg-amber-500 py-2 text-sm font-bold text-slate-950 hover:bg-amber-400"
          >
            Create Doctor
          </button>
        </form>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-100/80 text-[11px] font-bold uppercase tracking-wider text-slate-600">
            <tr>
              <th className="px-4 py-3">Doctor</th>
              <th className="px-4 py-3">Specialty</th>
              <th className="px-4 py-3">Avg. Consult</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {doctors.map((d) => (
              <tr key={d.id} className="hover:bg-[#FAF8F5]">
                <td className="px-4 py-3">
                  <div className="font-semibold text-slate-900">{d.user.fullName}</div>
                  <div className="text-xs text-slate-500">{d.user.email}</div>
                </td>
                <td className="px-4 py-3 text-slate-700">{d.specialty}</td>
                <td className="px-4 py-3 text-slate-600">{d.avgConsultMinutes} mins</td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-md px-2.5 py-1 text-xs font-bold ${
                      d.isActive
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {d.isActive ? 'ACTIVE' : 'INACTIVE'}
                  </span>
                </td>
                <td className="px-4 py-3 text-right">
                  <button
                    onClick={() => toggleActive(d)}
                    className="min-h-[36px] rounded-lg border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    {d.isActive ? 'Deactivate' : 'Activate'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
