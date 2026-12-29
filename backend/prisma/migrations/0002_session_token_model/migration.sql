-- AlterTable ScheduleSession
ALTER TABLE "ScheduleSession" ADD COLUMN "sessionName" TEXT NOT NULL DEFAULT 'Morning';
ALTER TABLE "ScheduleSession" ADD COLUMN "capacity" INTEGER NOT NULL DEFAULT 30;
ALTER TABLE "ScheduleSession" ADD COLUMN "lastSerial" INTEGER NOT NULL DEFAULT 0;

-- AlterTable Appointment
ALTER TABLE "Appointment" ADD COLUMN "visitType" TEXT NOT NULL DEFAULT 'New Problem';

-- Drop old slot-based unique indexes
DROP INDEX IF EXISTS "uq_active_appointment_slot";
DROP INDEX IF EXISTS "Appointment_doctorId_appointmentDate_serialNumber_key";

-- Create session-based unique indexes
CREATE UNIQUE INDEX "Appointment_scheduleSessionId_serialNumber_key" ON "Appointment"("scheduleSessionId", "serialNumber");
CREATE UNIQUE INDEX "uq_active_patient_session" ON "Appointment"("patientId", "scheduleSessionId") WHERE "status" IN ('BOOKED', 'CHECKED_IN', 'IN_CONSULTATION');
