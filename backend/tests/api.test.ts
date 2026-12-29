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

describe('CareQueue Session-Token Model - Integration & Concurrency Tests', () => {
  let patient1Token: string;
  let patient2Token: string;
  let patient3Token: string;
  let receptionistToken: string;
  let doctorToken: string;
  let testDoctorId: string;
  let futureSessionId: string;
  let fullSessionId: string;
  let pastSessionId: string;
  const futureDate = '2099-12-31';
  const pastDate = '2020-01-01';

  beforeAll(async () => {
    patient1Token = await loginAs('patient@hos.demo');
    patient2Token = await loginAs('patient2@hos.demo');
    patient3Token = await loginAs('patient3@hos.demo');
    receptionistToken = await loginAs('receptionist@hos.demo');
    doctorToken = await loginAs('doctor@hos.demo');

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(meRes.status).toBe(200);
    testDoctorId = meRes.body.user.doctorProfile.id;

    // Clean up any leftover test data
    await prisma.appointment.deleteMany({
      where: {
        doctorId: testDoctorId,
        appointmentDate: { in: [futureDate, pastDate] },
      },
    });
    await prisma.scheduleSession.deleteMany({
      where: {
        doctorId: testDoctorId,
        sessionDate: { in: [futureDate, pastDate] },
      },
    });

    // 1. Future Morning session (capacity 30)
    const schedRes = await request(app)
      .post('/api/schedules')
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({
        sessionDate: futureDate,
        sessionName: 'Morning',
        startTime: '09:00',
        endTime: '12:00',
        capacity: 30,
      });
    expect(schedRes.status).toBe(201);
    futureSessionId = schedRes.body.session.id;

    // 2. Future Evening session with capacity 1 (for full-session test)
    const fullRes = await request(app)
      .post('/api/schedules')
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({
        sessionDate: futureDate,
        sessionName: 'Evening',
        startTime: '17:00',
        endTime: '20:00',
        capacity: 1,
      });
    expect(fullRes.status).toBe(201);
    fullSessionId = fullRes.body.session.id;

    // 3. Past session
    const pastSched = await prisma.scheduleSession.create({
      data: {
        doctorId: testDoctorId,
        sessionDate: pastDate,
        sessionName: 'Morning',
        startTime: '09:00',
        endTime: '12:00',
        capacity: 30,
        status: 'ACTIVE',
      },
    });
    pastSessionId = pastSched.id;
  });

  afterAll(async () => {
    await prisma.appointment.deleteMany({
      where: {
        doctorId: testDoctorId,
        appointmentDate: { in: [futureDate, pastDate] },
      },
    });
    await prisma.scheduleSession.deleteMany({
      where: {
        doctorId: testDoctorId,
        sessionDate: { in: [futureDate, pastDate] },
      },
    });
    await prisma.$disconnect();
  });

  it('1. Concurrent bookings in the same session never receive the same serial', async () => {
    const [res1, res2] = await Promise.all([
      request(app)
        .post('/api/appointments')
        .set('Authorization', `Bearer ${patient1Token}`)
        .send({
          scheduleSessionId: futureSessionId,
          visitType: 'New Problem',
          notes: 'Fever for 2 days',
        }),
      request(app)
        .post('/api/appointments')
        .set('Authorization', `Bearer ${patient2Token}`)
        .send({
          scheduleSessionId: futureSessionId,
          visitType: 'Report Discussion',
          notes: 'CBC report',
        }),
    ]);

    expect(res1.status).toBe(201);
    expect(res2.status).toBe(201);
    expect(res1.body.appointment.referenceCode).toMatch(/^CQ-\d{8}-[A-F0-9]{4}$/);
    expect(res2.body.appointment.referenceCode).toMatch(/^CQ-\d{8}-[A-F0-9]{4}$/);
    expect(res1.body.appointment.referenceCode).not.toBe(
      res2.body.appointment.referenceCode
    );
    const serials = [
      res1.body.appointment.serialNumber,
      res2.body.appointment.serialNumber,
    ].sort((a, b) => a - b);
    expect(serials).toEqual([1, 2]);
  });

  it('2. Duplicate booking by same patient in same session is rejected (409)', async () => {
    const dupRes = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${patient1Token}`)
      .send({
        scheduleSessionId: futureSessionId,
        visitType: 'Follow-up / Progress',
      });
    expect(dupRes.status).toBe(409);
  });

  it('3. Booking a full session is rejected (409)', async () => {
    const first = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${patient1Token}`)
      .send({
        scheduleSessionId: fullSessionId,
        visitType: 'New Problem',
      });
    expect(first.status).toBe(201);

    const second = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${patient2Token}`)
      .send({
        scheduleSessionId: fullSessionId,
        visitType: 'New Problem',
      });
    expect(second.status).toBe(409);
    expect(second.body.error).toContain('full');
  });

  it('4. Booking a past session is rejected (400)', async () => {
    const res = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${patient1Token}`)
      .send({
        scheduleSessionId: pastSessionId,
        visitType: 'New Problem',
      });
    expect(res.status).toBe(400);
  });

  it('5. Queue status returns correct serial, patients ahead, and estimated wait', async () => {
    const book3 = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${patient3Token}`)
      .send({
        scheduleSessionId: futureSessionId,
        visitType: 'Follow-up / Progress',
      });
    expect(book3.status).toBe(201);

    const apptId = book3.body.appointment.id;
    const qRes = await request(app)
      .get(`/api/appointments/${apptId}/queue-status`)
      .set('Authorization', `Bearer ${patient3Token}`);

    expect(qRes.status).toBe(200);
    expect(qRes.body.serialNumber).toBe(3);
    expect(qRes.body.patientsAhead).toBe(2);
    expect(qRes.body.estimatedWaitMinutes).toBe(2 * qRes.body.avgConsultMinutes);
  });

  it('6. A patient cannot view or cancel another patient appointment (403)', async () => {
    const myRes = await request(app)
      .get('/api/appointments/my')
      .set('Authorization', `Bearer ${patient1Token}`);
    const p1Appt = myRes.body.appointments.find(
      (a: { scheduleSessionId: string }) => a.scheduleSessionId === futureSessionId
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

  it('7. A patient cannot call receptionist, doctor, or admin endpoints (403)', async () => {
    const qRes = await request(app)
      .get('/api/queue/today')
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(qRes.status).toBe(403);

    const aRes = await request(app)
      .get('/api/admin/summary')
      .set('Authorization', `Bearer ${patient1Token}`);
    expect(aRes.status).toBe(403);
  });

  it('8. Invalid status transitions are rejected (400)', async () => {
    const myRes = await request(app)
      .get('/api/appointments/my')
      .set('Authorization', `Bearer ${patient1Token}`);
    const p1Appt = myRes.body.appointments.find(
      (a: { scheduleSessionId: string; status: string }) =>
        a.scheduleSessionId === futureSessionId &&
        a.status === AppointmentStatus.BOOKED
    );

    const invalidRes = await request(app)
      .patch(`/api/queue/${p1Appt.id}/status`)
      .set('Authorization', `Bearer ${receptionistToken}`)
      .send({ status: AppointmentStatus.COMPLETED });

    expect(invalidRes.status).toBe(400);
    expect(invalidRes.body.code).toBe('INVALID_STATUS_TRANSITION');
  });

  it('9. A doctor cannot access another doctor queue or appointments (403)', async () => {
    const otherDoctorToken = await loginAs('doctor2@hos.demo');
    const otherMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${otherDoctorToken}`);
    expect(otherMe.status).toBe(200);
    const otherDoctorId = otherMe.body.user.doctorProfile.id;
    expect(otherDoctorId).not.toBe(testDoctorId);

    const otherQueue = await request(app)
      .get(`/api/queue/today?doctorId=${testDoctorId}`)
      .set('Authorization', `Bearer ${otherDoctorToken}`);
    expect(otherQueue.status).toBe(403);

    const ownQueue = await request(app)
      .get(`/api/queue/today?doctorId=${otherDoctorId}`)
      .set('Authorization', `Bearer ${otherDoctorToken}`);
    expect(ownQueue.status).toBe(200);

    const myRes = await request(app)
      .get('/api/appointments/my')
      .set('Authorization', `Bearer ${patient1Token}`);
    const p1Appt = myRes.body.appointments.find(
      (a: { scheduleSessionId: string; status: string }) =>
        a.scheduleSessionId === futureSessionId &&
        a.status === AppointmentStatus.BOOKED
    );
    expect(p1Appt).toBeDefined();

    const queueStatusRes = await request(app)
      .get(`/api/appointments/${p1Appt.id}/queue-status`)
      .set('Authorization', `Bearer ${otherDoctorToken}`);
    expect(queueStatusRes.status).toBe(403);

    const patchRes = await request(app)
      .patch(`/api/queue/${p1Appt.id}/status`)
      .set('Authorization', `Bearer ${otherDoctorToken}`)
      .send({ status: AppointmentStatus.CHECKED_IN });
    expect(patchRes.status).toBe(403);
  });

  it('10. Demo accounts are rejected (403) when DEMO_LOGIN_ENABLED is not true', async () => {
    const previous = process.env.DEMO_LOGIN_ENABLED;
    process.env.DEMO_LOGIN_ENABLED = 'false';
    try {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'patient@hos.demo', password: 'Demo@1234' });
      expect(res.status).toBe(403);
    } finally {
      if (previous === undefined) {
        delete process.env.DEMO_LOGIN_ENABLED;
      } else {
        process.env.DEMO_LOGIN_ENABLED = previous;
      }
    }
  });

  it('11. Normal registered users can log in when demo login is disabled', async () => {
    const email = `normal-${Date.now()}@example.com`;
    const reg = await request(app).post('/api/auth/register').send({
      email,
      password: 'Test@1234',
      fullName: 'Normal User',
    });
    expect(reg.status).toBe(201);

    const previous = process.env.DEMO_LOGIN_ENABLED;
    delete process.env.DEMO_LOGIN_ENABLED;
    try {
      const login = await request(app)
        .post('/api/auth/login')
        .send({ email, password: 'Test@1234' });
      expect(login.status).toBe(200);
    } finally {
      if (previous !== undefined) {
        process.env.DEMO_LOGIN_ENABLED = previous;
      }
      await prisma.user.deleteMany({ where: { email } });
    }
  });

  it('12. Cancelling a doctor schedule creates notifications for every affected patient', async () => {
    const cancelSchedRes = await request(app)
      .post(`/api/schedules/${futureSessionId}/cancel`)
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
