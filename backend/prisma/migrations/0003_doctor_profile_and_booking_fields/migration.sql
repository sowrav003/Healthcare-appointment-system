-- AlterTable DoctorProfile
ALTER TABLE "DoctorProfile" ADD COLUMN "qualifications" TEXT NOT NULL DEFAULT 'MBBS, FCPS';
ALTER TABLE "DoctorProfile" ADD COLUMN "experienceYears" INTEGER NOT NULL DEFAULT 8;
ALTER TABLE "DoctorProfile" ADD COLUMN "consultationFee" INTEGER NOT NULL DEFAULT 800;
ALTER TABLE "DoctorProfile" ADD COLUMN "chamberName" TEXT NOT NULL DEFAULT 'CareQueue Medical Center';
ALTER TABLE "DoctorProfile" ADD COLUMN "chamberAddress" TEXT NOT NULL DEFAULT 'House 12, Road 4, Dhanmondi, Dhaka';
ALTER TABLE "DoctorProfile" ADD COLUMN "about" TEXT NOT NULL DEFAULT 'Experienced specialist providing patient-centered care.';

-- AlterTable Appointment
ALTER TABLE "Appointment" ADD COLUMN "referenceCode" TEXT;
ALTER TABLE "Appointment" ADD COLUMN "patientType" TEXT NOT NULL DEFAULT 'New Patient';
ALTER TABLE "Appointment" ADD COLUMN "patientName" TEXT;
ALTER TABLE "Appointment" ADD COLUMN "patientPhone" TEXT;
ALTER TABLE "Appointment" ADD COLUMN "patientAge" INTEGER;
ALTER TABLE "Appointment" ADD COLUMN "patientGender" TEXT;

-- Backfill referenceCode for any existing rows
UPDATE "Appointment"
SET "referenceCode" = 'CQ-' || REPLACE("appointmentDate", '-', '') || '-' || UPPER(RIGHT("id", 4))
WHERE "referenceCode" IS NULL;

ALTER TABLE "Appointment" ALTER COLUMN "referenceCode" SET NOT NULL;
CREATE UNIQUE INDEX "Appointment_referenceCode_key" ON "Appointment"("referenceCode");
