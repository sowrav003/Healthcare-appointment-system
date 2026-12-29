import 'dotenv/config';
import { PrismaClient, Role, AppointmentStatus } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

function getDhakaDateString(offsetDays = 0): string {
  const now = new Date();
  const dhakaOffsetMs = 6 * 60 * 60 * 1000;
  const dhakaTime = new Date(now.getTime() + dhakaOffsetMs + offsetDays * 24 * 60 * 60 * 1000);
  return dhakaTime.toISOString().slice(0, 10);
}

async function main() {
  const passwordHash = await bcrypt.hash('Demo@1234', 10);

  // 1. Admin
  await prisma.user.upsert({
    where: { email: 'admin@hos.demo' },
    update: {},
    create: {
      email: 'admin@hos.demo',
      passwordHash,
      fullName: 'System Admin',
      phone: '01700000001',
      role: Role.ADMIN,
      branch: 'Main Branch',
    },
  });

  // 2. Receptionist
  await prisma.user.upsert({
    where: { email: 'receptionist@hos.demo' },
    update: {},
    create: {
      email: 'receptionist@hos.demo',
      passwordHash,
      fullName: 'Nusrat Jahan (Receptionist)',
      phone: '01700000002',
      role: Role.RECEPTIONIST,
      branch: 'Main Branch',
    },
  });

  // 3. Patients
  const patient1 = await prisma.user.upsert({
    where: { email: 'patient@hos.demo' },
    update: {},
    create: {
      email: 'patient@hos.demo',
      passwordHash,
      fullName: 'Rahim Uddin',
      phone: '01700000003',
      role: Role.PATIENT,
      branch: 'Main Branch',
    },
  });

  const patient2 = await prisma.user.upsert({
    where: { email: 'patient2@hos.demo' },
    update: {},
    create: {
      email: 'patient2@hos.demo',
      passwordHash,
      fullName: 'Karim Ahmed',
      phone: '01700000004',
      role: Role.PATIENT,
      branch: 'Main Branch',
    },
  });

  const patient3 = await prisma.user.upsert({
    where: { email: 'patient3@hos.demo' },
    update: {},
    create: {
      email: 'patient3@hos.demo',
      passwordHash,
      fullName: 'Fatema Begum',
      phone: '01700000005',
      role: Role.PATIENT,
      branch: 'Main Branch',
    },
  });

  // 4. Doctors
  const doctorsData = [
    {
      email: 'doctor@hos.demo',
      fullName: 'Dr. Mahmudul Hasan',
      phone: '01700000010',
      specialty: 'Cardiology',
      qualifications: 'MBBS (DMC), MD (Cardiology), FCPS',
      experienceYears: 12,
      consultationFee: 1000,
      chamberName: 'CareQueue Heart & Medical Center',
      chamberAddress: 'House 18, Road 6, Dhanmondi, Dhaka',
      about: 'Senior Cardiologist specializing in hypertension, chest pain evaluation, and preventive heart care.',
      avgConsultMinutes: 15,
    },
    {
      email: 'doctor2@hos.demo',
      fullName: 'Dr. Farhana Rahman',
      phone: '01700000011',
      specialty: 'Internal Medicine',
      qualifications: 'MBBS, FCPS (Medicine), MACP',
      experienceYears: 9,
      consultationFee: 800,
      chamberName: 'CareQueue Heart & Medical Center',
      chamberAddress: 'House 18, Road 6, Dhanmondi, Dhaka',
      about: 'Internal Medicine specialist focusing on fever, diabetes, thyroid disorders, and general adult care.',
      avgConsultMinutes: 10,
    },
    {
      email: 'doctor3@hos.demo',
      fullName: 'Dr. Tariqul Islam',
      phone: '01700000012',
      specialty: 'Pediatrics',
      qualifications: 'MBBS, DCH, FCPS (Pediatrics)',
      experienceYears: 7,
      consultationFee: 700,
      chamberName: 'CareQueue Heart & Medical Center',
      chamberAddress: 'House 18, Road 6, Dhanmondi, Dhaka',
      about: 'Child health specialist providing compassionate care for infants, children, and adolescents.',
      avgConsultMinutes: 15,
    },
  ];

  const doctorProfiles = [];

  for (const doc of doctorsData) {
    const user = await prisma.user.upsert({
      where: { email: doc.email },
      update: {},
      create: {
        email: doc.email,
        passwordHash,
        fullName: doc.fullName,
        phone: doc.phone,
        role: Role.DOCTOR,
        branch: 'Main Branch',
      },
    });

    const profile = await prisma.doctorProfile.upsert({
      where: { userId: user.id },
      update: {
        qualifications: doc.qualifications,
        experienceYears: doc.experienceYears,
        consultationFee: doc.consultationFee,
        chamberName: doc.chamberName,
        chamberAddress: doc.chamberAddress,
        about: doc.about,
      },
      create: {
        userId: user.id,
        specialty: doc.specialty,
        qualifications: doc.qualifications,
        experienceYears: doc.experienceYears,
        consultationFee: doc.consultationFee,
        chamberName: doc.chamberName,
        chamberAddress: doc.chamberAddress,
        about: doc.about,
        avgConsultMinutes: doc.avgConsultMinutes,
        branch: 'Main Branch',
        isActive: true,
      },
    });

    doctorProfiles.push(profile);
  }

  // 5. Clean up any past-dated BOOKED appointments and seed sessions for today + next 2 days
  const today = getDhakaDateString(0);
  await prisma.appointment.deleteMany({
    where: {
      appointmentDate: { lt: today },
      status: AppointmentStatus.BOOKED,
    },
  });

  let firstDoctorTodaySessionId: string | null = null;

  const sessionTemplates = [
    { sessionName: 'Morning', startTime: '09:00', endTime: '13:00' },
    { sessionName: 'Evening', startTime: '17:00', endTime: '21:00' },
  ];

  for (const profile of doctorProfiles) {
    for (let dayOffset = 0; dayOffset < 3; dayOffset++) {
      const sessionDate = getDhakaDateString(dayOffset);
      for (const tpl of sessionTemplates) {
        const existing = await prisma.scheduleSession.findFirst({
          where: {
            doctorId: profile.id,
            sessionDate,
            startTime: tpl.startTime,
          },
        });

        const session =
          existing ??
          (await prisma.scheduleSession.create({
            data: {
              doctorId: profile.id,
              sessionDate,
              sessionName: tpl.sessionName,
              startTime: tpl.startTime,
              endTime: tpl.endTime,
              slotDurationMinutes: profile.avgConsultMinutes,
              capacity: 30,
              status: 'ACTIVE',
            },
          }));

        if (
          profile.id === doctorProfiles[0].id &&
          sessionDate === today &&
          tpl.sessionName === 'Morning'
        ) {
          firstDoctorTodaySessionId = session.id;
        }
      }
    }
  }

  // 6. Seed a few appointments for today's Morning session for Dr. Mahmudul Hasan
  if (firstDoctorTodaySessionId) {
    const docId = doctorProfiles[0].id;
    const existingCount = await prisma.appointment.count({
      where: { scheduleSessionId: firstDoctorTodaySessionId },
    });

    if (existingCount === 0) {
      await prisma.$transaction(async (tx) => {
        await tx.scheduleSession.update({
          where: { id: firstDoctorTodaySessionId! },
          data: { lastSerial: 3 },
        });

        const dateCompact = today.replace(/-/g, '');
        await tx.appointment.createMany({
          data: [
            {
              patientId: patient2.id,
              doctorId: docId,
              scheduleSessionId: firstDoctorTodaySessionId!,
              appointmentDate: today,
              startTime: '09:00',
              endTime: '13:00',
              serialNumber: 1,
              referenceCode: `CQ-${dateCompact}-0001`,
              patientType: 'New Patient',
              visitType: 'New Problem',
              notes: 'Chest discomfort for 2 days',
              status: AppointmentStatus.IN_CONSULTATION,
            },
            {
              patientId: patient3.id,
              doctorId: docId,
              scheduleSessionId: firstDoctorTodaySessionId!,
              appointmentDate: today,
              startTime: '09:00',
              endTime: '13:00',
              serialNumber: 2,
              referenceCode: `CQ-${dateCompact}-0002`,
              patientType: 'Old Patient',
              visitType: 'Report Discussion',
              notes: 'Discuss ECG & lipid profile report',
              status: AppointmentStatus.CHECKED_IN,
            },
            {
              patientId: patient1.id,
              doctorId: docId,
              scheduleSessionId: firstDoctorTodaySessionId!,
              appointmentDate: today,
              startTime: '09:00',
              endTime: '13:00',
              serialNumber: 3,
              referenceCode: `CQ-${dateCompact}-0003`,
              patientType: 'Old Patient',
              visitType: 'Follow-up / Progress',
              notes: 'Blood pressure medication follow-up',
              status: AppointmentStatus.BOOKED,
            },
          ],
        });
      });
    }
  }

  console.log('Seed completed successfully.');
}

main()
  .catch((e) => {
    console.error('Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
