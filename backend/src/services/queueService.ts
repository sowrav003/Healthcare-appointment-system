import { AppointmentStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { BadRequestError, NotFoundError } from '../utils/errors';

export const ACTIVE_QUEUE_STATUSES: AppointmentStatus[] = [
  AppointmentStatus.BOOKED,
  AppointmentStatus.CHECKED_IN,
  AppointmentStatus.IN_CONSULTATION,
];

const VALID_TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  BOOKED: [
    AppointmentStatus.CHECKED_IN,
    AppointmentStatus.CANCELLED,
    AppointmentStatus.NO_SHOW,
    AppointmentStatus.RESCHEDULE_REQUIRED,
  ],
  CHECKED_IN: [
    AppointmentStatus.IN_CONSULTATION,
    AppointmentStatus.CANCELLED,
    AppointmentStatus.NO_SHOW,
  ],
  IN_CONSULTATION: [AppointmentStatus.COMPLETED, AppointmentStatus.NO_SHOW],
  COMPLETED: [],
  CANCELLED: [],
  NO_SHOW: [],
  RESCHEDULE_REQUIRED: [AppointmentStatus.CANCELLED],
};

export function isValidStatusTransition(
  from: AppointmentStatus,
  to: AppointmentStatus
): boolean {
  return VALID_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertValidStatusTransition(
  from: AppointmentStatus,
  to: AppointmentStatus
): void {
  if (!isValidStatusTransition(from, to)) {
    throw new BadRequestError(
      `Invalid status transition from ${from} to ${to}`,
      'INVALID_STATUS_TRANSITION'
    );
  }
}

export interface QueueStatusResult {
  appointmentId: string;
  doctorId: string;
  appointmentDate: string;
  serialNumber: number;
  status: AppointmentStatus;
  patientsAhead: number;
  currentServingSerial: number | null;
  nextEligibleSerial: number | null;
  estimatedWaitMinutes: number;
  avgConsultMinutes: number;
}

export async function getAppointmentQueueStatus(
  appointmentId: string
): Promise<QueueStatusResult> {
  const appointment = await prisma.appointment.findUnique({
    where: { id: appointmentId },
    include: {
      doctor: {
        select: { avgConsultMinutes: true },
      },
    },
  });

  if (!appointment) {
    throw new NotFoundError('Appointment not found');
  }

  const dayAppointments = await prisma.appointment.findMany({
    where: {
      doctorId: appointment.doctorId,
      appointmentDate: appointment.appointmentDate,
    },
    select: {
      serialNumber: true,
      status: true,
    },
    orderBy: { serialNumber: 'asc' },
  });

  const currentServing = dayAppointments.find(
    (a) => a.status === AppointmentStatus.IN_CONSULTATION
  );
  const nextEligible = dayAppointments.find(
    (a) => a.status === AppointmentStatus.CHECKED_IN
  );

  const isActive = ACTIVE_QUEUE_STATUSES.includes(appointment.status);
  const patientsAhead = isActive
    ? dayAppointments.filter(
        (a) =>
          a.serialNumber < appointment.serialNumber &&
          ACTIVE_QUEUE_STATUSES.includes(a.status)
      ).length
    : 0;

  const avgConsultMinutes = appointment.doctor.avgConsultMinutes;
  const estimatedWaitMinutes =
    appointment.status === AppointmentStatus.BOOKED ||
    appointment.status === AppointmentStatus.CHECKED_IN
      ? patientsAhead * avgConsultMinutes
      : 0;

  return {
    appointmentId: appointment.id,
    doctorId: appointment.doctorId,
    appointmentDate: appointment.appointmentDate,
    serialNumber: appointment.serialNumber,
    status: appointment.status,
    patientsAhead,
    currentServingSerial: currentServing ? currentServing.serialNumber : null,
    nextEligibleSerial: nextEligible ? nextEligible.serialNumber : null,
    estimatedWaitMinutes,
    avgConsultMinutes,
  };
}
