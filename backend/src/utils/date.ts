export function getDhakaToday(): string {
  const now = new Date();
  const dhakaOffsetMs = 6 * 60 * 60 * 1000;
  return new Date(now.getTime() + dhakaOffsetMs).toISOString().slice(0, 10);
}

export function getDhakaNowTime(): string {
  const now = new Date();
  const dhakaOffsetMs = 6 * 60 * 60 * 1000;
  return new Date(now.getTime() + dhakaOffsetMs).toISOString().slice(11, 16);
}

export function isSlotInPast(appointmentDate: string, startTime: string): boolean {
  const today = getDhakaToday();
  if (appointmentDate < today) return true;
  if (appointmentDate > today) return false;
  return startTime <= getDhakaNowTime();
}

export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function minutesToTime(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60)
    .toString()
    .padStart(2, '0');
  const m = (totalMinutes % 60).toString().padStart(2, '0');
  return `${h}:${m}`;
}

export interface TimeSlot {
  startTime: string;
  endTime: string;
}

export function generateSlots(
  startTime: string,
  endTime: string,
  slotDurationMinutes: number
): TimeSlot[] {
  const start = timeToMinutes(startTime);
  const end = timeToMinutes(endTime);
  const slots: TimeSlot[] = [];

  for (let t = start; t + slotDurationMinutes <= end; t += slotDurationMinutes) {
    slots.push({
      startTime: minutesToTime(t),
      endTime: minutesToTime(t + slotDurationMinutes),
    });
  }
  return slots;
}

export function timesOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string
): boolean {
  const a1 = timeToMinutes(startA);
  const a2 = timeToMinutes(endA);
  const b1 = timeToMinutes(startB);
  const b2 = timeToMinutes(endB);
  return a1 < b2 && b1 < a2;
}
