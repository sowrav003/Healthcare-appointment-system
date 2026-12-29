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

interface SessionInfo {
  id: string;
  startTime: string;
  endTime: string;
}

interface Slot {
  scheduleSessionId: string;
  startTime: string;
  endTime: string;
  isPast?: boolean;
  isAvailable: boolean;
}

interface BookedConfirmation {
  id: string;
  appointmentDate: string;
  startTime: string;
  endTime: string;
  serialNumber: number;
  doctor: {
    user: { fullName: string };
  };
}

export default function DoctorsPage() {
  const { user } = useAuth();
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [selectedDoctor, setSelectedDoctor] = useState<Doctor | null>(null);
  const [date, setDate] = useState(getDhakaToday());
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [loadingDoctors, setLoadingDoctors] = useState(true);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [bookingSlot, setBookingSlot] = useState<string | null>(null);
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
    setLoadingSlots(true);
    setError(null);
    apiFetch<{ sessions: SessionInfo[]; slots: Slot[] }>(
      `/doctors/${selectedDoctor.id}/availability?date=${date}`
    )
      .then((res) => {
        setSessions(res.sessions || []);
        setSlots(res.slots);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoadingSlots(false));
  }, [selectedDoctor, date]);

  const handleBook = async (slot: Slot) => {
    if (!selectedDoctor) return;
    if (!user) {
      setError('বুকিং করতে অনুগ্রহ করে Patient হিসেবে Sign In করুন। (Please sign in as a Patient to book.)');
      return;
    }
    if (user.role !== 'PATIENT') {
      setError('শুধুমাত্র Patient অ্যাকাউন্ট থেকে স্লট বুক করা যাবে। (Only Patient accounts can book slots here.)');
      return;
    }

    setError(null);
    setBookingSlot(slot.startTime);
    const idempotencyKey = `book-${selectedDoctor.id}-${date}-${slot.startTime}-${Date.now()}`;

    try {
      const res = await apiFetch<{ appointment: BookedConfirmation }>('/appointments', {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify({
          doctorId: selectedDoctor.id,
          appointmentDate: date,
          startTime: slot.startTime,
        }),
      });
      setConfirmation(res.appointment);
      const avail = await apiFetch<{ sessions: SessionInfo[]; slots: Slot[] }>(
        `/doctors/${selectedDoctor.id}/availability?date=${date}`
      );
      setSessions(avail.sessions || []);
      setSlots(avail.slots);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setError(
          'এই স্লটটি ইতিমধ্যে অন্য একজন বুক করে ফেলেছেন! অনুগ্রহ করে অন্য একটি সময় বেছে নিন। (This slot was just booked by another patient.)'
        );
      } else {
        setError(err instanceof Error ? err.message : 'Booking failed');
      }
    } finally {
      setBookingSlot(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          ডাক্তার ও সময় নির্বাচন করুন (Book a Slot)
        </h1>
        <p className="text-sm text-slate-600">
          Select a doctor and date (Asia/Dhaka) to claim your serial number.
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
          <div className="h-64 animate-pulse rounded-xl bg-slate-200 lg:col-span-2" />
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

          {/* Slot Picker */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {selectedDoctor?.user.fullName}
                </h2>
                <p className="text-sm text-slate-500">
                  {selectedDoctor?.specialty}
                  {sessions.length > 0 &&
                    ` • Session: ${sessions
                      .map((s) => `${s.startTime}–${s.endTime}`)
                      .join(', ')}`}
                </p>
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

            <div className="mt-6">
              {loadingSlots ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                    <div key={i} className="h-11 animate-pulse rounded-lg bg-slate-200" />
                  ))}
                </div>
              ) : slots.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-[#FAF8F5] p-8 text-center text-sm text-slate-600">
                  এই তারিখে কোনো অ্যাক্টিভ সেশন নেই। অনুগ্রহ করে অন্য তারিখ বেছে নিন।
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                  {slots.map((slot) => (
                    <button
                      key={slot.startTime}
                      disabled={!slot.isAvailable || bookingSlot !== null}
                      onClick={() => handleBook(slot)}
                      className={`min-h-[44px] rounded-lg border px-3 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                        slot.isAvailable
                          ? 'border-slate-300 bg-[#FAF8F5] text-slate-900 hover:border-amber-500 hover:bg-amber-500 hover:text-slate-950'
                          : 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 line-through'
                      }`}
                    >
                      {bookingSlot === slot.startTime
                        ? 'Booking...'
                        : slot.isPast
                        ? `${slot.startTime} (Passed)`
                        : `${slot.startTime} - ${slot.endTime}`}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
              Booking Confirmed ✓
            </span>
            <div className="mt-4 rounded-xl bg-[#0F172A] p-4 text-center text-white">
              <div className="text-xs uppercase tracking-widest text-slate-400">
                Your Serial Number
              </div>
              <div className="mt-1 text-5xl font-extrabold text-amber-400">
                #{confirmation.serialNumber}
              </div>
            </div>
            <div className="mt-4 space-y-2 text-sm text-slate-700">
              <p>
                <span className="font-semibold text-slate-900">Doctor:</span>{' '}
                {confirmation.doctor.user.fullName}
              </p>
              <p>
                <span className="font-semibold text-slate-900">Date:</span>{' '}
                {confirmation.appointmentDate}
              </p>
              <p>
                <span className="font-semibold text-slate-900">Time:</span>{' '}
                {confirmation.startTime} - {confirmation.endTime}
              </p>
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
