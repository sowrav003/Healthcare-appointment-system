# CareQueue — Healthcare Appointment & Live Queue System

A full-stack healthcare appointment booking and live queue management system built for a technical assessment, solving three core clinic problems deeply.

## 1. Problems Solved & Scope

### Problems Solved
1. **Double Booking Prevention**: Enforced in PostgreSQL via migration `0002`, which creates the partial unique index `uq_active_patient_session` on `(patientId, scheduleSessionId)` for active appointments (`BOOKED`, `CHECKED_IN`, `IN_CONSULTATION`), allowing one active booking per patient per session. Session capacity is enforced by an atomic conditional counter update on `ScheduleSession.lastSerial` inside the booking transaction, returning `409 Conflict` once the session is full.
2. **Live Serial Visibility**: Patients see their immutable serial number, patients ahead of them, currently serving serial, next checked-in serial, and estimated waiting time (polled every 5 seconds).
3. **Atomic Doctor Schedule Changes**: When a doctor edits or cancels a schedule session, all affected `BOOKED` appointments are atomically marked `RESCHEDULE_REQUIRED`, and one in-app `Notification` per affected patient + an `AuditLog` entry are created in the same database transaction.

### Intentionally Out of Scope
Diagnostic reports, laboratory workflows, billing, payments, refunds, inventory, telemedicine, prescriptions, insurance, real SMS/email sending, and multi-branch administration (only a simple seeded `branch` field is included). These are planned as future work.

---

## 2. Architecture & Stack

- **Frontend**: Next.js 15 (App Router), TypeScript, Tailwind CSS
- **Backend**: Express.js API in TypeScript, Zod validation, Swagger/OpenAPI
- **Database**: PostgreSQL with Prisma ORM
- **Auth**: JWT access tokens + `bcryptjs` password hashing (`PATIENT`, `RECEPTIONIST`, `DOCTOR`, `ADMIN`)
- **Live Updates**: 5-second polling for queue status and notifications

---

## 3. Local Setup Instructions

```bash
# 1. Clone repository
git clone https://github.com/sowrav003/Healthcare-appointment-system.git
cd Healthcare-appointment-system

# 2. Backend setup
cd backend
cp .env.example .env
# Edit .env with your PostgreSQL DATABASE_URL and JWT_SECRET
npm install
npx prisma generate
npx prisma migrate deploy
npm run prisma:seed
npm run dev

# 3. Frontend setup (in a new terminal)
cd frontend
cp .env.example .env.local
npm install
npm run dev
```

- Frontend: `http://localhost:3000`
- Backend API: `http://localhost:4000/api`
- Swagger UI: `http://localhost:4000/api/docs`

---

## 4. Environment Variables

### Backend (`backend/.env.example`)
- `PORT`: API port (default `4000`)
- `DATABASE_URL`: PostgreSQL connection string
- `JWT_SECRET`: Secret key for signing JWTs
- `JWT_EXPIRES_IN`: Token expiry (e.g., `7d`)
- `CORS_ORIGIN`: Allowed frontend origin(s)

### Frontend (`frontend/.env.example`)
- `NEXT_PUBLIC_API_URL`: Backend API base URL (e.g., `http://localhost:4000/api`)

---

## 5. Seed Command & Demo Credentials

Run from `backend/`:
```bash
npm run prisma:seed
```

**Password for all demo accounts**: `Demo@1234`

| Role | Email |
|------|-------|
| Patient | `patient@hos.demo` |
| Patient 2 | `patient2@hos.demo` |
| Patient 3 | `patient3@hos.demo` |
| Receptionist | `receptionist@hos.demo` |
| Doctor | `doctor@hos.demo` |
| Admin | `admin@hos.demo` |

---

## 6. Automated Tests

Run from `backend/` (requires a running PostgreSQL database configured in `.env`):
```bash
npm test
```

Tests cover serial race (concurrent bookings in the same session get distinct serials), duplicate booking by the same patient in a session (`409`), booking a full session (`409`), booking a past session (`400`), queue math (patients ahead and estimated wait), RBAC (`403`), invalid status transitions (`400`), and schedule-cancel notifications.

---

## 7. API Documentation

Interactive Swagger/OpenAPI documentation is served at `/api/docs` (and raw JSON at `/api/docs.json`).

---

## 8. Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    User ||--o| DoctorProfile : has
    User ||--o{ Appointment : books
    User ||--o{ Notification : receives
    User ||--o{ AuditLog : performs
    DoctorProfile ||--o{ ScheduleSession : has
    DoctorProfile ||--o{ Appointment : attends
    DoctorProfile ||--o{ DailyDoctorCounter : tracks
    ScheduleSession ||--o{ Appointment : contains
```

---

## 9. Key Engineering Decisions

- **Booking Integrity**: Migration `0002` creates the partial unique index `uq_active_patient_session` on `(patientId, scheduleSessionId)` for active statuses, ensuring one active booking per patient per session while allowing rebooking after cancellation. Session capacity is enforced atomically by a conditional `UPDATE ... RETURNING` on `ScheduleSession.lastSerial` inside the booking transaction.
- **Serial Generation**: Atomic conditional `UPDATE ... RETURNING` on `ScheduleSession.lastSerial` inside the booking transaction, with uniqueness guaranteed by the `(scheduleSessionId, serialNumber)` unique index. Serial numbers are immutable.
- **JWT Trade-off**: Bearer tokens avoid cross-domain cookie issues between Vercel and Render, but are stored client-side; short expiry and no token logging limit XSS risk.
- **Queue Calculation**: Centralized in `backend/src/services/queueService.ts` (`patientsAhead * avgConsultMinutes`). `currentServingSerial` (`IN_CONSULTATION`) and `nextEligibleSerial` (`CHECKED_IN`) are tracked separately.
- **Schedule Change Notifications**: Executed in a single `prisma.$transaction` with optimistic concurrency (`version` field on `ScheduleSession`).
- **Polling vs WebSockets**: 5-second polling was chosen for simplicity, reliability on serverless/free-tier hosts, and zero connection-state overhead.

---

## 10. Deployment

- **Database**: Neon or Supabase (PostgreSQL)
- **Backend**: Render or Railway (`npm run build && npm run prisma:migrate && npm start`)
- **Frontend**: Vercel (`NEXT_PUBLIC_API_URL` pointing to deployed backend `/api`)

### Live URLs
- Frontend: `https://healthcare-appointment-system-topaz.vercel.app`
- Backend API: `https://healthcare-appointment-system-d9pt.onrender.com/api`
- Swagger Docs: `https://healthcare-appointment-system-d9pt.onrender.com/api/docs`

Quick demo login is assessment-only, controlled by `NEXT_PUBLIC_DEMO_LOGIN`, disable in real production; demo accounts use fictional data only.
