'use client';

import { useEffect, useState, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiFetch, ApiError, getDhakaToday } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

interface SessionItem {
  id: string;
  sessionName: string;
  sessionDate: string;
  startTime: string;
  endTime: string;
  capacity: number;
  lastSerial: number;
  bookedCount: number;
  remainingSpots: number;
  isFull: boolean;
  isEnded: boolean;
  isBookable: boolean;
  currentServingSerial: number | null;
}

interface Doctor {
  id: string;
  specialty: string;
  qualifications: string;
  experienceYears: number;
  consultationFee: number;
  chamberName: string;
  chamberAddress: string;
  about: string;
  avgConsultMinutes: number;
  branch: string;
  isSittingToday: boolean;
  currentServingSerial: number | null;
  todaySessions: { id: string; sessionName: string; startTime: string; endTime: string }[];
  user: {
    id: string;
    fullName: string;
    email: string;
  };
}

interface BookedConfirmation {
  id: string;
  appointmentDate: string;
  startTime: string;
  endTime: string;
  serialNumber: number;
  referenceCode: string;
  visitType: string;
  patientType: string;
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
  {
    value: 'New Problem',
    helper: 'First-time consultation for a new symptom or illness',
  },
  {
    value: 'Report Discussion',
    helper: 'Review lab tests, X-ray, ECG, or diagnostic reports',
  },
  {
    value: 'Follow-up / Progress',
    helper: 'Routine check-up or ongoing medication adjustment',
  },
] as const;

const DRAFT_STORAGE_KEY = 'carequeue_booking_draft';

function getNext7Days(startYmd: string): { date: string; weekday: string; dayNum: string }[] {
  const base = new Date(`${startYmd}T00:00:00Z`).getTime();
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(base + i * 86400000);
    return {
      date: d.toISOString().slice(0, 10),
      weekday: i === 0 ? 'Today' : weekdays[d.getUTCDay()],
      dayNum: d.toISOString().slice(8, 10),
    };
  });
}

function getInitials(name: string): string {
  return name
    .replace(/^Dr\.\s*/i, '')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');
}

export default function DoctorsPage() {
  const { user } = useAuth();
  const router = useRouter();
  const today = useMemo(() => getDhakaToday(), []);
  const next7Days = useMemo(() => getNext7Days(today), [today]);

  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [selectedDoctor, setSelectedDoctor] = useState<Doctor | null>(null);
  const [sessions7Days, setSessions7Days] = useState<SessionItem[]>([]);
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [selectedSession, setSelectedSession] = useState<SessionItem | null>(null);

  // Step 1
  const [patientType, setPatientType] = useState<'New Patient' | 'Old Patient'>('New Patient');
  const [visitType, setVisitType] = useState<string>('New Problem');
  const [notes, setNotes] = useState<string>('');

  // Step 3
  const [patientName, setPatientName] = useState<string>('');
  const [patientPhone, setPatientPhone] = useState<string>('');
  const [patientAge, setPatientAge] = useState<string>('');
  const [patientGender, setPatientGender] = useState<string>('');

  const [loadingDoctors, setLoadingDoctors] = useState(true);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [confirmation, setConfirmation] = useState<BookedConfirmation | null>(null);

  // Prefill patient info when logged in
  useEffect(() => {
    if (user) {
      setPatientName((prev) => prev || user.fullName || '');
      setPatientPhone((prev) => prev || user.phone || '');
    }
  }, [user]);

  // Load doctors + restore draft if returning from login
  useEffect(() => {
    apiFetch<{ doctors: Doctor[] }>('/doctors')
      .then((res) => {
        setDoctors(res.doctors);
        if (res.doctors.length > 0) {
          const rawDraft =
            typeof window !== 'undefined'
              ? sessionStorage.getItem(DRAFT_STORAGE_KEY)
              : null;
          if (rawDraft) {
            try {
              const draft = JSON.parse(rawDraft);
              const matchedDoc = res.doctors.find((d) => d.id === draft.doctorId);
              setSelectedDoctor(matchedDoc || res.doctors[0]);
              if (draft.selectedDate) setSelectedDate(draft.selectedDate);
              if (draft.patientType) setPatientType(draft.patientType);
              if (draft.visitType) setVisitType(draft.visitType);
              if (draft.notes) setNotes(draft.notes);
              if (draft.patientName) setPatientName(draft.patientName);
              if (draft.patientPhone) setPatientPhone(draft.patientPhone);
              if (draft.patientAge) setPatientAge(draft.patientAge);
              if (draft.patientGender) setPatientGender(draft.patientGender);
            } catch {
              setSelectedDoctor(res.doctors[0]);
            }
          } else {
            setSelectedDoctor(res.doctors[0]);
          }
        }
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoadingDoctors(false));
  }, []);

  // Load 7-day sessions for selected doctor
  useEffect(() => {
    if (!selectedDoctor) return;
    setLoadingSessions(true);
    setError(null);
    apiFetch<{ sessions: SessionItem[] }>(`/doctors/${selectedDoctor.id}/availability`)
      .then((res) => {
        const list = res.sessions || [];
        setSessions7Days(list);

        // If draft has a sessionId, restore it
        const rawDraft =
          typeof window !== 'undefined'
            ? sessionStorage.getItem(DRAFT_STORAGE_KEY)
            : null;
        if (rawDraft) {
          try {
            const draft = JSON.parse(rawDraft);
            const matched = list.find((s) => s.id === draft.sessionId);
            if (matched) {
              setSelectedDate(matched.sessionDate);
              setSelectedSession(matched);
              sessionStorage.removeItem(DRAFT_STORAGE_KEY);
              return;
            }
          } catch {
            // ignore
          }
        }

        const daySessions = list.filter((s) => s.sessionDate === selectedDate);
        const firstBookable = daySessions.find((s) => s.isBookable) || null;
        setSelectedSession(firstBookable);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoadingSessions(false));
  }, [selectedDoctor]);

  const sittingDates = useMemo(
    () => new Set(sessions7Days.map((s) => s.sessionDate)),
    [sessions7Days]
  );

  const sessionsForSelectedDate = useMemo(
    () => sessions7Days.filter((s) => s.sessionDate === selectedDate),
    [sessions7Days, selectedDate]
  );

  const handleDateSelect = (dateStr: string) => {
    setSelectedDate(dateStr);
    const dayList = sessions7Days.filter((s) => s.sessionDate === dateStr);
    setSelectedSession(dayList.find((s) => s.isBookable) || null);
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDoctor) return;

    const errs: Record<string, string> = {};
    if (!selectedSession || !selectedSession.isBookable) {
      errs.session = 'Please select an available session.';
    }
    if (!patientName.trim()) {
      errs.patientName = 'Patient name is required.';
    }
    if (!patientPhone.trim()) {
      errs.patientPhone = 'Mobile number is required.';
    }
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    if (!user) {
      // Preserve full selection across login/register
      sessionStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({
          doctorId: selectedDoctor.id,
          selectedDate,
          sessionId: selectedSession!.id,
          patientType,
          visitType,
          notes,
          patientName,
          patientPhone,
          patientAge,
          patientGender,
        })
      );
      router.push('/login?redirect=/doctors');
      return;
    }

    if (user.role !== 'PATIENT') {
      setError('Only Patient accounts can book a serial.');
      return;
    }

    setError(null);
    setSubmitting(true);
    const idempotencyKey = `book-${selectedSession!.id}-${Date.now()}`;

    try {
      const res = await apiFetch<{ appointment: BookedConfirmation }>('/appointments', {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify({
          scheduleSessionId: selectedSession!.id,
          patientType,
          visitType,
          notes: notes.trim() || undefined,
          patientName: patientName.trim(),
          patientPhone: patientPhone.trim(),
          patientAge: patientAge ? Number(patientAge) : undefined,
          patientGender: patientGender || undefined,
        }),
      });
      setConfirmation(res.appointment);
      setNotes('');
      // Refresh 7-day sessions
      const avail = await apiFetch<{ sessions: SessionItem[] }>(
        `/doctors/${selectedDoctor.id}/availability`
      );
      setSessions7Days(avail.sessions || []);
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

  if (loadingDoctors) {
    return (
      <div className="space-y-6">
        <div className="h-44 animate-pulse rounded-2xl bg-slate-200" />
        <div className="h-96 animate-pulse rounded-2xl bg-slate-200" />
      </div>
    );
  }

  if (!selectedDoctor) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        No active doctors available right now.
      </div>
    );
  }

  const relatedDoctors = doctors.filter((d) => d.id !== selectedDoctor.id);

  return (
    <div className="space-y-10">
      {/* 1. Doctor Profile Header */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
          <div className="flex items-start gap-4 sm:gap-5">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-[#0F172A] text-xl font-extrabold text-amber-400 sm:h-20 sm:w-20 sm:text-2xl">
              {getInitials(selectedDoctor.user.fullName)}
            </div>
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
                  {selectedDoctor.user.fullName}
                </h1>
                <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                  ✓ Verified
                </span>
                {selectedDoctor.isSittingToday ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
                    Available today
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                    Not sitting today
                  </span>
                )}
              </div>
              <p className="text-sm font-semibold text-slate-700">
                {selectedDoctor.specialty} • {selectedDoctor.experienceYears} years experience
              </p>
              <p className="text-xs text-slate-600">{selectedDoctor.qualifications}</p>
              <p className="max-w-2xl pt-1 text-sm text-slate-600">
                {selectedDoctor.about}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-col gap-2 rounded-xl border border-slate-200 bg-[#FAF8F5] p-4 text-sm md:w-64">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">Consultation Fee</span>
              <span className="text-lg font-extrabold text-slate-900">
                ৳{selectedDoctor.consultationFee}
              </span>
            </div>
            <div className="border-t border-slate-200 pt-2 text-xs text-slate-600">
              <div className="font-semibold text-slate-900">
                {selectedDoctor.chamberName}
              </div>
              <div>{selectedDoctor.chamberAddress}</div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Sticky Booking Panel + 3-Step Flow */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="border-b border-slate-200 pb-4">
          <h2 className="text-xl font-bold text-slate-900">
            সিরিয়াল বুক করুন (Book Serial)
          </h2>
          <p className="mt-1 text-sm font-medium text-emerald-700">
            Serial booking is free — pay only the consultation fee at the chamber.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-700"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleConfirm} className="mt-6 space-y-8">
          {/* Step 1 — Visit Information */}
          <div className="space-y-4">
            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500">
              Step 1 — Visit Information
            </h3>

            <div>
              <label className="block text-sm font-semibold text-slate-800">
                Patient Type <span className="text-red-600">*</span>
              </label>
              <div className="mt-2 flex flex-wrap gap-3">
                {(['New Patient', 'Old Patient'] as const).map((pt) => (
                  <button
                    key={pt}
                    type="button"
                    onClick={() => setPatientType(pt)}
                    className={`min-h-[44px] rounded-full border px-5 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                      patientType === pt
                        ? 'border-slate-900 bg-[#0F172A] text-amber-400'
                        : 'border-slate-300 bg-[#FAF8F5] text-slate-800 hover:border-slate-500'
                    }`}
                  >
                    {pt}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-800">
                Visit Type <span className="text-red-600">*</span>
              </label>
              <div className="mt-2 grid gap-3 sm:grid-cols-3">
                {VISIT_TYPES.map((vt) => {
                  const active = visitType === vt.value;
                  return (
                    <button
                      key={vt.value}
                      type="button"
                      onClick={() => setVisitType(vt.value)}
                      className={`rounded-xl border p-3.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                        active
                          ? 'border-slate-900 bg-[#0F172A] text-white'
                          : 'border-slate-300 bg-[#FAF8F5] text-slate-900 hover:border-slate-500'
                      }`}
                    >
                      <div
                        className={`text-sm font-bold ${
                          active ? 'text-amber-400' : 'text-slate-900'
                        }`}
                      >
                        {vt.value}
                      </div>
                      <div
                        className={`mt-1 text-xs ${
                          active ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {vt.helper}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label
                htmlFor="problem-note"
                className="block text-sm font-semibold text-slate-800"
              >
                Problem / Reason Note (Optional)
              </label>
              <textarea
                id="problem-note"
                rows={2}
                maxLength={500}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Briefly write your problem, e.g. Fever for 3 days / Discuss blood test report"
                className="mt-2 w-full rounded-xl border border-slate-300 bg-[#FAF8F5] px-3.5 py-2.5 text-sm focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>
          </div>

          {/* Step 2 — Date & Session */}
          <div className="space-y-4 border-t border-slate-200 pt-6">
            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500">
              Step 2 — Date &amp; Session
            </h3>

            <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
              {next7Days.map((d) => {
                const sits = sittingDates.has(d.date);
                const active = selectedDate === d.date;
                return (
                  <button
                    key={d.date}
                    type="button"
                    disabled={!sits}
                    onClick={() => handleDateSelect(d.date)}
                    className={`flex min-h-[58px] flex-col items-center justify-center rounded-xl border px-2 py-2 text-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                      !sits
                        ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400'
                        : active
                        ? 'border-slate-900 bg-[#0F172A] text-amber-400 shadow-sm'
                        : 'border-slate-300 bg-[#FAF8F5] text-slate-900 hover:border-slate-600'
                    }`}
                  >
                    <span className="text-[11px] font-semibold uppercase">
                      {d.weekday}
                    </span>
                    <span className="text-base font-extrabold">{d.dayNum}</span>
                  </button>
                );
              })}
            </div>

            {loadingSessions ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="h-24 animate-pulse rounded-xl bg-slate-200" />
                <div className="h-24 animate-pulse rounded-xl bg-slate-200" />
              </div>
            ) : sessionsForSelectedDate.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-[#FAF8F5] p-6 text-center text-sm text-slate-600">
                এই তারিখে ডাক্তার বসছেন না। অনুগ্রহ করে অন্য একটি দিন বেছে নিন।
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {sessionsForSelectedDate.map((s) => {
                  const active = selectedSession?.id === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      disabled={!s.isBookable}
                      onClick={() => setSelectedSession(s)}
                      className={`rounded-xl border p-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                        !s.isBookable
                          ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400'
                          : active
                          ? 'border-amber-500 bg-[#0F172A] text-white shadow-sm'
                          : 'border-slate-300 bg-[#FAF8F5] text-slate-900 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold">
                          {s.sessionName} • {s.startTime} – {s.endTime}
                        </span>
                        {s.isEnded ? (
                          <span className="rounded bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                            Ended
                          </span>
                        ) : s.isFull ? (
                          <span className="rounded bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                            Serial Full
                          </span>
                        ) : (
                          <span
                            className={`text-xs font-semibold ${
                              active ? 'text-emerald-400' : 'text-emerald-700'
                            }`}
                          >
                            Available
                          </span>
                        )}
                      </div>
                      <div
                        className={`mt-1.5 flex flex-wrap items-center gap-3 text-xs ${
                          active ? 'text-slate-300' : 'text-slate-600'
                        }`}
                      >
                        <span>
                          {s.bookedCount} / {s.capacity} serials booked
                        </span>
                        {s.sessionDate === today && s.currentServingSerial !== null && (
                          <span className="font-semibold text-amber-500">
                            Now serving #{s.currentServingSerial}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {fieldErrors.session && (
              <p className="text-xs font-medium text-red-600">{fieldErrors.session}</p>
            )}

            {selectedSession && selectedSession.isBookable && (
              <div className="rounded-xl border border-slate-200 bg-[#FAF8F5] px-4 py-3 text-xs font-medium text-slate-700">
                Your serial will be approximately{' '}
                <span className="font-bold text-slate-900">
                  #{selectedSession.bookedCount + 1}
                </span>{' '}
                • Estimated wait depends on live queue.
              </div>
            )}
          </div>

          {/* Step 3 — Patient Information */}
          <div className="space-y-4 border-t border-slate-200 pt-6">
            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500">
              Step 3 — Patient Information
            </h3>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="patient-name"
                  className="block text-sm font-semibold text-slate-800"
                >
                  Patient Name <span className="text-red-600">*</span>
                </label>
                <input
                  id="patient-name"
                  type="text"
                  value={patientName}
                  onChange={(e) => setPatientName(e.target.value)}
                  placeholder="Full name"
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-[#FAF8F5] px-3 py-2 text-sm focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
                {fieldErrors.patientName && (
                  <p className="mt-1 text-xs font-medium text-red-600">
                    {fieldErrors.patientName}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="patient-phone"
                  className="block text-sm font-semibold text-slate-800"
                >
                  Mobile Number <span className="text-red-600">*</span>
                </label>
                <input
                  id="patient-phone"
                  type="text"
                  value={patientPhone}
                  onChange={(e) => setPatientPhone(e.target.value)}
                  placeholder="017XXXXXXXX"
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-[#FAF8F5] px-3 py-2 text-sm focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
                {fieldErrors.patientPhone && (
                  <p className="mt-1 text-xs font-medium text-red-600">
                    {fieldErrors.patientPhone}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="patient-age"
                  className="block text-sm font-semibold text-slate-800"
                >
                  Age (Optional)
                </label>
                <input
                  id="patient-age"
                  type="number"
                  min={0}
                  max={130}
                  value={patientAge}
                  onChange={(e) => setPatientAge(e.target.value)}
                  placeholder="e.g. 32"
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-[#FAF8F5] px-3 py-2 text-sm focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div>
                <label
                  htmlFor="patient-gender"
                  className="block text-sm font-semibold text-slate-800"
                >
                  Gender (Optional)
                </label>
                <select
                  id="patient-gender"
                  value={patientGender}
                  onChange={(e) => setPatientGender(e.target.value)}
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-[#FAF8F5] px-3 py-2 text-sm focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                >
                  <option value="">Select gender</option>
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </select>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="min-h-[48px] w-full rounded-full bg-amber-500 px-6 py-3 text-base font-bold text-slate-950 shadow-sm transition hover:bg-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? 'Confirming Serial...' : 'Confirm & Get Serial'}
          </button>
        </form>
      </section>

      {/* 4. Related Doctors */}
      {relatedDoctors.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-bold text-slate-900">Other Doctors</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {relatedDoctors.map((doc) => (
              <button
                key={doc.id}
                type="button"
                onClick={() => {
                  setSelectedDoctor(doc);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="flex items-start gap-4 rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              >
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#0F172A] text-sm font-extrabold text-amber-400">
                  {getInitials(doc.user.fullName)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`h-2 w-2 rounded-full ${
                        doc.isSittingToday ? 'bg-emerald-500' : 'bg-slate-400'
                      }`}
                    />
                    <span className="truncate font-bold text-slate-900">
                      {doc.user.fullName}
                    </span>
                  </div>
                  <div className="text-xs font-medium text-slate-600">
                    {doc.specialty} • {doc.experienceYears} yrs exp
                  </div>
                  <div className="mt-1.5 text-xs text-slate-500">
                    {doc.todaySessions.length > 0
                      ? `Today: ${doc.todaySessions
                          .map((s) => `${s.sessionName} (${s.startTime}–${s.endTime})`)
                          .join(', ')}`
                      : 'No sessions today'}
                  </div>
                  {doc.currentServingSerial !== null && (
                    <div className="mt-1 text-xs font-semibold text-amber-600">
                      Now serving #{doc.currentServingSerial}
                    </div>
                  )}
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 5. Footer */}
      <footer className="border-t border-slate-200 pt-6 text-center text-xs text-slate-500">
        CareQueue • Clinic Serial Queue System • All times in Asia/Dhaka
      </footer>

      {/* Confirmation Modal */}
      {confirmation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
              Serial Confirmed ✓
            </span>
            <div className="mt-4 rounded-xl bg-[#0F172A] p-5 text-center text-white">
              <div className="text-xs uppercase tracking-widest text-slate-400">
                Serial Token
              </div>
              <div className="mt-1 text-6xl font-extrabold text-amber-400">
                #{confirmation.serialNumber}
              </div>
              <div className="mt-2 font-mono text-xs text-slate-300">
                Ref: {confirmation.referenceCode}
              </div>
            </div>
            <div className="mt-4 space-y-1.5 text-sm text-slate-700">
              <p>
                <span className="font-semibold text-slate-900">Doctor:</span>{' '}
                {confirmation.doctor.user.fullName}
              </p>
              <p>
                <span className="font-semibold text-slate-900">Date:</span>{' '}
                {confirmation.appointmentDate}
              </p>
              <p>
                <span className="font-semibold text-slate-900">Session:</span>{' '}
                {confirmation.scheduleSession?.sessionName || 'Session'} •{' '}
                {confirmation.startTime} – {confirmation.endTime}
              </p>
              <p>
                <span className="font-semibold text-slate-900">Visit Type:</span>{' '}
                {confirmation.visitType}
              </p>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button
                onClick={() => setConfirmation(null)}
                className="min-h-[44px] rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Book Another
              </button>
              <Link
                href="/appointments"
                className="inline-flex min-h-[44px] items-center rounded-full bg-amber-500 px-5 py-2 text-sm font-bold text-slate-950 hover:bg-amber-400"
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
