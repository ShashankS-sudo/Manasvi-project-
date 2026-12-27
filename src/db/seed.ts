import { eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  activityLogs,
  beds,
  departments,
  equipment,
  historicalMetrics,
  inventoryItems,
  inventoryTransactions,
  notifications,
  patients,
  roles,
  staff,
  users,
} from './schema.ts';
import { hashPassword } from '../lib/auth-crypto.ts';
import { generateAndPersistPredictions } from '../lib/forecasting.ts';
import { generateAllocationRecommendations } from '../lib/optimizer.ts';

function daysAgoStr(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

function daysAheadStr(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function ensureRolesExist() {
  const roleSeeds = [
    {
      name: 'admin',
      label: 'Administrator',
      description: 'Full operational and governance access across all hospital modules.',
      permissions:
        'dashboard,patients,beds,staff,equipment,inventory,predictions,allocations,reports,settings,delete,approve_allocations,manage_users',
    },
    {
      name: 'manager',
      label: 'Department Manager',
      description: 'Operational control over clinical resources, forecasts, and allocations.',
      permissions:
        'dashboard,patients,beds,staff,equipment,inventory,predictions,allocations,reports,approve_allocations',
    },
    {
      name: 'staff',
      label: 'Hospital Staff',
      description: 'Day-to-day clinical admission, bed status, equipment, and stock updates.',
      permissions: 'dashboard,patients,beds,staff,equipment,inventory,predictions,reports',
    },
  ];

  for (const r of roleSeeds) {
    await db
      .insert(roles)
      .values(r)
      .onConflictDoNothing({ target: roles.name });
  }
}

export async function seedHospitalData(forceReset = false): Promise<{ seeded: boolean; message: string }> {
  await ensureRolesExist();

  const existingDepts = await db.select().from(departments);
  if (existingDepts.length > 0 && !forceReset) {
    return { seeded: false, message: 'Hospital dataset already initialized.' };
  }

  if (forceReset) {
    await db.delete(activityLogs);
    await db.delete(notifications);
    await db.delete(inventoryTransactions);
    await db.delete(historicalMetrics);
    await db.delete(patients);
    await db.delete(beds);
    await db.delete(staff);
    await db.delete(equipment);
    await db.delete(inventoryItems);
    await db.delete(departments);
  }

  // 1. Departments
  const deptSeedData = [
    { code: 'ICU', name: 'Intensive Care Unit', floor: 'Floor 4', headName: 'Dr. Elena Rostova', minStaffThreshold: 6, occupancyAlertPct: 80 },
    { code: 'ER', name: 'Emergency Medicine', floor: 'Floor 1', headName: 'Dr. Marcus Vance', minStaffThreshold: 6, occupancyAlertPct: 85 },
    { code: 'CARD', name: 'Cardiology', floor: 'Floor 3', headName: 'Dr. Priya Nair', minStaffThreshold: 4, occupancyAlertPct: 85 },
    { code: 'GEN', name: 'General Medicine', floor: 'Floor 2', headName: 'Dr. Samuel Okafor', minStaffThreshold: 5, occupancyAlertPct: 85 },
    { code: 'ORTH', name: 'Orthopedics', floor: 'Floor 3', headName: 'Dr. Hannah Lindqvist', minStaffThreshold: 4, occupancyAlertPct: 85 },
    { code: 'PED', name: 'Pediatrics', floor: 'Floor 2', headName: 'Dr. David Chen', minStaffThreshold: 4, occupancyAlertPct: 80 },
  ];

  const insertedDepts = await db.insert(departments).values(deptSeedData).returning();
  const dByCode = new Map(insertedDepts.map((d) => [d.code, d]));

  // Optional demo password account only if env vars are explicitly configured (never hardcode prod passwords)
  const demoEmail = process.env['DEMO_ADMIN_EMAIL']?.trim().toLowerCase();
  const demoPassword = process.env['DEMO_ADMIN_PASSWORD']?.trim();
  if (demoEmail && demoPassword) {
    const [adminRole] = await db.select().from(roles).where(eq(roles.name, 'admin'));
    if (adminRole) {
      await db
        .insert(users)
        .values({
          uid: `local-admin-${demoEmail}`,
          email: demoEmail,
          fullName: 'Dr. Jordan Mercer',
          passwordHash: hashPassword(demoPassword),
          roleId: adminRole.id,
          departmentId: dByCode.get('GEN')?.id ?? null,
          authProvider: 'password',
          isActive: true,
        })
        .onConflictDoNothing({ target: users.email });
    }
  }

  // 2. Beds across 4 wards (44 total beds)
  const bedSeed: Array<typeof beds.$inferInsert> = [
    // ICU (8 beds — high occupancy for realistic alerts)
    { bedCode: 'ICU-101', ward: 'ICU', departmentId: dByCode.get('ICU')!.id, status: 'Occupied', dailyRate: 1250, notes: 'Ventilator-equipped bay' },
    { bedCode: 'ICU-102', ward: 'ICU', departmentId: dByCode.get('ICU')!.id, status: 'Occupied', dailyRate: 1250, notes: 'Cardiac telemetry bay' },
    { bedCode: 'ICU-103', ward: 'ICU', departmentId: dByCode.get('ICU')!.id, status: 'Occupied', dailyRate: 1250, notes: 'Negative pressure isolation' },
    { bedCode: 'ICU-104', ward: 'ICU', departmentId: dByCode.get('ICU')!.id, status: 'Occupied', dailyRate: 1250, notes: 'Post-surgical monitoring' },
    { bedCode: 'ICU-105', ward: 'ICU', departmentId: dByCode.get('ICU')!.id, status: 'Occupied', dailyRate: 1250, notes: 'Standard ICU bay' },
    { bedCode: 'ICU-106', ward: 'ICU', departmentId: dByCode.get('ICU')!.id, status: 'Occupied', dailyRate: 1250, notes: 'Renal support ready' },
    { bedCode: 'ICU-107', ward: 'ICU', departmentId: dByCode.get('ICU')!.id, status: 'Occupied', dailyRate: 1250, notes: 'High-dependency monitoring' },
    { bedCode: 'ICU-108', ward: 'ICU', departmentId: dByCode.get('ICU')!.id, status: 'Reserved', dailyRate: 1250, notes: 'Held for scheduled cardiac transfer' },

    // Emergency (8 beds)
    { bedCode: 'ER-01', ward: 'Emergency', departmentId: dByCode.get('ER')!.id, status: 'Occupied', dailyRate: 680, notes: 'Trauma bay 1' },
    { bedCode: 'ER-02', ward: 'Emergency', departmentId: dByCode.get('ER')!.id, status: 'Occupied', dailyRate: 680, notes: 'Trauma bay 2' },
    { bedCode: 'ER-03', ward: 'Emergency', departmentId: dByCode.get('ER')!.id, status: 'Occupied', dailyRate: 620, notes: 'Acute triage' },
    { bedCode: 'ER-04', ward: 'Emergency', departmentId: dByCode.get('ER')!.id, status: 'Occupied', dailyRate: 620, notes: 'Observation bay' },
    { bedCode: 'ER-05', ward: 'Emergency', departmentId: dByCode.get('ER')!.id, status: 'Occupied', dailyRate: 620, notes: 'Respiratory assessment' },
    { bedCode: 'ER-06', ward: 'Emergency', departmentId: dByCode.get('ER')!.id, status: 'Occupied', dailyRate: 620, notes: 'Rapid assessment' },
    { bedCode: 'ER-07', ward: 'Emergency', departmentId: dByCode.get('ER')!.id, status: 'Available', dailyRate: 620, notes: 'Sanitized and ready' },
    { bedCode: 'ER-08', ward: 'Emergency', departmentId: dByCode.get('ER')!.id, status: 'Maintenance', dailyRate: 620, notes: 'Monitor bracket calibration' },

    // Cardiology (7 beds)
    { bedCode: 'CARD-201', ward: 'Private Ward', departmentId: dByCode.get('CARD')!.id, status: 'Occupied', dailyRate: 780, notes: 'Telemetry suite' },
    { bedCode: 'CARD-202', ward: 'Private Ward', departmentId: dByCode.get('CARD')!.id, status: 'Occupied', dailyRate: 780, notes: 'Step-down suite' },
    { bedCode: 'CARD-203', ward: 'General Ward', departmentId: dByCode.get('CARD')!.id, status: 'Occupied', dailyRate: 420, notes: 'Shared cardiac wing' },
    { bedCode: 'CARD-204', ward: 'General Ward', departmentId: dByCode.get('CARD')!.id, status: 'Occupied', dailyRate: 420, notes: 'Shared cardiac wing' },
    { bedCode: 'CARD-205', ward: 'General Ward', departmentId: dByCode.get('CARD')!.id, status: 'Available', dailyRate: 420, notes: 'Ready for admission' },
    { bedCode: 'CARD-206', ward: 'Private Ward', departmentId: dByCode.get('CARD')!.id, status: 'Available', dailyRate: 780, notes: 'Telemetry suite' },
    { bedCode: 'CARD-207', ward: 'Private Ward', departmentId: dByCode.get('CARD')!.id, status: 'Reserved', dailyRate: 780, notes: 'Post-cath lab reservation' },

    // General Medicine (9 beds)
    { bedCode: 'GEN-301', ward: 'General Ward', departmentId: dByCode.get('GEN')!.id, status: 'Occupied', dailyRate: 340, notes: 'Window bay' },
    { bedCode: 'GEN-302', ward: 'General Ward', departmentId: dByCode.get('GEN')!.id, status: 'Occupied', dailyRate: 340, notes: 'Standard bed' },
    { bedCode: 'GEN-303', ward: 'General Ward', departmentId: dByCode.get('GEN')!.id, status: 'Occupied', dailyRate: 340, notes: 'Standard bed' },
    { bedCode: 'GEN-304', ward: 'General Ward', departmentId: dByCode.get('GEN')!.id, status: 'Occupied', dailyRate: 340, notes: 'Standard bed' },
    { bedCode: 'GEN-305', ward: 'General Ward', departmentId: dByCode.get('GEN')!.id, status: 'Available', dailyRate: 340, notes: 'Ready for turnover' },
    { bedCode: 'GEN-306', ward: 'General Ward', departmentId: dByCode.get('GEN')!.id, status: 'Available', dailyRate: 340, notes: 'Ready for admission' },
    { bedCode: 'GEN-307', ward: 'Private Ward', departmentId: dByCode.get('GEN')!.id, status: 'Available', dailyRate: 640, notes: 'Single occupancy room' },
    { bedCode: 'GEN-308', ward: 'General Ward', departmentId: dByCode.get('GEN')!.id, status: 'Available', dailyRate: 340, notes: 'Standard bed' },
    { bedCode: 'GEN-309', ward: 'General Ward', departmentId: dByCode.get('GEN')!.id, status: 'Available', dailyRate: 340, notes: 'Overflow eligible' },

    // Orthopedics (6 beds)
    { bedCode: 'ORTH-401', ward: 'General Ward', departmentId: dByCode.get('ORTH')!.id, status: 'Occupied', dailyRate: 410, notes: 'Traction ready' },
    { bedCode: 'ORTH-402', ward: 'General Ward', departmentId: dByCode.get('ORTH')!.id, status: 'Occupied', dailyRate: 410, notes: 'Recovery bay' },
    { bedCode: 'ORTH-403', ward: 'Private Ward', departmentId: dByCode.get('ORTH')!.id, status: 'Available', dailyRate: 720, notes: 'Rehab suite' },
    { bedCode: 'ORTH-404', ward: 'General Ward', departmentId: dByCode.get('ORTH')!.id, status: 'Available', dailyRate: 410, notes: 'Ready' },
    { bedCode: 'ORTH-405', ward: 'General Ward', departmentId: dByCode.get('ORTH')!.id, status: 'Available', dailyRate: 410, notes: 'Ready' },
    { bedCode: 'ORTH-406', ward: 'Private Ward', departmentId: dByCode.get('ORTH')!.id, status: 'Maintenance', dailyRate: 720, notes: 'Motorized lift servicing' },

    // Pediatrics (6 beds)
    { bedCode: 'PED-501', ward: 'General Ward', departmentId: dByCode.get('PED')!.id, status: 'Occupied', dailyRate: 390, notes: 'Family-assisted bay' },
    { bedCode: 'PED-502', ward: 'General Ward', departmentId: dByCode.get('PED')!.id, status: 'Occupied', dailyRate: 390, notes: 'Isolation capable' },
    { bedCode: 'PED-503', ward: 'Private Ward', departmentId: dByCode.get('PED')!.id, status: 'Available', dailyRate: 680, notes: 'Pediatric private room' },
    { bedCode: 'PED-504', ward: 'General Ward', departmentId: dByCode.get('PED')!.id, status: 'Available', dailyRate: 390, notes: 'Ready' },
    { bedCode: 'PED-505', ward: 'General Ward', departmentId: dByCode.get('PED')!.id, status: 'Available', dailyRate: 390, notes: 'Ready' },
    { bedCode: 'PED-506', ward: 'General Ward', departmentId: dByCode.get('PED')!.id, status: 'Reserved', dailyRate: 390, notes: 'Scheduled morning admission' },
  ];

  const insertedBeds = await db.insert(beds).values(bedSeed).returning();
  const bedByCode = new Map(insertedBeds.map((b) => [b.bedCode, b]));

  // 3. Synthetic Patients (25 active + 5 discharged)
  const patientSeed: Array<typeof patients.$inferInsert> = [
    // ICU (7)
    { patientCode: 'PT-1001', fullName: 'Arthur Pendelton', age: 68, gender: 'Male', contactPhone: '555-0101', contactEmail: 'a.pendelton@example.org', diagnosis: 'Acute respiratory distress', departmentId: dByCode.get('ICU')!.id, bedId: bedByCode.get('ICU-101')!.id, admissionDate: daysAgoStr(6), status: 'Critical' },
    { patientCode: 'PT-1002', fullName: 'Nadia Al-Mansoor', age: 54, gender: 'Female', contactPhone: '555-0102', contactEmail: 'n.mansoor@example.org', diagnosis: 'Septic shock recovery', departmentId: dByCode.get('ICU')!.id, bedId: bedByCode.get('ICU-102')!.id, admissionDate: daysAgoStr(4), status: 'Critical' },
    { patientCode: 'PT-1003', fullName: 'Robert Kowalski', age: 72, gender: 'Male', contactPhone: '555-0103', contactEmail: 'r.kowalski@example.org', diagnosis: 'Severe viral pneumonia', departmentId: dByCode.get('ICU')!.id, bedId: bedByCode.get('ICU-103')!.id, admissionDate: daysAgoStr(5), status: 'Critical' },
    { patientCode: 'PT-1004', fullName: 'Grace Takahashi', age: 61, gender: 'Female', contactPhone: '555-0104', contactEmail: 'g.takahashi@example.org', diagnosis: 'Post-operative neuro monitoring', departmentId: dByCode.get('ICU')!.id, bedId: bedByCode.get('ICU-104')!.id, admissionDate: daysAgoStr(2), status: 'Admitted' },
    { patientCode: 'PT-1005', fullName: 'Victor Morales', age: 59, gender: 'Male', contactPhone: '555-0105', contactEmail: 'v.morales@example.org', diagnosis: 'Acute decompensated heart failure', departmentId: dByCode.get('ICU')!.id, bedId: bedByCode.get('ICU-105')!.id, admissionDate: daysAgoStr(3), status: 'Critical' },
    { patientCode: 'PT-1006', fullName: 'Linnea Bergstrom', age: 49, gender: 'Female', contactPhone: '555-0106', contactEmail: 'l.bergstrom@example.org', diagnosis: 'Acute kidney injury', departmentId: dByCode.get('ICU')!.id, bedId: bedByCode.get('ICU-106')!.id, admissionDate: daysAgoStr(4), status: 'Admitted' },
    { patientCode: 'PT-1007', fullName: 'Thomas Gallagher', age: 65, gender: 'Male', contactPhone: '555-0107', contactEmail: 't.gallagher@example.org', diagnosis: 'Pulmonary embolism', departmentId: dByCode.get('ICU')!.id, bedId: bedByCode.get('ICU-107')!.id, admissionDate: daysAgoStr(1), status: 'Critical' },

    // ER (6)
    { patientCode: 'PT-1008', fullName: 'Maya Patel', age: 31, gender: 'Female', contactPhone: '555-0108', contactEmail: 'm.patel@example.org', diagnosis: 'Motor vehicle trauma', departmentId: dByCode.get('ER')!.id, bedId: bedByCode.get('ER-01')!.id, admissionDate: daysAgoStr(0), status: 'Critical' },
    { patientCode: 'PT-1009', fullName: 'Carlos Mendez', age: 44, gender: 'Male', contactPhone: '555-0109', contactEmail: 'c.mendez@example.org', diagnosis: 'Acute chest pain evaluation', departmentId: dByCode.get('ER')!.id, bedId: bedByCode.get('ER-02')!.id, admissionDate: daysAgoStr(0), status: 'Under Observation' },
    { patientCode: 'PT-1010', fullName: 'Sophia Bennett', age: 27, gender: 'Female', contactPhone: '555-0110', contactEmail: 's.bennett@example.org', diagnosis: 'Severe asthma exacerbation', departmentId: dByCode.get('ER')!.id, bedId: bedByCode.get('ER-03')!.id, admissionDate: daysAgoStr(1), status: 'Admitted' },
    { patientCode: 'PT-1011', fullName: 'Liam O\'Connor', age: 38, gender: 'Male', contactPhone: '555-0111', contactEmail: 'l.oconnor@example.org', diagnosis: 'Compound radial fracture', departmentId: dByCode.get('ER')!.id, bedId: bedByCode.get('ER-04')!.id, admissionDate: daysAgoStr(0), status: 'Admitted' },
    { patientCode: 'PT-1012', fullName: 'Aisha Mensah', age: 29, gender: 'Female', contactPhone: '555-0112', contactEmail: 'a.mensah@example.org', diagnosis: 'Acute appendicitis', departmentId: dByCode.get('ER')!.id, bedId: bedByCode.get('ER-05')!.id, admissionDate: daysAgoStr(1), status: 'Under Observation' },
    { patientCode: 'PT-1013', fullName: 'Daniel Park', age: 52, gender: 'Male', contactPhone: '555-0113', contactEmail: 'd.park@example.org', diagnosis: 'Hypertensive crisis', departmentId: dByCode.get('ER')!.id, bedId: bedByCode.get('ER-06')!.id, admissionDate: daysAgoStr(0), status: 'Admitted' },

    // Cardiology (4)
    { patientCode: 'PT-1014', fullName: 'Evelyn Sinclair', age: 66, gender: 'Female', contactPhone: '555-0114', contactEmail: 'e.sinclair@example.org', diagnosis: 'Atrial fibrillation ablation recovery', departmentId: dByCode.get('CARD')!.id, bedId: bedByCode.get('CARD-201')!.id, admissionDate: daysAgoStr(3), status: 'Admitted' },
    { patientCode: 'PT-1015', fullName: 'Kenji Watanabe', age: 58, gender: 'Male', contactPhone: '555-0115', contactEmail: 'k.watanabe@example.org', diagnosis: 'Non-ST elevation MI', departmentId: dByCode.get('CARD')!.id, bedId: bedByCode.get('CARD-202')!.id, admissionDate: daysAgoStr(5), status: 'Admitted' },
    { patientCode: 'PT-1016', fullName: 'Beatrice Laurent', age: 71, gender: 'Female', contactPhone: '555-0116', contactEmail: 'b.laurent@example.org', diagnosis: 'Valvular stenosis workup', departmentId: dByCode.get('CARD')!.id, bedId: bedByCode.get('CARD-203')!.id, admissionDate: daysAgoStr(2), status: 'Under Observation' },
    { patientCode: 'PT-1017', fullName: 'Owen Pritchard', age: 63, gender: 'Male', contactPhone: '555-0117', contactEmail: 'o.pritchard@example.org', diagnosis: 'Pacemaker implantation', departmentId: dByCode.get('CARD')!.id, bedId: bedByCode.get('CARD-204')!.id, admissionDate: daysAgoStr(1), status: 'Admitted' },

    // General Medicine (4)
    { patientCode: 'PT-1018', fullName: 'Fatima Hassan', age: 47, gender: 'Female', contactPhone: '555-0118', contactEmail: 'f.hassan@example.org', diagnosis: 'Diabetic ketoacidosis recovery', departmentId: dByCode.get('GEN')!.id, bedId: bedByCode.get('GEN-301')!.id, admissionDate: daysAgoStr(3), status: 'Admitted' },
    { patientCode: 'PT-1019', fullName: 'Gregory Hoffman', age: 55, gender: 'Male', contactPhone: '555-0119', contactEmail: 'g.hoffman@example.org', diagnosis: 'Community-acquired pneumonia', departmentId: dByCode.get('GEN')!.id, bedId: bedByCode.get('GEN-302')!.id, admissionDate: daysAgoStr(4), status: 'Admitted' },
    { patientCode: 'PT-1020', fullName: 'Chloe Nguyen', age: 34, gender: 'Female', contactPhone: '555-0120', contactEmail: 'c.nguyen@example.org', diagnosis: 'Acute pyelonephritis', departmentId: dByCode.get('GEN')!.id, bedId: bedByCode.get('GEN-303')!.id, admissionDate: daysAgoStr(2), status: 'Under Observation' },
    { patientCode: 'PT-1021', fullName: 'Benjamin Brooks', age: 60, gender: 'Male', contactPhone: '555-0121', contactEmail: 'b.brooks@example.org', diagnosis: 'Electrolyte imbalance', departmentId: dByCode.get('GEN')!.id, bedId: bedByCode.get('GEN-304')!.id, admissionDate: daysAgoStr(1), status: 'Admitted' },

    // Orthopedics (2)
    { patientCode: 'PT-1022', fullName: 'Margaret Foley', age: 74, gender: 'Female', contactPhone: '555-0122', contactEmail: 'm.foley@example.org', diagnosis: 'Total hip arthroplasty recovery', departmentId: dByCode.get('ORTH')!.id, bedId: bedByCode.get('ORTH-401')!.id, admissionDate: daysAgoStr(3), status: 'Admitted' },
    { patientCode: 'PT-1023', fullName: 'Tariq Siddiqui', age: 36, gender: 'Male', contactPhone: '555-0123', contactEmail: 't.siddiqui@example.org', diagnosis: 'ACL reconstruction post-op', departmentId: dByCode.get('ORTH')!.id, bedId: bedByCode.get('ORTH-402')!.id, admissionDate: daysAgoStr(1), status: 'Admitted' },

    // Pediatrics (2)
    { patientCode: 'PT-1024', fullName: 'Leo Alvarez', age: 7, gender: 'Male', contactPhone: '555-0124', contactEmail: 'family.alvarez@example.org', diagnosis: 'RSV bronchiolitis observation', departmentId: dByCode.get('PED')!.id, bedId: bedByCode.get('PED-501')!.id, admissionDate: daysAgoStr(2), status: 'Admitted' },
    { patientCode: 'PT-1025', fullName: 'Amara Boateng', age: 11, gender: 'Female', contactPhone: '555-0125', contactEmail: 'family.boateng@example.org', diagnosis: 'Acute dehydration monitoring', departmentId: dByCode.get('PED')!.id, bedId: bedByCode.get('PED-502')!.id, admissionDate: daysAgoStr(1), status: 'Under Observation' },

    // Discharged historical patients (4)
    { patientCode: 'PT-0996', fullName: 'Rachel Kim', age: 42, gender: 'Female', contactPhone: '555-0196', contactEmail: 'r.kim@example.org', diagnosis: 'Laparoscopic cholecystectomy', departmentId: dByCode.get('GEN')!.id, bedId: null, admissionDate: daysAgoStr(11), dischargeDate: daysAgoStr(8), status: 'Discharged' },
    { patientCode: 'PT-0997', fullName: 'Jonas Richter', age: 51, gender: 'Male', contactPhone: '555-0197', contactEmail: 'j.richter@example.org', diagnosis: 'Mild concussion observation', departmentId: dByCode.get('ER')!.id, bedId: null, admissionDate: daysAgoStr(9), dischargeDate: daysAgoStr(7), status: 'Discharged' },
    { patientCode: 'PT-0998', fullName: 'Sienna Foster', age: 29, gender: 'Female', contactPhone: '555-0198', contactEmail: 's.foster@example.org', diagnosis: 'Tibia ORIF recovery', departmentId: dByCode.get('ORTH')!.id, bedId: null, admissionDate: daysAgoStr(14), dischargeDate: daysAgoStr(10), status: 'Discharged' },
    { patientCode: 'PT-0999', fullName: 'Noah Patel', age: 9, gender: 'Male', contactPhone: '555-0199', contactEmail: 'family.npatel@example.org', diagnosis: 'Acute gastroenteritis', departmentId: dByCode.get('PED')!.id, bedId: null, admissionDate: daysAgoStr(8), dischargeDate: daysAgoStr(6), status: 'Discharged' },
  ];

  await db.insert(patients).values(patientSeed);

  // 4. Staff (26 records across roles & departments — ICU intentionally slightly under threshold for demo alert!)
  const staffSeed: Array<typeof staff.$inferInsert> = [
    // ICU (5 active — threshold is 6 -> triggers shortage alert!)
    { staffCode: 'ST-201', fullName: 'Dr. Elena Rostova', designation: 'Doctor', specialty: 'Critical Care Medicine', departmentId: dByCode.get('ICU')!.id, phone: '555-2201', email: 'e.rostova@meridiancare.org', shift: 'Morning', availability: 'On Duty', workloadPct: 91, patientsAssigned: 5 },
    { staffCode: 'ST-202', fullName: 'Dr. Arun Subramanian', designation: 'Doctor', specialty: 'Pulmonary Intensivist', departmentId: dByCode.get('ICU')!.id, phone: '555-2202', email: 'a.subramanian@meridiancare.org', shift: 'Night', availability: 'On Duty', workloadPct: 86, patientsAssigned: 4 },
    { staffCode: 'ST-203', fullName: 'Claire Moreau', designation: 'Nurse', specialty: 'ICU CCRN', departmentId: dByCode.get('ICU')!.id, phone: '555-2203', email: 'c.moreau@meridiancare.org', shift: 'Morning', availability: 'On Duty', workloadPct: 94, patientsAssigned: 3 },
    { staffCode: 'ST-204', fullName: 'Mateo Silva', designation: 'Nurse', specialty: 'Critical Care Nursing', departmentId: dByCode.get('ICU')!.id, phone: '555-2204', email: 'm.silva@meridiancare.org', shift: 'Evening', availability: 'On Duty', workloadPct: 88, patientsAssigned: 3 },
    { staffCode: 'ST-205', fullName: 'Tessa Lindholm', designation: 'Technician', specialty: 'Respiratory Therapy', departmentId: dByCode.get('ICU')!.id, phone: '555-2205', email: 't.lindholm@meridiancare.org', shift: 'Morning', availability: 'Available', workloadPct: 79, patientsAssigned: 4 },
    { staffCode: 'ST-206', fullName: 'Derek Holloway', designation: 'Nurse', specialty: 'ICU CCRN', departmentId: dByCode.get('ICU')!.id, phone: '555-2206', email: 'd.holloway@meridiancare.org', shift: 'Night', availability: 'On Leave', workloadPct: 0, patientsAssigned: 0 },

    // Emergency (6 active)
    { staffCode: 'ST-207', fullName: 'Dr. Marcus Vance', designation: 'Doctor', specialty: 'Emergency Trauma', departmentId: dByCode.get('ER')!.id, phone: '555-2207', email: 'm.vance@meridiancare.org', shift: 'Morning', availability: 'On Duty', workloadPct: 85, patientsAssigned: 6 },
    { staffCode: 'ST-208', fullName: 'Dr. Leila Haddad', designation: 'Doctor', specialty: 'Acute Care', departmentId: dByCode.get('ER')!.id, phone: '555-2208', email: 'l.haddad@meridiancare.org', shift: 'Evening', availability: 'On Duty', workloadPct: 82, patientsAssigned: 5 },
    { staffCode: 'ST-209', fullName: 'Jordan Bell', designation: 'Nurse', specialty: 'Triage Lead', departmentId: dByCode.get('ER')!.id, phone: '555-2209', email: 'j.bell@meridiancare.org', shift: 'Morning', availability: 'On Duty', workloadPct: 89, patientsAssigned: 5 },
    { staffCode: 'ST-210', fullName: 'Priyanka Sharma', designation: 'Nurse', specialty: 'Trauma Nursing', departmentId: dByCode.get('ER')!.id, phone: '555-2210', email: 'p.sharma@meridiancare.org', shift: 'Night', availability: 'Available', workloadPct: 74, patientsAssigned: 4 },
    { staffCode: 'ST-211', fullName: 'Caleb Dawson', designation: 'Technician', specialty: 'Emergency Imaging', departmentId: dByCode.get('ER')!.id, phone: '555-2211', email: 'c.dawson@meridiancare.org', shift: 'Evening', availability: 'On Duty', workloadPct: 76, patientsAssigned: 5 },
    { staffCode: 'ST-212', fullName: 'Anita Gomez', designation: 'Administrative', specialty: 'ER Admissions Coord.', departmentId: dByCode.get('ER')!.id, phone: '555-2212', email: 'a.gomez@meridiancare.org', shift: 'Morning', availability: 'On Duty', workloadPct: 68, patientsAssigned: 0 },

    // Cardiology (4 active)
    { staffCode: 'ST-213', fullName: 'Dr. Priya Nair', designation: 'Doctor', specialty: 'Interventional Cardiology', departmentId: dByCode.get('CARD')!.id, phone: '555-2213', email: 'p.nair@meridiancare.org', shift: 'Morning', availability: 'On Duty', workloadPct: 74, patientsAssigned: 4 },
    { staffCode: 'ST-214', fullName: 'Dr. Henrik Solberg', designation: 'Doctor', specialty: 'Electrophysiology', departmentId: dByCode.get('CARD')!.id, phone: '555-2214', email: 'h.solberg@meridiancare.org', shift: 'Evening', availability: 'Available', workloadPct: 62, patientsAssigned: 3 },
    { staffCode: 'ST-215', fullName: 'Miriam Adeyemi', designation: 'Nurse', specialty: 'Telemetry Nursing', departmentId: dByCode.get('CARD')!.id, phone: '555-2215', email: 'm.adeyemi@meridiancare.org', shift: 'Morning', availability: 'On Duty', workloadPct: 71, patientsAssigned: 4 },
    { staffCode: 'ST-216', fullName: 'Evan Kowalczyk', designation: 'Technician', specialty: 'Cardiac Sonography', departmentId: dByCode.get('CARD')!.id, phone: '555-2216', email: 'e.kowalczyk@meridiancare.org', shift: 'Morning', availability: 'On Duty', workloadPct: 65, patientsAssigned: 3 },

    // General Medicine (5 active)
    { staffCode: 'ST-217', fullName: 'Dr. Samuel Okafor', designation: 'Doctor', specialty: 'Internal Medicine', departmentId: dByCode.get('GEN')!.id, phone: '555-2217', email: 's.okafor@meridiancare.org', shift: 'Morning', availability: 'On Duty', workloadPct: 63, patientsAssigned: 4 },
    { staffCode: 'ST-218', fullName: 'Dr. Grace Osei', designation: 'Doctor', specialty: 'Hospitalist', departmentId: dByCode.get('GEN')!.id, phone: '555-2218', email: 'g.osei@meridiancare.org', shift: 'Evening', availability: 'Available', workloadPct: 54, patientsAssigned: 3 },
    { staffCode: 'ST-219', fullName: 'Laura Jennings', designation: 'Nurse', specialty: 'Medical-Surgical', departmentId: dByCode.get('GEN')!.id, phone: '555-2219', email: 'l.jennings@meridiancare.org', shift: 'Morning', availability: 'On Duty', workloadPct: 58, patientsAssigned: 4 },
    { staffCode: 'ST-220', fullName: 'Omar Farooq', designation: 'Nurse', specialty: 'Medical-Surgical', departmentId: dByCode.get('GEN')!.id, phone: '555-2220', email: 'o.farooq@meridiancare.org', shift: 'Night', availability: 'Available', workloadPct: 49, patientsAssigned: 3 },
    { staffCode: 'ST-221', fullName: 'Sandra Meyer', designation: 'Administrative', specialty: 'Discharge Planning', departmentId: dByCode.get('GEN')!.id, phone: '555-2221', email: 's.meyer@meridiancare.org', shift: 'Morning', availability: 'On Duty', workloadPct: 61, patientsAssigned: 0 },

    // Orthopedics (4 active)
    { staffCode: 'ST-222', fullName: 'Dr. Hannah Lindqvist', designation: 'Doctor', specialty: 'Orthopedic Surgery', departmentId: dByCode.get('ORTH')!.id, phone: '555-2222', email: 'h.lindqvist@meridiancare.org', shift: 'Morning', availability: 'On Duty', workloadPct: 56, patientsAssigned: 2 },
    { staffCode: 'ST-223', fullName: 'Noah Callahan', designation: 'Nurse', specialty: 'Post-Op Recovery', departmentId: dByCode.get('ORTH')!.id, phone: '555-2223', email: 'n.callahan@meridiancare.org', shift: 'Evening', availability: 'Available', workloadPct: 45, patientsAssigned: 2 },
    { staffCode: 'ST-224', fullName: 'Mei-Ling Zhou', designation: 'Technician', specialty: 'Surgical Prosthetics', departmentId: dByCode.get('ORTH')!.id, phone: '555-2224', email: 'm.zhou@meridiancare.org', shift: 'Morning', availability: 'On Duty', workloadPct: 52, patientsAssigned: 2 },
    { staffCode: 'ST-225', fullName: 'Ryan Castellano', designation: 'Administrative', specialty: 'OR Scheduling', departmentId: dByCode.get('ORTH')!.id, phone: '555-2225', email: 'r.castellano@meridiancare.org', shift: 'Morning', availability: 'Available', workloadPct: 48, patientsAssigned: 0 },

    // Pediatrics (4 active)
    { staffCode: 'ST-226', fullName: 'Dr. David Chen', designation: 'Doctor', specialty: 'Pediatrics', departmentId: dByCode.get('PED')!.id, phone: '555-2226', email: 'd.chen@meridiancare.org', shift: 'Morning', availability: 'On Duty', workloadPct: 59, patientsAssigned: 3 },
    { staffCode: 'ST-227', fullName: 'Sophia Rossi', designation: 'Nurse', specialty: 'Pediatric Care', departmentId: dByCode.get('PED')!.id, phone: '555-2227', email: 's.rossi@meridiancare.org', shift: 'Morning', availability: 'On Duty', workloadPct: 54, patientsAssigned: 2 },
    { staffCode: 'ST-228', fullName: 'Isaac Boateng', designation: 'Nurse', specialty: 'Pediatric Night Shift', departmentId: dByCode.get('PED')!.id, phone: '555-2228', email: 'i.boateng@meridiancare.org', shift: 'Night', availability: 'Available', workloadPct: 46, patientsAssigned: 2 },
    { staffCode: 'ST-229', fullName: 'Helena Novak', designation: 'Technician', specialty: 'Pediatric Diagnostics', departmentId: dByCode.get('PED')!.id, phone: '555-2229', email: 'h.novak@meridiancare.org', shift: 'Evening', availability: 'Available', workloadPct: 42, patientsAssigned: 2 },
  ];

  await db.insert(staff).values(staffSeed);

  // 5. Medical Equipment (16 categories/assets)
  const eqSeed: Array<typeof equipment.$inferInsert> = [
    { equipmentCode: 'EQ-301', name: 'Mechanical Ventilators', category: 'Life Support', departmentId: dByCode.get('ICU')!.id, quantity: 10, availableQty: 2, status: 'In Use', utilizationPct: 84, lastMaintenanceDate: daysAgoStr(28), nextMaintenanceDate: daysAheadStr(32), notes: 'Servo-U critical care series' },
    { equipmentCode: 'EQ-302', name: 'Multiparameter Vital Monitors', category: 'Monitoring', departmentId: dByCode.get('ICU')!.id, quantity: 14, availableQty: 4, status: 'In Use', utilizationPct: 78, lastMaintenanceDate: daysAgoStr(45), nextMaintenanceDate: daysAheadStr(15), notes: 'Networked central station' },
    { equipmentCode: 'EQ-303', name: 'CRRT Dialysis Machine', category: 'Life Support', departmentId: dByCode.get('ICU')!.id, quantity: 3, availableQty: 1, status: 'Maintenance', utilizationPct: 67, lastMaintenanceDate: daysAgoStr(92), nextMaintenanceDate: daysAheadStr(2), notes: 'Pump head seal replacement underway' },
    { equipmentCode: 'EQ-304', name: 'Infusion Syringe Pumps', category: 'Life Support', departmentId: dByCode.get('ICU')!.id, quantity: 24, availableQty: 8, status: 'In Use', utilizationPct: 72, lastMaintenanceDate: daysAgoStr(20), nextMaintenanceDate: daysAheadStr(70), notes: 'Smart DERS drug library updated' },
    { equipmentCode: 'EQ-305', name: 'Portable Digital X-Ray', category: 'Diagnostic', departmentId: dByCode.get('ER')!.id, quantity: 4, availableQty: 2, status: 'Available', utilizationPct: 64, lastMaintenanceDate: daysAgoStr(18), nextMaintenanceDate: daysAheadStr(42), notes: 'Wireless DR panels calibrated' },
    { equipmentCode: 'EQ-306', name: 'Biphasic Defibrillators', category: 'Life Support', departmentId: dByCode.get('ER')!.id, quantity: 6, availableQty: 3, status: 'Available', utilizationPct: 58, lastMaintenanceDate: daysAgoStr(14), nextMaintenanceDate: daysAheadStr(46), notes: 'Battery capacity verified 100%' },
    { equipmentCode: 'EQ-307', name: 'Point-of-Care Ultrasound', category: 'Diagnostic', departmentId: dByCode.get('ER')!.id, quantity: 5, availableQty: 2, status: 'In Use', utilizationPct: 71, lastMaintenanceDate: daysAgoStr(35), nextMaintenanceDate: daysAheadStr(25), notes: 'Vascular and FAST probes' },
    { equipmentCode: 'EQ-308', name: '12-Lead ECG Carts', category: 'Diagnostic', departmentId: dByCode.get('CARD')!.id, quantity: 6, availableQty: 3, status: 'Available', utilizationPct: 55, lastMaintenanceDate: daysAgoStr(22), nextMaintenanceDate: daysAheadStr(68), notes: 'Paper stock replenished' },
    { equipmentCode: 'EQ-309', name: 'Echocardiography Systems', category: 'Diagnostic', departmentId: dByCode.get('CARD')!.id, quantity: 3, availableQty: 1, status: 'In Use', utilizationPct: 74, lastMaintenanceDate: daysAgoStr(40), nextMaintenanceDate: daysAheadStr(20), notes: '3D TEE transducer active' },
    { equipmentCode: 'EQ-310', name: 'Telemetry Transmitters', category: 'Monitoring', departmentId: dByCode.get('CARD')!.id, quantity: 18, availableQty: 10, status: 'Available', utilizationPct: 48, lastMaintenanceDate: daysAgoStr(15), nextMaintenanceDate: daysAheadStr(75), notes: 'Standard AA recharge dock' },
    { equipmentCode: 'EQ-311', name: 'Automated IV Poles', category: 'Mobility', departmentId: dByCode.get('GEN')!.id, quantity: 20, availableQty: 14, status: 'Available', utilizationPct: 30, lastMaintenanceDate: daysAgoStr(60), nextMaintenanceDate: daysAheadStr(30), notes: 'Surplus units available for transfer' },
    { equipmentCode: 'EQ-312', name: 'Bariatric Patient Lifts', category: 'Mobility', departmentId: dByCode.get('GEN')!.id, quantity: 4, availableQty: 3, status: 'Available', utilizationPct: 28, lastMaintenanceDate: daysAgoStr(55), nextMaintenanceDate: daysAheadStr(35), notes: 'Slings inspected monthly' },
    { equipmentCode: 'EQ-313', name: 'C-Arm Fluoroscopy Unit', category: 'Surgical', departmentId: dByCode.get('ORTH')!.id, quantity: 2, availableQty: 1, status: 'In Use', utilizationPct: 62, lastMaintenanceDate: daysAgoStr(26), nextMaintenanceDate: daysAheadStr(34), notes: 'OR Suite 3 assigned' },
    { equipmentCode: 'EQ-314', name: 'Continuous Passive Motion', category: 'Mobility', departmentId: dByCode.get('ORTH')!.id, quantity: 6, availableQty: 5, status: 'Available', utilizationPct: 24, lastMaintenanceDate: daysAgoStr(48), nextMaintenanceDate: daysAheadStr(42), notes: 'Knee rehab units' },
    { equipmentCode: 'EQ-315', name: 'Pediatric Incubators', category: 'Life Support', departmentId: dByCode.get('PED')!.id, quantity: 5, availableQty: 3, status: 'Available', utilizationPct: 44, lastMaintenanceDate: daysAgoStr(12), nextMaintenanceDate: daysAheadStr(48), notes: 'Humidity sensors calibrated' },
    { equipmentCode: 'EQ-316', name: 'Phototherapy Lamp Units', category: 'Monitoring', departmentId: dByCode.get('PED')!.id, quantity: 4, availableQty: 2, status: 'Maintenance', utilizationPct: 38, lastMaintenanceDate: daysAgoStr(95), nextMaintenanceDate: daysAheadStr(1), notes: 'LED irradiance recalibration' },
  ];

  await db.insert(equipment).values(eqSeed);

  // 6. Medical Inventory (16 items — 4 below threshold for realistic low-stock alerts!)
  const invSeed: Array<typeof inventoryItems.$inferInsert> = [
    { itemCode: 'INV-401', name: 'N95 Particulate Respirators', category: 'PPE', departmentId: dByCode.get('ICU')!.id, unit: 'boxes', quantity: 28, minThreshold: 60, unitCost: 24.5, supplier: 'MedShield Supply', dailyUsageAvg: 7.5 },
    { itemCode: 'INV-402', name: 'Nitrile Exam Gloves (M)', category: 'PPE', departmentId: dByCode.get('ER')!.id, unit: 'boxes', quantity: 145, minThreshold: 80, unitCost: 12.0, supplier: 'MedShield Supply', dailyUsageAvg: 11.0 },
    { itemCode: 'INV-403', name: 'Sterile Surgical Gowns', category: 'PPE', departmentId: dByCode.get('ORTH')!.id, unit: 'units', quantity: 90, minThreshold: 70, unitCost: 9.25, supplier: 'Apex Surgical', dailyUsageAvg: 6.0 },
    { itemCode: 'INV-404', name: 'IV Saline Bags 0.9% (1L)', category: 'Medical Supplies', departmentId: dByCode.get('GEN')!.id, unit: 'bags', quantity: 42, minThreshold: 120, unitCost: 3.4, supplier: 'PharmaCore Logistics', dailyUsageAvg: 16.0 },
    { itemCode: 'INV-405', name: 'Ventilator Breathing Circuits', category: 'Medical Supplies', departmentId: dByCode.get('ICU')!.id, unit: 'sets', quantity: 14, minThreshold: 30, unitCost: 42.0, supplier: 'RespiraTech Medical', dailyUsageAvg: 3.2 },
    { itemCode: 'INV-406', name: 'Central Line Catheter Kits', category: 'Surgical Supplies', departmentId: dByCode.get('ICU')!.id, unit: 'kits', quantity: 26, minThreshold: 20, unitCost: 115.0, supplier: 'Apex Surgical', dailyUsageAvg: 1.5 },
    { itemCode: 'INV-407', name: 'Disposable ECG Electrodes', category: 'Consumables', departmentId: dByCode.get('CARD')!.id, unit: 'packs', quantity: 110, minThreshold: 60, unitCost: 8.75, supplier: 'CardioLine Health', dailyUsageAvg: 8.0 },
    { itemCode: 'INV-408', name: 'Sutures 3-0 Vicryl Absorbable', category: 'Surgical Supplies', departmentId: dByCode.get('ORTH')!.id, unit: 'boxes', quantity: 19, minThreshold: 35, unitCost: 58.0, supplier: 'Apex Surgical', dailyUsageAvg: 3.0 },
    { itemCode: 'INV-409', name: 'Blood Collection Vacutainers', category: 'Consumables', departmentId: dByCode.get('ER')!.id, unit: 'trays', quantity: 84, minThreshold: 50, unitCost: 16.5, supplier: 'DiagnoLab Direct', dailyUsageAvg: 6.5 },
    { itemCode: 'INV-410', name: 'Sterile Gauze Sponges 4x4', category: 'Consumables', departmentId: dByCode.get('GEN')!.id, unit: 'packs', quantity: 230, minThreshold: 100, unitCost: 4.2, supplier: 'CareFirst Consumables', dailyUsageAvg: 14.0 },
    { itemCode: 'INV-411', name: 'Alcohol Prep Pads (200/bx)', category: 'Consumables', departmentId: dByCode.get('GEN')!.id, unit: 'boxes', quantity: 160, minThreshold: 75, unitCost: 5.5, supplier: 'CareFirst Consumables', dailyUsageAvg: 9.0 },
    { itemCode: 'INV-412', name: 'Pediatric Nasal Cannulas', category: 'Medical Supplies', departmentId: dByCode.get('PED')!.id, unit: 'units', quantity: 52, minThreshold: 40, unitCost: 7.8, supplier: 'RespiraTech Medical', dailyUsageAvg: 4.0 },
    { itemCode: 'INV-413', name: 'Orthopedic Casting Tape', category: 'Surgical Supplies', departmentId: dByCode.get('ORTH')!.id, unit: 'rolls', quantity: 64, minThreshold: 30, unitCost: 14.0, supplier: 'OrthoForm Supply', dailyUsageAvg: 3.0 },
    { itemCode: 'INV-414', name: 'Defibrillator Electrode Pads', category: 'Medical Supplies', departmentId: dByCode.get('ER')!.id, unit: 'pairs', quantity: 32, minThreshold: 20, unitCost: 34.0, supplier: 'CardioLine Health', dailyUsageAvg: 1.8 },
    { itemCode: 'INV-415', name: 'Hand Sanitizer Dispensers 1L', category: 'General Inventory', departmentId: dByCode.get('GEN')!.id, unit: 'bottles', quantity: 96, minThreshold: 45, unitCost: 6.9, supplier: 'CleanMed Systems', dailyUsageAvg: 5.0 },
    { itemCode: 'INV-416', name: 'Thermal Paper Rolls (ECG)', category: 'General Inventory', departmentId: dByCode.get('CARD')!.id, unit: 'rolls', quantity: 48, minThreshold: 25, unitCost: 5.2, supplier: 'CardioLine Health', dailyUsageAvg: 2.5 },
  ];

  const insertedInv = await db.insert(inventoryItems).values(invSeed).returning();
  const invByCode = new Map(insertedInv.map((i) => [i.itemCode, i]));

  // Initial stock history transactions
  await db.insert(inventoryTransactions).values([
    { itemId: invByCode.get('INV-401')!.id, transactionType: 'OUT', quantity: 12, balanceAfter: 28, reason: 'ICU isolation surge draw', performedBy: 'Claire Moreau' },
    { itemId: invByCode.get('INV-404')!.id, transactionType: 'OUT', quantity: 38, balanceAfter: 42, reason: 'Daily ward hydration rounds', performedBy: 'Laura Jennings' },
    { itemId: invByCode.get('INV-405')!.id, transactionType: 'OUT', quantity: 6, balanceAfter: 14, reason: 'Ventilator turnover sterilization', performedBy: 'Tessa Lindholm' },
    { itemId: invByCode.get('INV-402')!.id, transactionType: 'IN', quantity: 80, balanceAfter: 145, reason: 'Weekly vendor replenishment PO-882', performedBy: 'Anita Gomez' },
    { itemId: invByCode.get('INV-407')!.id, transactionType: 'IN', quantity: 50, balanceAfter: 110, reason: 'Cardiology stock refill PO-879', performedBy: 'Miriam Adeyemi' },
    { itemId: invByCode.get('INV-408')!.id, transactionType: 'OUT', quantity: 8, balanceAfter: 19, reason: 'Scheduled hip/knee procedures', performedBy: 'Mei-Ling Zhou' },
  ]);

  // 7. 90 Days of Realistic Historical Time-Series Metrics per Department (deterministic seasonal wave + mild upward trend)
  const histRows: Array<typeof historicalMetrics.$inferInsert> = [];
  const deptBaselines: Record<string, { beds: number; occ: number; staff: number; eq: number; adm: number; inv: number }> = {
    ICU: { beds: 8, occ: 5.5, staff: 5, eq: 18, adm: 1.4, inv: 44 },
    ER: { beds: 8, occ: 5.0, staff: 6, eq: 8, adm: 3.1, inv: 52 },
    CARD: { beds: 7, occ: 3.8, staff: 4, eq: 12, adm: 1.2, inv: 28 },
    GEN: { beds: 9, occ: 4.8, staff: 5, eq: 8, adm: 1.9, inv: 36 },
    ORTH: { beds: 6, occ: 2.8, staff: 4, eq: 4, adm: 0.9, inv: 22 },
    PED: { beds: 6, occ: 2.7, staff: 4, eq: 4, adm: 1.0, inv: 20 },
  };

  for (let dayOffset = 89; dayOffset >= 0; dayOffset--) {
    const dateStr = daysAgoStr(dayOffset);
    const t = 89 - dayOffset; // 0..89
    const weeklyCycle = Math.sin((t / 7) * 2 * Math.PI);
    const trendDrift = t * 0.018;

    for (const dept of insertedDepts) {
      const base = deptBaselines[dept.code] ?? deptBaselines['GEN'];
      // Deterministic pseudo-variation using trig hash
      const wave = Math.sin(t * 0.43 + dept.id * 1.7) * 0.65;
      const occupied = Math.max(
        1,
        Math.min(
          base.beds,
          Math.round(base.occ + trendDrift * (dept.code === 'ICU' || dept.code === 'ER' ? 0.95 : 0.45) + weeklyCycle * 0.55 + wave),
        ),
      );
      const admissions = Math.max(0, Math.round(base.adm + (weeklyCycle > 0 ? 0.7 : 0.1) + Math.abs(Math.sin(t * 0.7 + dept.id)) * 0.8));
      const discharges = Math.max(0, Math.round(admissions - 0.1 + Math.cos(t * 0.6 + dept.id) * 0.5));
      const staffOnDuty = Math.max(dept.minStaffThreshold - 1, Math.round(base.staff + (occupied >= base.beds - 1 ? 1 : 0) + (weeklyCycle > 0.4 ? 0 : -0.2)));
      const equipmentInUse = Math.max(1, Math.round(base.eq + trendDrift * 0.5 + weeklyCycle * 0.9 + wave));
      const inventoryConsumed = Math.max(5, Math.round(base.inv + occupied * 2.5 + weeklyCycle * 3.5));

      histRows.push({
        metricDate: dateStr,
        departmentId: dept.id,
        admissions,
        discharges,
        occupiedBeds: occupied,
        totalBeds: base.beds,
        staffOnDuty,
        equipmentInUse,
        inventoryConsumed,
      });
    }
  }

  await db.insert(historicalMetrics).values(histRows);

  // 8. Initial Notifications
  await db.insert(notifications).values([
    {
      title: 'High Occupancy — Intensive Care Unit',
      message: 'ICU is at 88% bed occupancy (7 of 8 beds occupied, 1 reserved), exceeding the 80% threshold.',
      category: 'Occupancy',
      severity: 'Critical',
      isRead: false,
      departmentId: dByCode.get('ICU')!.id,
    },
    {
      title: 'Low Stock — N95 Particulate Respirators',
      message: 'Current inventory (28 boxes) is below the configured minimum threshold of 60 boxes (~3.7 days remaining).',
      category: 'Inventory',
      severity: 'Critical',
      isRead: false,
      departmentId: dByCode.get('ICU')!.id,
    },
    {
      title: 'Low Stock — IV Saline Bags 0.9% (1L)',
      message: 'Current stock (42 bags) is below minimum threshold of 120 bags. Reorder required promptly.',
      category: 'Inventory',
      severity: 'Critical',
      isRead: false,
      departmentId: dByCode.get('GEN')!.id,
    },
    {
      title: 'Staffing Below Threshold — ICU',
      message: '5 active clinicians assigned against a minimum threshold of 6 (1 nurse currently on leave).',
      category: 'Staffing',
      severity: 'Warning',
      isRead: false,
      departmentId: dByCode.get('ICU')!.id,
    },
    {
      title: 'Equipment Maintenance Due — CRRT Dialysis',
      message: 'CRRT Dialysis Machine (EQ-303) is offline for pump head seal replacement; due back in 2 days.',
      category: 'Equipment',
      severity: 'Warning',
      isRead: false,
      departmentId: dByCode.get('ICU')!.id,
    },
    {
      title: 'Low Stock — Ventilator Breathing Circuits',
      message: '14 sets remaining vs minimum threshold of 30 sets.',
      category: 'Inventory',
      severity: 'Warning',
      isRead: true,
      departmentId: dByCode.get('ICU')!.id,
    },
  ]);

  // 9. Activity Logs
  await db.insert(activityLogs).values([
    { actorName: 'Dr. Marcus Vance', actorRole: 'Department Manager', action: 'Admitted', entityType: 'Patient', entityRef: 'PT-1008', details: 'Admitted Maya Patel to ER-01 (Motor vehicle trauma)' },
    { actorName: 'Claire Moreau', actorRole: 'Hospital Staff', action: 'Stock Out', entityType: 'Inventory', entityRef: 'INV-401', details: 'Issued 12 boxes N95 Respirators for ICU isolation surge' },
    { actorName: 'Dr. Elena Rostova', actorRole: 'Department Manager', action: 'Updated Status', entityType: 'Equipment', entityRef: 'EQ-303', details: 'Marked CRRT Dialysis Machine as Under Maintenance' },
    { actorName: 'Anita Gomez', actorRole: 'Hospital Staff', action: 'Stock In', entityType: 'Inventory', entityRef: 'INV-402', details: 'Received 80 boxes Nitrile Exam Gloves (PO-882)' },
    { actorName: 'Dr. Priya Nair', actorRole: 'Department Manager', action: 'Reserved Bed', entityType: 'Bed', entityRef: 'CARD-207', details: 'Reserved private telemetry bed for post-cath lab transfer' },
    { actorName: 'Dr. Samuel Okafor', actorRole: 'Department Manager', action: 'Discharged', entityType: 'Patient', entityRef: 'PT-0996', details: 'Discharged Rachel Kim and released General Medicine bed' },
  ]);

  // Run real AI forecasting + intelligent allocation optimizer immediately against seeded DB
  await generateAndPersistPredictions(14);
  await generateAllocationRecommendations();

  return { seeded: true, message: 'Hospital database seeded with realistic demonstration records.' };
}
