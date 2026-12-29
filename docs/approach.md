# Technical Approach Document — CareQueue

## 1. Problem Analysis
Clinics face three high-impact operational failures:
1. **Double Booking**: Concurrent patient requests or staff bookings can claim the same doctor time slot if checked only in application memory.
2. **Queue Opacity**: Patients waiting in clinics have no visibility into their serial number, how many patients are ahead, or estimated wait time.
3. **Schedule Disruptions**: When a doctor's session changes or is cancelled, staff must manually call patients, leading to missed updates and wasted trips.

## 2. Prioritization
To deliver a reliable, production-ready system within a tight timeline, we focused deeply on these three workflows and their supporting RBAC/auth layer, intentionally excluding billing, prescriptions, labs, and multi-branch administration.

## 3. Architecture
- **Frontend**: Next.js App Router (TypeScript + Tailwind CSS) for fast, responsive role-based views.
- **Backend**: Standalone Express.js REST API (TypeScript) with Zod validation and Swagger/OpenAPI docs.
- **Database**: PostgreSQL + Prisma ORM.

## 4. Data Integrity & Concurrency
- **Partial Unique Index**: `uq_active_appointment_slot` on `(doctorId, appointmentDate, startTime) WHERE status IN ('BOOKED', 'CHECKED_IN', 'IN_CONSULTATION')` guarantees zero double-booking even under concurrent race conditions.
- **Atomic Serial Counter**: `DailyDoctorCounter` uses `INSERT ... ON CONFLICT DO UPDATE` inside the booking transaction instead of `MAX(serial_number) + 1`.
- **Idempotency**: `Idempotency-Key` header prevents duplicate bookings on network retries.
- **Optimistic Concurrency**: `ScheduleSession.version` prevents stale schedule overwrites (`409 Conflict`).
- **Atomic Notifications**: Schedule edits/cancellations update affected appointments to `RESCHEDULE_REQUIRED` and insert `Notification` + `AuditLog` records in a single `prisma.$transaction`.

## 5. Security
- Passwords hashed with `bcryptjs`.
- Stateless JWT authentication with server-side role middleware (`PATIENT`, `RECEPTIONIST`, `DOCTOR`, `ADMIN`).
- Ownership checks ensure patients can only view/cancel their own appointments and doctors can only modify their own schedules.

## 6. Failure Handling & Trade-offs
- **Polling (5s) vs WebSockets**: Polling avoids WebSocket connection drops on free-tier hosting and keeps backend stateless.
- **Business Dates**: Stored as `YYYY-MM-DD` in `Asia/Dhaka` to avoid UTC midnight shift bugs, while all audit/record timestamps are stored in UTC.

## 7. Future Work
- SMS/Email notification delivery, walk-in receptionist booking, billing/payments, prescriptions, and lab integration.
