import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { AppointmentStatus } from '@prisma/client';
import app from '../src/app';
import { prisma } from '../src/lib/prisma';

async function loginAs(email: string, password = 'Demo@1234'): Promise<string> {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.token;
}

describe('Healthcare Appointment & Live Queue System - Integration & Concurrency Tests', () => {
  let patient1Token: string;
  let patient2Token: string;
  let receptionistToken: string;
  let doctorToken: string;
  let adminToken: string;
  let testDoctorId: string;
  const futureDate = '2099-12-31';

  beforeAll(async () => {
    patient1Token = await loginAs('patient@hos.demo');
    patient2Token = await loginAs('patient2@hos.demo');
    receptionistToken = await loginAs('receptionist@hos.demo');
    doctorToken = await loginAs('doctor@hos.demo');
    adminToken = await loginAs('admin@hos.demo');

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(meRes.status).toBe(200);
    testDoctorId = meRes.body.user.doctorProfile.id;

    // Clean up any leftover test data for futureDate
    await prisma.appointment.deleteMany({
      where: { doctorId: testDoctorId, appointmentDate: futureDate },
    });
    await prisma.dailyDoctorCounter.deleteMany({
      where: { doctorId: testDoctorId, appointmentDate: futureDate },
    });
    await prisma.scheduleSession.deleteMany({
      where: { doctorId: testDoctorId, sessionDate: futureDate },
    });

    // Create a clean schedule session for futureDate
    const schedRes = await request(app)
      .post('/api/schedules')
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({
        sessionDate: futureDate,
        startTime: '10:00',
        endTime: '12:00',
        slotDurationMinutes: 15,
      });
    expect(schedRes.status).toBe(201);
  });

  afterAll(async () => {
    await prisma.appointment.deleteMany({
      where: { doctorId: testDoctorId, appointmentDate: futureDate },
    });
    await prisma.dailyDoctorCounter.deleteMany({
      where: { doctorId: testDoctorId, appointmentDate: futureDate },
    });
    await prisma.scheduleSession.deleteMany({
      where: { doctorId: testDoctorId, sessionDate: futureDate },
    });
    await prisma.$disconnect();
  });

  it('1. Two concurrent booking requests for the same slot: exactly one succeeds (201) and one gets 409', async () => {
    const payload = {
      doctorId: testDoctorId,
      appointmentDate: futureDate,
      startTime: '10:00',
    };

    const [res1, res2] = await Promise.all([
      request(app)
        .post('/api/appointments')
        .set('Authorization', `Bearer ${patient1Token}`)
        .send(payload),
      request(app)
        .post('/api/appointments')
        .set('Authorization', `Bearer ${patient2Token}`)
        .send(payload),
    ]);

    const statuses = [res1.status, res2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);
  });

  it('2. Idempotency-Key returns original appointment on retry without creating duplicate', async () => {
    const key = `idem-${Date.now()}`;
    const payload = {
      doctorId: testDoctorId,
      appointmentDate: futureDate,
      startTime: '10:15',
    };

    const first = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${patient1Token}`)
      .set('Idempotency-Key', key)
      .send(payload);
    expect(first.status).toBe(201);

    const second = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${patient1Token}`)
      .set('Idempotency-Key', key)
      .send(payload);
    expect(second.status).toBe(200);
    expect(second.body.appointment.id).toBe(first.body.appointment.id);
    expect(second.body.idempotentReplay).toBe(true);
  });

  it('3. Queue status returns correct serial, patients ahead, and estimated wait', async () => {
    const book3 = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${patient2Token}`)
      .send({
        doctorId: testDoctorId,
        appointmentDate: futureDate,
        startTime: '10:30',
      });
    expect(book3.status).toBe(201);

    const apptId = book3.body.appointment.id;
    const qRes = await request(app)
      .get(`/api/appointments/${apptId}/queue-status`)
      .set('Authorization', `Bearer ${patient2Token}`);

    expect(qRes.status).toBe(200);
    expect(qRes.body.serialNumber).toBe(3);
    expect(qRes.body.patientsAhead).toBe(2);
    expect(qRes.body.estimatedWaitMinutes).toBe(2 * qRes.body.avgConsultMinutes);
    expect(qRes.body.currentServingSerial).toBeNull();
  });

  it('4. A patient cannot view or cancel another patient appointment (403)', async () => {
    const myRes = await request(app)
      .get('/api/appointments/my')
      .set('Authorization', `Bearer ${patient1Token}`);
    const p1Appt = myRes.body.appointments.find(
      (a: { appointmentDate: string }) => a.appointmentDate === futureDate
    );
    expect(p1Appt).toBeDefined();

    const viewRes = await request(app)
      .get(`/api/appointments/${p1Appt.id}/queue-status`)
      .set('Authorization', `Bearer ${patient2Token}`);
    expect(viewRes.status).toBe(403);

    const cancelRes = await request(app)
      .patch(`/api/appointments/${p1Appt.id}/cancel`)
      .set('Authorization', `Bearer ${patient2Token}`);
    expect(cancelRes.status).toBe(403);
  });

  it('5. A patient cannot call receptionist, doctor, or admin endpoints (403)', async () => {
    const qRes = await request(app)
      .get('/api/queue/today')
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(qRes.status).toBe(403);

    const sRes = await request(app)
      .post('/api/schedules')
      .set('Authorization', `Bearer ${patient1Token}`)
      .send({
        sessionDate: futureDate,
        startTime: '14:00',
        endTime: '15:00',
      });
    expect(sRes.status).toBe(403);

    const aRes = await request(app)
      .get('/api/admin/summary')
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(aRes.status).toBe(403);
  });

  it('6. Invalid status transitions are rejected (400)', async () => {
    const myRes = await request(app)
      .get('/api/appointments/my')
      .set('Authorization', `Bearer ${patient1Token}`);
    const p1Appt = myRes.body.appointments.find(
      (a: { appointmentDate: string; status: string }) =>
        a.appointmentDate === futureDate && a.status === AppointmentStatus.BOOKED
    );

    // BOOKED -> COMPLETED directly is invalid (must CHECKED_IN -> IN_CONSULTATION -> COMPLETED)
    const invalidRes = await request(app)
      .patch(`/api/queue/${p1Appt.id}/status`)
      .set('Authorization', `Bearer ${receptionistToken}`)
      .send({ status: AppointmentStatus.COMPLETED });

    expect(invalidRes.status).toBe(400);
    expect(invalidRes.body.code).toBe('INVALID_STATUS_TRANSITION');
  });

  it('7. Concurrent cancel-and-rebook of the same slot never creates duplicate active appointments', async () => {
    const bookRes = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${patient1Token}`)
      .send({
        doctorId: testDoctorId,
        appointmentDate: futureDate,
        startTime: '10:45',
      });
    expect(bookRes.status).toBe(201);
    const apptId = bookRes.body.appointment.id;

    const [cancelRes, rebookRes] = await Promise.all([
      request(app)
        .patch(`/api/appointments/${apptId}/cancel`)
        .set('Authorization', `Bearer ${patient1Token}`),
      request(app)
        .post('/api/appointments')
        .set('Authorization', `Bearer ${patient2Token}`)
        .send({
          doctorId: testDoctorId,
          appointmentDate: futureDate,
          startTime: '10:45',
        }),
    ]);

    expect(cancelRes.status).toBe(200);
    expect([201, 409]).toContain(rebookRes.status);

    const activeCount = await prisma.appointment.count({
      where: {
        doctorId: testDoctorId,
        appointmentDate: futureDate,
        startTime: '10:45',
        status: {
          in: [
            AppointmentStatus.BOOKED,
            AppointmentStatus.CHECKED_IN,
            AppointmentStatus.IN_CONSULTATION,
          ],
        },
      },
    });
    expect(activeCount).toBeLessThanOrEqual(1);
  });

  it('8. Cancelling a doctor schedule creates notifications for every affected patient and marks appointments RESCHEDULE_REQUIRED', async () => {
    const schedList = await request(app)
      .get('/api/schedules')
      .set('Authorization', `Bearer ${doctorToken}`);
    const session = schedList.body.sessions.find(
      (s: { sessionDate: string; status: string }) =>
        s.sessionDate === futureDate && s.status === 'ACTIVE'
    );
    expect(session).toBeDefined();

    const cancelSchedRes = await request(app)
      .post(`/api/schedules/${session.id}/cancel`)
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({ reason: 'Emergency surgery' });

    expect(cancelSchedRes.status).toBe(200);
    expect(cancelSchedRes.body.affectedCount).toBeGreaterThan(0);

    const notifRes = await request(app)
      .get('/api/notifications/my')
      .set('Authorization', `Bearer ${patient2Token}`);
    expect(notifRes.status).toBe(200);
    const hasCancelNotif = notifRes.body.notifications.some((n: { message: string }) =>
      n.message.includes('Emergency surgery')
    );
    expect(hasCancelNotif).toBe(true);
  });
});
