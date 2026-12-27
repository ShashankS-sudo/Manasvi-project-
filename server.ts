import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import * as dotenv from 'dotenv';
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { GoogleGenAI } from '@google/genai';

import { db } from './src/db/index.ts';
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
  predictions,
  resourceAllocations,
  roles,
  staff,
  users,
} from './src/db/schema.ts';
import { ensureRolesExist, seedHospitalData } from './src/db/seed.ts';
import { hashPassword, signSessionToken, verifyPassword } from './src/lib/auth-crypto.ts';
import { generateAndPersistPredictions } from './src/lib/forecasting.ts';
import { generateAllocationRecommendations } from './src/lib/optimizer.ts';
import { requireAuth, requireRole, type AuthRequest } from './src/middleware/auth.ts';
import type { AuthUser } from './src/lib/types.ts';

dotenv.config();

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

// Guarded lazy seed flag — runs on first API request rather than at module startup
let seedPromise: Promise<void> | null = null;
async function ensureSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = (async () => {
      try {
        await seedHospitalData(false);
      } catch (err) {
        seedPromise = null;
        throw err;
      }
    })();
  }
  return seedPromise;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function handleDbError(res: express.Response, err: unknown, fallback: string) {
  console.error(fallback, err);
  res.status(500).json({ error: fallback });
}

function parseId(raw: string): number | null {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

async function logActivity(
  user: AuthUser,
  action: string,
  entityType: string,
  entityRef: string,
  details: string,
) {
  try {
    await db.insert(activityLogs).values({
      actorName: user.fullName,
      actorRole: user.roleLabel,
      action,
      entityType,
      entityRef,
      details,
    });
  } catch (err) {
    console.error('Failed to record activity log:', err);
  }
}

async function maybeRaiseOccupancyAlert(departmentId: number) {
  try {
    const [dept] = await db.select().from(departments).where(eq(departments.id, departmentId)).limit(1);
    if (!dept) return;
    const deptBeds = await db.select().from(beds).where(eq(beds.departmentId, departmentId));
    if (deptBeds.length === 0) return;
    const occupied = deptBeds.filter((b) => b.status === 'Occupied').length;
    const rate = Math.round((occupied / deptBeds.length) * 100);
    if (rate >= dept.occupancyAlertPct) {
      const title = `High Occupancy — ${dept.name}`;
      const existing = await db
        .select({ id: notifications.id })
        .from(notifications)
        .where(and(eq(notifications.title, title), eq(notifications.isRead, false)))
        .limit(1);
      if (existing.length === 0) {
        await db.insert(notifications).values({
          title,
          message: `${dept.name} is at ${rate}% bed occupancy (${occupied}/${deptBeds.length} occupied), exceeding the ${dept.occupancyAlertPct}% alert threshold.`,
          category: 'Occupancy',
          severity: rate >= 92 ? 'Critical' : 'Warning',
          isRead: false,
          departmentId,
        });
      }
    }

    // Update today's historical metric so AI forecasts react immediately
    const today = todayIso();
    await db
      .insert(historicalMetrics)
      .values({
        metricDate: today,
        departmentId,
        admissions: 1,
        discharges: 0,
        occupiedBeds: occupied,
        totalBeds: deptBeds.length,
        staffOnDuty: 0,
        equipmentInUse: 0,
        inventoryConsumed: 0,
      })
      .onConflictDoUpdate({
        target: [historicalMetrics.metricDate, historicalMetrics.departmentId],
        set: {
          occupiedBeds: occupied,
          totalBeds: deptBeds.length,
        },
      });
  } catch (err) {
    console.error('Occupancy check failed:', err);
  }
}

async function maybeRaiseStaffingAlert(departmentId: number) {
  try {
    const [dept] = await db.select().from(departments).where(eq(departments.id, departmentId)).limit(1);
    if (!dept) return;
    const active = await db
      .select({ id: staff.id })
      .from(staff)
      .where(and(eq(staff.departmentId, departmentId), ne(staff.availability, 'On Leave')));
    if (active.length < dept.minStaffThreshold) {
      const title = `Staffing Below Threshold — ${dept.name}`;
      const existing = await db
        .select({ id: notifications.id })
        .from(notifications)
        .where(and(eq(notifications.title, title), eq(notifications.isRead, false)))
        .limit(1);
      if (existing.length === 0) {
        await db.insert(notifications).values({
          title,
          message: `${dept.name} has ${active.length} active staff against a configured minimum of ${dept.minStaffThreshold}.`,
          category: 'Staffing',
          severity: active.length <= dept.minStaffThreshold - 2 ? 'Critical' : 'Warning',
          isRead: false,
          departmentId,
        });
      }
    }
  } catch (err) {
    console.error('Staffing check failed:', err);
  }
}

// ---------- Health ----------
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
});

// ---------- Public Auth Routes ----------
app.get('/api/auth/setup-status', async (_req, res) => {
  try {
    await ensureRolesExist();
    const existingUsers = await db.select({ id: users.id }).from(users).limit(1);
    res.json({
      hasUsers: existingUsers.length > 0,
    });
  } catch (err) {
    handleDbError(res, err, 'Unable to check initialization status.');
  }
});

const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  email: z.string().trim().email('Valid email is required').max(160),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

app.post('/api/auth/register', async (req, res) => {
  try {
    await ensureRolesExist();
    await ensureSeeded();
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid registration data.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (existing.length > 0) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const anyUser = await db.select({ id: users.id }).from(users).limit(1);
    const roleName = anyUser.length === 0 ? 'admin' : 'staff';
    const [roleRow] = await db.select().from(roles).where(eq(roles.name, roleName)).limit(1);

    const uid = `local-${crypto.randomUUID()}`;
    const [created] = await db
      .insert(users)
      .values({
        uid,
        email,
        fullName: parsed.data.fullName,
        passwordHash: hashPassword(parsed.data.password),
        roleId: roleRow.id,
        authProvider: 'password',
        isActive: true,
        lastLoginAt: new Date(),
      })
      .returning();

    const token = signSessionToken(uid, email);
    const authUser: AuthUser = {
      id: created.id,
      uid: created.uid,
      email: created.email,
      fullName: created.fullName,
      role: roleName,
      roleLabel: roleRow.label,
      departmentId: created.departmentId,
      departmentName: null,
      avatarUrl: null,
      authProvider: 'password',
      permissions: roleRow.permissions.split(',').filter(Boolean),
    };

    res.status(201).json({ token, user: authUser });
  } catch (err) {
    handleDbError(res, err, 'Failed to create account.');
  }
});

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

app.post('/api/auth/login', async (req, res) => {
  try {
    await ensureRolesExist();
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid login credentials.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const rows = await db
      .select({
        user: users,
        roleName: roles.name,
        roleLabel: roles.label,
        permissions: roles.permissions,
        departmentName: departments.name,
      })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .leftJoin(departments, eq(users.departmentId, departments.id))
      .where(eq(users.email, email))
      .limit(1);

    if (rows.length === 0 || !rows[0].user.passwordHash) {
      res.status(401).json({ error: 'Invalid email or password. Use Google Sign-In if you registered with Google.' });
      return;
    }

    const row = rows[0];
    const storedHash = row.user.passwordHash;
    if (!storedHash) {
      res.status(401).json({ error: 'Invalid email or password. Use Google Sign-In if you registered with Google.' });
      return;
    }
    if (!row.user.isActive) {
      res.status(403).json({ error: 'This account has been deactivated.' });
      return;
    }

    const ok = verifyPassword(parsed.data.password, storedHash);
    if (!ok) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    await ensureSeeded();
    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, row.user.id));
    const token = signSessionToken(row.user.uid, row.user.email);

    const authUser: AuthUser = {
      id: row.user.id,
      uid: row.user.uid,
      email: row.user.email,
      fullName: row.user.fullName,
      role: row.roleName as AuthUser['role'],
      roleLabel: row.roleLabel,
      departmentId: row.user.departmentId,
      departmentName: row.departmentName ?? null,
      avatarUrl: row.user.avatarUrl,
      authProvider: row.user.authProvider,
      permissions: row.permissions.split(',').filter(Boolean),
    };

    res.json({ token, user: authUser });
  } catch (err) {
    handleDbError(res, err, 'Sign-in failed. Please try again.');
  }
});

// ---------- Protected Auth Routes ----------
app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    res.json({ user: req.authUser });
  } catch (err) {
    handleDbError(res, err, 'Failed to load profile.');
  }
});

const changePasswordSchema = z.object({
  currentPassword: z.string().optional(),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

app.post('/api/auth/change-password', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid password.' });
      return;
    }
    const [u] = await db.select().from(users).where(eq(users.id, req.authUser!.id)).limit(1);
    if (!u) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (u.passwordHash) {
      if (!parsed.data.currentPassword || !verifyPassword(parsed.data.currentPassword, u.passwordHash)) {
        res.status(400).json({ error: 'Current password is incorrect.' });
        return;
      }
    }
    await db
      .update(users)
      .set({ passwordHash: hashPassword(parsed.data.newPassword) })
      .where(eq(users.id, u.id));
    await logActivity(req.authUser!, 'Updated Password', 'User', u.email, 'Updated account password');
    res.json({ success: true, message: 'Password updated successfully.' });
  } catch (err) {
    handleDbError(res, err, 'Failed to update password.');
  }
});

// ---------- Dashboard Aggregations ----------
app.get('/api/dashboard', requireAuth, async (_req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const [
      deptRows,
      bedRows,
      patientRows,
      staffRows,
      eqRows,
      invRows,
      histRows,
      alertRows,
      activityRows,
      recRows,
    ] = await Promise.all([
      db.select().from(departments).orderBy(departments.id),
      db.select().from(beds),
      db.select().from(patients),
      db.select().from(staff),
      db.select().from(equipment),
      db.select().from(inventoryItems),
      db.select().from(historicalMetrics),
      db.select().from(notifications).orderBy(desc(notifications.createdAt)),
      db.select().from(activityLogs).orderBy(desc(activityLogs.createdAt)).limit(10),
      db.select().from(resourceAllocations).where(eq(resourceAllocations.status, 'Pending')),
    ]);

    const admittedPatients = patientRows.filter((p) => p.status !== 'Discharged').length;
    const occupiedBeds = bedRows.filter((b) => b.status === 'Occupied').length;
    const availableBeds = bedRows.filter((b) => b.status === 'Available').length;
    const totalBeds = bedRows.length;
    const occupancyRate = totalBeds > 0 ? Math.round((occupiedBeds / totalBeds) * 100) : 0;

    const totalStaff = staffRows.length;
    const onDutyStaff = staffRows.filter((s) => s.availability !== 'On Leave').length;

    const totalEquipment = eqRows.reduce((acc, e) => acc + e.quantity, 0);
    const availableEquipment = eqRows.reduce((acc, e) => acc + e.availableQty, 0);
    const lowStockCount = invRows.filter((i) => i.quantity <= i.minThreshold).length;
    const pendingAlerts = alertRows.filter((a) => !a.isRead).length;

    // Occupancy trend (last 30 days aggregated across departments)
    const byDate = new Map<
      string,
      { occupied: number; total: number; admissions: number; discharges: number }
    >();
    for (const h of histRows) {
      const cur = byDate.get(h.metricDate) ?? { occupied: 0, total: 0, admissions: 0, discharges: 0 };
      cur.occupied += h.occupiedBeds;
      cur.total += h.totalBeds;
      cur.admissions += h.admissions;
      cur.discharges += h.discharges;
      byDate.set(h.metricDate, cur);
    }

    const sortedDates = Array.from(byDate.keys()).sort();
    const occupancyTrend = sortedDates.slice(-30).map((d) => {
      const v = byDate.get(d)!;
      return {
        date: d,
        occupiedBeds: v.occupied,
        totalBeds: v.total || totalBeds,
        occupancyRate: v.total > 0 ? Math.round((v.occupied / v.total) * 100) : occupancyRate,
        admissions: v.admissions,
        discharges: v.discharges,
      };
    });

    // Monthly admissions aggregation
    const byMonth = new Map<string, { admissions: number; discharges: number }>();
    for (const d of sortedDates) {
      const month = d.slice(0, 7);
      const v = byDate.get(d)!;
      const m = byMonth.get(month) ?? { admissions: 0, discharges: 0 };
      m.admissions += v.admissions;
      m.discharges += v.discharges;
      byMonth.set(month, m);
    }
    const monthlyAdmissions = Array.from(byMonth.entries()).map(([month, v]) => ({
      month,
      admissions: v.admissions,
      discharges: v.discharges,
    }));

    // Department distribution
    const departmentDistribution = deptRows.map((d) => {
      const dBeds = bedRows.filter((b) => b.departmentId === d.id);
      const dOcc = dBeds.filter((b) => b.status === 'Occupied').length;
      const dAvail = dBeds.filter((b) => b.status === 'Available').length;
      const dStaff = staffRows.filter((s) => s.departmentId === d.id && s.availability !== 'On Leave').length;
      const dEq = eqRows.filter((e) => e.departmentId === d.id).reduce((acc, e) => acc + e.quantity, 0);
      const dPatients = patientRows.filter((p) => p.departmentId === d.id && p.status !== 'Discharged').length;
      const dLowInv = invRows.filter((i) => i.departmentId === d.id && i.quantity <= i.minThreshold).length;
      return {
        departmentId: d.id,
        departmentName: d.name,
        code: d.code,
        totalBeds: dBeds.length,
        occupiedBeds: dOcc,
        availableBeds: dAvail,
        occupancyRate: dBeds.length > 0 ? Math.round((dOcc / dBeds.length) * 100) : 0,
        staffCount: dStaff,
        minStaffThreshold: d.minStaffThreshold,
        equipmentQty: dEq,
        activePatients: dPatients,
        lowStockItems: dLowInv,
      };
    });

    const avgWorkload =
      onDutyStaff > 0
        ? Math.round(
            staffRows
              .filter((s) => s.availability !== 'On Leave')
              .reduce((acc, s) => acc + s.workloadPct, 0) / onDutyStaff,
          )
        : 0;
    const eqUtil =
      totalEquipment > 0
        ? Math.round(((totalEquipment - availableEquipment) / totalEquipment) * 100)
        : 0;
    const invHealthyPct =
      invRows.length > 0 ? Math.round(((invRows.length - lowStockCount) / invRows.length) * 100) : 100;

    const resourceUtilization = [
      { resource: 'Bed Capacity', utilizationPct: occupancyRate, detail: `${occupiedBeds} of ${totalBeds} occupied` },
      { resource: 'Staff Workload', utilizationPct: avgWorkload, detail: `${onDutyStaff} active across ${deptRows.length} units` },
      { resource: 'Equipment Fleet', utilizationPct: eqUtil, detail: `${totalEquipment - availableEquipment} of ${totalEquipment} deployed` },
      { resource: 'Stock Readiness', utilizationPct: invHealthyPct, detail: `${invRows.length - lowStockCount} of ${invRows.length} items above minimum` },
    ];

    const deptMap = new Map(deptRows.map((d) => [d.id, d.name]));
    res.json({
      stats: {
        totalPatients: patientRows.length,
        admittedPatients,
        availableBeds,
        occupiedBeds,
        totalBeds,
        occupancyRate,
        totalStaff,
        onDutyStaff,
        availableEquipment,
        totalEquipment,
        pendingAlerts,
        lowStockCount,
        pendingRecommendations: recRows.length,
      },
      occupancyTrend,
      monthlyAdmissions,
      departmentDistribution,
      resourceUtilization,
      recentActivities: activityRows,
      criticalAlerts: alertRows
        .filter((a) => !a.isRead)
        .slice(0, 6)
        .map((a) => ({
          ...a,
          departmentName: a.departmentId ? deptMap.get(a.departmentId) ?? null : null,
        })),
    });
  } catch (err) {
    handleDbError(res, err, 'Failed to load dashboard data.');
  }
});

// ---------- Departments ----------
app.get('/api/departments', requireAuth, async (_req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const rows = await db.select().from(departments).orderBy(departments.id);
    res.json({ departments: rows });
  } catch (err) {
    handleDbError(res, err, 'Failed to load departments.');
  }
});

const deptUpdateSchema = z.object({
  headName: z.string().trim().min(2).max(120).optional(),
  floor: z.string().trim().min(1).max(40).optional(),
  minStaffThreshold: z.number().int().min(1).max(100).optional(),
  occupancyAlertPct: z.number().int().min(40).max(100).optional(),
});

app.patch('/api/departments/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid department ID.' });
      return;
    }
    const parsed = deptUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid values.' });
      return;
    }
    const [updated] = await db
      .update(departments)
      .set(parsed.data)
      .where(eq(departments.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Department not found.' });
      return;
    }
    await logActivity(req.authUser!, 'Updated Thresholds', 'Department', updated.code, `Min staff: ${updated.minStaffThreshold}, Occupancy alert: ${updated.occupancyAlertPct}%`);
    res.json({ department: updated });
  } catch (err) {
    handleDbError(res, err, 'Failed to update department.');
  }
});

// ---------- Patients ----------
app.get('/api/patients', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const [pRows, deptRows, bedRows] = await Promise.all([
      db.select().from(patients).orderBy(desc(patients.id)),
      db.select().from(departments),
      db.select().from(beds),
    ]);
    const dMap = new Map(deptRows.map((d) => [d.id, d.name]));
    const bMap = new Map(bedRows.map((b) => [b.id, b]));

    const search = typeof req.query['search'] === 'string' ? req.query['search'].toLowerCase().trim() : '';
    const deptFilter = typeof req.query['departmentId'] === 'string' ? Number(req.query['departmentId']) : 0;
    const statusFilter = typeof req.query['status'] === 'string' ? req.query['status'] : '';

    const enriched = pRows
      .map((p) => ({
        ...p,
        departmentName: dMap.get(p.departmentId) ?? 'Unknown',
        bedCode: p.bedId ? bMap.get(p.bedId)?.bedCode ?? null : null,
        ward: p.bedId ? bMap.get(p.bedId)?.ward ?? null : null,
      }))
      .filter((p) => {
        if (search && !`${p.patientCode} ${p.fullName} ${p.diagnosis} ${p.bedCode ?? ''}`.toLowerCase().includes(search)) {
          return false;
        }
        if (deptFilter > 0 && p.departmentId !== deptFilter) return false;
        if (statusFilter && statusFilter !== 'All' && p.status !== statusFilter) return false;
        return true;
      });

    res.json({ patients: enriched });
  } catch (err) {
    handleDbError(res, err, 'Failed to load patients.');
  }
});

const patientCreateSchema = z.object({
  fullName: z.string().trim().min(2, 'Patient name is required').max(120),
  age: z.coerce.number().int().min(0).max(125),
  gender: z.enum(['Female', 'Male', 'Other']),
  contactPhone: z.string().trim().min(5, 'Contact phone is required').max(40),
  contactEmail: z.string().trim().email().optional().or(z.literal('')),
  diagnosis: z.string().trim().min(2, 'Diagnosis is required').max(200),
  departmentId: z.coerce.number().int().positive(),
  bedId: z.coerce.number().int().positive().nullable().optional(),
  admissionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format').optional(),
  status: z.enum(['Admitted', 'Under Observation', 'Critical', 'Discharged']).default('Admitted'),
});

app.post('/api/patients', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = patientCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid patient data.' });
      return;
    }

    const d = parsed.data;
    const [dept] = await db.select().from(departments).where(eq(departments.id, d.departmentId)).limit(1);
    if (!dept) {
      res.status(400).json({ error: 'Selected department does not exist.' });
      return;
    }

    // Validate bed availability before admitting
    let assignedBedId: number | null = d.bedId ?? null;
    if (assignedBedId && d.status !== 'Discharged') {
      const [bed] = await db.select().from(beds).where(eq(beds.id, assignedBedId)).limit(1);
      if (!bed) {
        res.status(400).json({ error: 'Selected bed does not exist.' });
        return;
      }
      if (bed.status === 'Occupied' || bed.status === 'Maintenance') {
        res.status(409).json({ error: `Bed ${bed.bedCode} is currently ${bed.status} and cannot be assigned.` });
        return;
      }
      await db
        .update(beds)
        .set({ status: 'Occupied', updatedAt: new Date() })
        .where(eq(beds.id, assignedBedId));
    } else if (d.status === 'Discharged') {
      assignedBedId = null;
    }

    const codeNum = 1030 + Math.floor(Math.random() * 8900);
    const patientCode = `PT-${codeNum}`;
    const admissionDate = d.admissionDate ?? todayIso();

    const [created] = await db
      .insert(patients)
      .values({
        patientCode,
        fullName: d.fullName,
        age: d.age,
        gender: d.gender,
        contactPhone: d.contactPhone,
        contactEmail: d.contactEmail || null,
        diagnosis: d.diagnosis,
        departmentId: d.departmentId,
        bedId: assignedBedId,
        admissionDate,
        dischargeDate: d.status === 'Discharged' ? todayIso() : null,
        status: d.status,
      })
      .returning();

    // Update today's historical admissions count
    await db
      .insert(historicalMetrics)
      .values({
        metricDate: todayIso(),
        departmentId: d.departmentId,
        admissions: 1,
        discharges: 0,
        occupiedBeds: 0,
        totalBeds: 0,
        staffOnDuty: 0,
        equipmentInUse: 0,
        inventoryConsumed: 0,
      })
      .onConflictDoUpdate({
        target: [historicalMetrics.metricDate, historicalMetrics.departmentId],
        set: { admissions: sql`${historicalMetrics.admissions} + 1` },
      });

    await maybeRaiseOccupancyAlert(d.departmentId);
    await logActivity(req.authUser!, 'Admitted', 'Patient', patientCode, `Admitted ${d.fullName} to ${dept.name}`);
    res.status(201).json({ patient: created });
  } catch (err) {
    handleDbError(res, err, 'Failed to register patient.');
  }
});

const patientUpdateSchema = patientCreateSchema.partial();

app.patch('/api/patients/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid patient ID.' });
      return;
    }
    const parsed = patientUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid update data.' });
      return;
    }

    const [current] = await db.select().from(patients).where(eq(patients.id, id)).limit(1);
    if (!current) {
      res.status(404).json({ error: 'Patient not found.' });
      return;
    }

    const updates = parsed.data;
    const nextBedId = updates.bedId !== undefined ? updates.bedId : current.bedId;
    const nextStatus = updates.status ?? current.status;

    if (nextBedId !== current.bedId) {
      // Release old bed if present
      if (current.bedId) {
        await db
          .update(beds)
          .set({ status: 'Available', updatedAt: new Date() })
          .where(eq(beds.id, current.bedId));
      }
      // Occupy new bed if assigning
      if (nextBedId && nextStatus !== 'Discharged') {
        const [targetBed] = await db.select().from(beds).where(eq(beds.id, nextBedId)).limit(1);
        if (!targetBed) {
          res.status(400).json({ error: 'Target bed does not exist.' });
          return;
        }
        if (targetBed.status === 'Occupied' || targetBed.status === 'Maintenance') {
          res.status(409).json({ error: `Bed ${targetBed.bedCode} is ${targetBed.status}.` });
          return;
        }
        await db
          .update(beds)
          .set({ status: 'Occupied', updatedAt: new Date() })
          .where(eq(beds.id, nextBedId));
      }
    }

    let finalBedId = nextBedId;
    let dischargeDate = current.dischargeDate;
    if (nextStatus === 'Discharged' && current.status !== 'Discharged') {
      if (current.bedId) {
        await db
          .update(beds)
          .set({ status: 'Available', updatedAt: new Date() })
          .where(eq(beds.id, current.bedId));
      }
      finalBedId = null;
      dischargeDate = todayIso();
    }

    const [updated] = await db
      .update(patients)
      .set({
        ...(updates.fullName !== undefined ? { fullName: updates.fullName } : {}),
        ...(updates.age !== undefined ? { age: updates.age } : {}),
        ...(updates.gender !== undefined ? { gender: updates.gender } : {}),
        ...(updates.contactPhone !== undefined ? { contactPhone: updates.contactPhone } : {}),
        ...(updates.contactEmail !== undefined ? { contactEmail: updates.contactEmail || null } : {}),
        ...(updates.diagnosis !== undefined ? { diagnosis: updates.diagnosis } : {}),
        ...(updates.departmentId !== undefined ? { departmentId: updates.departmentId } : {}),
        ...(updates.admissionDate !== undefined ? { admissionDate: updates.admissionDate } : {}),
        bedId: finalBedId,
        status: nextStatus,
        dischargeDate,
        updatedAt: new Date(),
      })
      .where(eq(patients.id, id))
      .returning();

    await maybeRaiseOccupancyAlert(updated.departmentId);
    await logActivity(req.authUser!, 'Updated', 'Patient', updated.patientCode, `Updated record for ${updated.fullName}`);
    res.json({ patient: updated });
  } catch (err) {
    handleDbError(res, err, 'Failed to update patient.');
  }
});

app.post('/api/patients/:id/discharge', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid patient ID.' });
      return;
    }
    const [current] = await db.select().from(patients).where(eq(patients.id, id)).limit(1);
    if (!current) {
      res.status(404).json({ error: 'Patient not found.' });
      return;
    }
    if (current.status === 'Discharged') {
      res.status(400).json({ error: 'Patient is already discharged.' });
      return;
    }

    if (current.bedId) {
      await db
        .update(beds)
        .set({ status: 'Available', updatedAt: new Date() })
        .where(eq(beds.id, current.bedId));
    }

    const [updated] = await db
      .update(patients)
      .set({
        status: 'Discharged',
        dischargeDate: todayIso(),
        bedId: null,
        updatedAt: new Date(),
      })
      .where(eq(patients.id, id))
      .returning();

    await db
      .insert(historicalMetrics)
      .values({
        metricDate: todayIso(),
        departmentId: current.departmentId,
        admissions: 0,
        discharges: 1,
        occupiedBeds: 0,
        totalBeds: 0,
        staffOnDuty: 0,
        equipmentInUse: 0,
        inventoryConsumed: 0,
      })
      .onConflictDoUpdate({
        target: [historicalMetrics.metricDate, historicalMetrics.departmentId],
        set: { discharges: sql`${historicalMetrics.discharges} + 1` },
      });

    await maybeRaiseOccupancyAlert(current.departmentId);
    await logActivity(req.authUser!, 'Discharged', 'Patient', current.patientCode, `Discharged ${current.fullName} and released assigned bed`);
    res.json({ patient: updated });
  } catch (err) {
    handleDbError(res, err, 'Failed to discharge patient.');
  }
});

app.delete('/api/patients/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid patient ID.' });
      return;
    }
    const [current] = await db.select().from(patients).where(eq(patients.id, id)).limit(1);
    if (!current) {
      res.status(404).json({ error: 'Patient not found.' });
      return;
    }
    if (current.bedId) {
      await db.update(beds).set({ status: 'Available', updatedAt: new Date() }).where(eq(beds.id, current.bedId));
    }
    await db.delete(patients).where(eq(patients.id, id));
    await logActivity(req.authUser!, 'Deleted', 'Patient', current.patientCode, `Removed record for ${current.fullName}`);
    res.json({ success: true });
  } catch (err) {
    handleDbError(res, err, 'Failed to delete patient.');
  }
});

// ---------- Beds ----------
app.get('/api/beds', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const [bedRows, deptRows, patientRows] = await Promise.all([
      db.select().from(beds).orderBy(beds.bedCode),
      db.select().from(departments),
      db.select().from(patients),
    ]);
    const dMap = new Map(deptRows.map((d) => [d.id, d.name]));
    const pByBed = new Map(
      patientRows.filter((p) => p.bedId && p.status !== 'Discharged').map((p) => [p.bedId!, p]),
    );

    const ward = typeof req.query['ward'] === 'string' ? req.query['ward'] : '';
    const status = typeof req.query['status'] === 'string' ? req.query['status'] : '';
    const search = typeof req.query['search'] === 'string' ? req.query['search'].toLowerCase().trim() : '';

    const enriched = bedRows
      .map((b) => {
        const occPatient = pByBed.get(b.id);
        return {
          ...b,
          departmentName: dMap.get(b.departmentId) ?? 'Unknown',
          patientId: occPatient?.id ?? null,
          patientName: occPatient?.fullName ?? null,
          patientCode: occPatient?.patientCode ?? null,
        };
      })
      .filter((b) => {
        if (ward && ward !== 'All' && b.ward !== ward) return false;
        if (status && status !== 'All' && b.status !== status) return false;
        if (search && !`${b.bedCode} ${b.departmentName} ${b.patientName ?? ''}`.toLowerCase().includes(search)) {
          return false;
        }
        return true;
      });

    res.json({ beds: enriched });
  } catch (err) {
    handleDbError(res, err, 'Failed to load beds.');
  }
});

const bedCreateSchema = z.object({
  bedCode: z.string().trim().min(2, 'Bed ID is required').max(30),
  ward: z.enum(['General Ward', 'ICU', 'Emergency', 'Private Ward']),
  departmentId: z.coerce.number().int().positive(),
  status: z.enum(['Available', 'Occupied', 'Reserved', 'Maintenance']).default('Available'),
  dailyRate: z.coerce.number().min(0).max(20000).default(400),
  notes: z.string().trim().max(240).optional(),
});

app.post('/api/beds', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res) => {
  try {
    const parsed = bedCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid bed details.' });
      return;
    }
    const [created] = await db
      .insert(beds)
      .values({
        bedCode: parsed.data.bedCode.toUpperCase(),
        ward: parsed.data.ward,
        departmentId: parsed.data.departmentId,
        status: parsed.data.status,
        dailyRate: parsed.data.dailyRate,
        notes: parsed.data.notes || null,
      })
      .returning();
    await logActivity(req.authUser!, 'Added Bed', 'Bed', created.bedCode, `Added ${created.ward} bed`);
    res.status(201).json({ bed: created });
  } catch (err: unknown) {
    const pgErr = err as { code?: string };
    if (pgErr?.code === '23505') {
      res.status(409).json({ error: 'A bed with that ID already exists.' });
      return;
    }
    handleDbError(res, err, 'Failed to add bed.');
  }
});

app.patch('/api/beds/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid bed ID.' });
      return;
    }
    const parsed = bedCreateSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid bed update.' });
      return;
    }
    const [updated] = await db
      .update(beds)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(beds.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Bed not found.' });
      return;
    }
    await maybeRaiseOccupancyAlert(updated.departmentId);
    await logActivity(req.authUser!, 'Updated Bed', 'Bed', updated.bedCode, `Status: ${updated.status}`);
    res.json({ bed: updated });
  } catch (err) {
    handleDbError(res, err, 'Failed to update bed.');
  }
});

app.post('/api/beds/:id/allocate', requireAuth, async (req: AuthRequest, res) => {
  try {
    const bedId = parseId(req.params['id']);
    const patientId = Number(req.body?.patientId);
    if (!bedId || !Number.isInteger(patientId) || patientId <= 0) {
      res.status(400).json({ error: 'Valid bed ID and patient ID are required.' });
      return;
    }
    const [bed] = await db.select().from(beds).where(eq(beds.id, bedId)).limit(1);
    if (!bed) {
      res.status(404).json({ error: 'Bed not found.' });
      return;
    }
    if (bed.status === 'Occupied' || bed.status === 'Maintenance') {
      res.status(409).json({ error: `Cannot allocate bed ${bed.bedCode} while status is ${bed.status}.` });
      return;
    }
    const [patient] = await db.select().from(patients).where(eq(patients.id, patientId)).limit(1);
    if (!patient || patient.status === 'Discharged') {
      res.status(400).json({ error: 'Select an active (non-discharged) patient.' });
      return;
    }

    if (patient.bedId && patient.bedId !== bedId) {
      await db.update(beds).set({ status: 'Available', updatedAt: new Date() }).where(eq(beds.id, patient.bedId));
    }

    await db.update(beds).set({ status: 'Occupied', updatedAt: new Date() }).where(eq(beds.id, bedId));
    await db
      .update(patients)
      .set({ bedId, departmentId: bed.departmentId, updatedAt: new Date() })
      .where(eq(patients.id, patientId));

    await maybeRaiseOccupancyAlert(bed.departmentId);
    await logActivity(req.authUser!, 'Allocated Bed', 'Bed', bed.bedCode, `Assigned ${patient.fullName} (${patient.patientCode})`);
    res.json({ success: true });
  } catch (err) {
    handleDbError(res, err, 'Failed to allocate bed.');
  }
});

app.post('/api/beds/:id/release', requireAuth, async (req: AuthRequest, res) => {
  try {
    const bedId = parseId(req.params['id']);
    if (!bedId) {
      res.status(400).json({ error: 'Invalid bed ID.' });
      return;
    }
    const [bed] = await db.select().from(beds).where(eq(beds.id, bedId)).limit(1);
    if (!bed) {
      res.status(404).json({ error: 'Bed not found.' });
      return;
    }
    await db.update(patients).set({ bedId: null, updatedAt: new Date() }).where(eq(patients.bedId, bedId));
    const [updated] = await db
      .update(beds)
      .set({ status: 'Available', updatedAt: new Date() })
      .where(eq(beds.id, bedId))
      .returning();
    await maybeRaiseOccupancyAlert(bed.departmentId);
    await logActivity(req.authUser!, 'Released Bed', 'Bed', bed.bedCode, `Bed released and marked Available`);
    res.json({ bed: updated });
  } catch (err) {
    handleDbError(res, err, 'Failed to release bed.');
  }
});

app.delete('/api/beds/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid bed ID.' });
      return;
    }
    const [bed] = await db.select().from(beds).where(eq(beds.id, id)).limit(1);
    if (!bed) {
      res.status(404).json({ error: 'Bed not found.' });
      return;
    }
    if (bed.status === 'Occupied') {
      res.status(409).json({ error: 'Release the assigned patient before deleting an occupied bed.' });
      return;
    }
    await db.delete(beds).where(eq(beds.id, id));
    await logActivity(req.authUser!, 'Deleted Bed', 'Bed', bed.bedCode, `Removed bed from ${bed.ward}`);
    res.json({ success: true });
  } catch (err) {
    handleDbError(res, err, 'Failed to delete bed.');
  }
});

// ---------- Staff ----------
app.get('/api/staff', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const [rows, deptRows] = await Promise.all([
      db.select().from(staff).orderBy(staff.staffCode),
      db.select().from(departments),
    ]);
    const dMap = new Map(deptRows.map((d) => [d.id, d.name]));

    const search = typeof req.query['search'] === 'string' ? req.query['search'].toLowerCase().trim() : '';
    const deptFilter = typeof req.query['departmentId'] === 'string' ? Number(req.query['departmentId']) : 0;
    const desigFilter = typeof req.query['designation'] === 'string' ? req.query['designation'] : '';

    const enriched = rows
      .map((s) => ({ ...s, departmentName: dMap.get(s.departmentId) ?? 'Unknown' }))
      .filter((s) => {
        if (search && !`${s.staffCode} ${s.fullName} ${s.specialty} ${s.email}`.toLowerCase().includes(search)) {
          return false;
        }
        if (deptFilter > 0 && s.departmentId !== deptFilter) return false;
        if (desigFilter && desigFilter !== 'All' && s.designation !== desigFilter) return false;
        return true;
      });

    res.json({ staff: enriched });
  } catch (err) {
    handleDbError(res, err, 'Failed to load staff roster.');
  }
});

const staffSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  designation: z.enum(['Doctor', 'Nurse', 'Technician', 'Administrative']),
  specialty: z.string().trim().min(2).max(120),
  departmentId: z.coerce.number().int().positive(),
  phone: z.string().trim().min(5).max(40),
  email: z.string().trim().email(),
  shift: z.enum(['Morning', 'Evening', 'Night']),
  availability: z.enum(['Available', 'On Duty', 'On Leave']).default('On Duty'),
  workloadPct: z.coerce.number().int().min(0).max(100).default(65),
  patientsAssigned: z.coerce.number().int().min(0).max(40).default(3),
});

app.post('/api/staff', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res) => {
  try {
    const parsed = staffSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid staff details.' });
      return;
    }
    const staffCode = `ST-${300 + Math.floor(Math.random() * 699)}`;
    const [created] = await db
      .insert(staff)
      .values({ ...parsed.data, staffCode })
      .returning();
    await logActivity(req.authUser!, 'Added Staff', 'Staff', staffCode, `Added ${created.fullName} (${created.designation})`);
    res.status(201).json({ staff: created });
  } catch (err) {
    handleDbError(res, err, 'Failed to add staff member.');
  }
});

app.patch('/api/staff/:id', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid staff ID.' });
      return;
    }
    const parsed = staffSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid staff update.' });
      return;
    }
    const [updated] = await db
      .update(staff)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(staff.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Staff member not found.' });
      return;
    }
    await maybeRaiseStaffingAlert(updated.departmentId);
    await logActivity(req.authUser!, 'Updated Staff', 'Staff', updated.staffCode, `${updated.fullName} (${updated.shift} · ${updated.availability})`);
    res.json({ staff: updated });
  } catch (err) {
    handleDbError(res, err, 'Failed to update staff member.');
  }
});

app.delete('/api/staff/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid staff ID.' });
      return;
    }
    const [deleted] = await db.delete(staff).where(eq(staff.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'Staff member not found.' });
      return;
    }
    await maybeRaiseStaffingAlert(deleted.departmentId);
    await logActivity(req.authUser!, 'Removed Staff', 'Staff', deleted.staffCode, `Removed ${deleted.fullName}`);
    res.json({ success: true });
  } catch (err) {
    handleDbError(res, err, 'Failed to remove staff member.');
  }
});

// ---------- Equipment ----------
app.get('/api/equipment', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const [rows, deptRows] = await Promise.all([
      db.select().from(equipment).orderBy(equipment.equipmentCode),
      db.select().from(departments),
    ]);
    const dMap = new Map(deptRows.map((d) => [d.id, d.name]));

    const search = typeof req.query['search'] === 'string' ? req.query['search'].toLowerCase().trim() : '';
    const statusFilter = typeof req.query['status'] === 'string' ? req.query['status'] : '';

    const enriched = rows
      .map((e) => ({ ...e, departmentName: dMap.get(e.departmentId) ?? 'Unknown' }))
      .filter((e) => {
        if (search && !`${e.equipmentCode} ${e.name} ${e.category} ${e.departmentName}`.toLowerCase().includes(search)) {
          return false;
        }
        if (statusFilter && statusFilter !== 'All' && e.status !== statusFilter) return false;
        return true;
      });

    res.json({ equipment: enriched });
  } catch (err) {
    handleDbError(res, err, 'Failed to load equipment.');
  }
});

const equipmentSchema = z.object({
  name: z.string().trim().min(2).max(120),
  category: z.enum(['Life Support', 'Diagnostic', 'Monitoring', 'Surgical', 'Mobility']),
  departmentId: z.coerce.number().int().positive(),
  quantity: z.coerce.number().int().min(1).max(500),
  availableQty: z.coerce.number().int().min(0).max(500),
  status: z.enum(['Available', 'In Use', 'Maintenance']).default('Available'),
  utilizationPct: z.coerce.number().int().min(0).max(100).default(50),
  lastMaintenanceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  nextMaintenanceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  notes: z.string().trim().max(240).optional(),
});

app.post('/api/equipment', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res) => {
  try {
    const parsed = equipmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid equipment details.' });
      return;
    }
    const availableQty = Math.min(parsed.data.availableQty, parsed.data.quantity);
    const equipmentCode = `EQ-${400 + Math.floor(Math.random() * 599)}`;
    const [created] = await db
      .insert(equipment)
      .values({ ...parsed.data, availableQty, equipmentCode, notes: parsed.data.notes || null })
      .returning();
    await logActivity(req.authUser!, 'Added Equipment', 'Equipment', equipmentCode, `Added ${created.name} (qty ${created.quantity})`);
    res.status(201).json({ equipment: created });
  } catch (err) {
    handleDbError(res, err, 'Failed to add equipment.');
  }
});

app.patch('/api/equipment/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid equipment ID.' });
      return;
    }
    const parsed = equipmentSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid equipment update.' });
      return;
    }
    const [current] = await db.select().from(equipment).where(eq(equipment.id, id)).limit(1);
    if (!current) {
      res.status(404).json({ error: 'Equipment item not found.' });
      return;
    }
    const nextQty = parsed.data.quantity ?? current.quantity;
    const nextAvail = Math.min(parsed.data.availableQty ?? current.availableQty, nextQty);
    const [updated] = await db
      .update(equipment)
      .set({ ...parsed.data, quantity: nextQty, availableQty: nextAvail, updatedAt: new Date() })
      .where(eq(equipment.id, id))
      .returning();

    if (updated.status === 'Maintenance' && current.status !== 'Maintenance') {
      await db.insert(notifications).values({
        title: `Equipment Maintenance — ${updated.name}`,
        message: `${updated.name} (${updated.equipmentCode}) has been placed under maintenance. Next scheduled completion: ${updated.nextMaintenanceDate}.`,
        category: 'Equipment',
        severity: updated.category === 'Life Support' ? 'Critical' : 'Warning',
        isRead: false,
        departmentId: updated.departmentId,
      });
    }

    await logActivity(req.authUser!, 'Updated Equipment', 'Equipment', updated.equipmentCode, `${updated.name} marked ${updated.status}`);
    res.json({ equipment: updated });
  } catch (err) {
    handleDbError(res, err, 'Failed to update equipment.');
  }
});

app.delete('/api/equipment/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid equipment ID.' });
      return;
    }
    const [deleted] = await db.delete(equipment).where(eq(equipment.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'Equipment not found.' });
      return;
    }
    await logActivity(req.authUser!, 'Deleted Equipment', 'Equipment', deleted.equipmentCode, `Removed ${deleted.name}`);
    res.json({ success: true });
  } catch (err) {
    handleDbError(res, err, 'Failed to delete equipment.');
  }
});

// ---------- Inventory ----------
app.get('/api/inventory', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const [rows, deptRows] = await Promise.all([
      db.select().from(inventoryItems).orderBy(inventoryItems.itemCode),
      db.select().from(departments),
    ]);
    const dMap = new Map(deptRows.map((d) => [d.id, d.name]));

    const search = typeof req.query['search'] === 'string' ? req.query['search'].toLowerCase().trim() : '';
    const category = typeof req.query['category'] === 'string' ? req.query['category'] : '';
    const lowOnly = req.query['lowStockOnly'] === 'true';

    const enriched = rows
      .map((i) => ({
        ...i,
        departmentName: dMap.get(i.departmentId) ?? 'Unknown',
        isLowStock: i.quantity <= i.minThreshold,
        daysRemaining: i.dailyUsageAvg > 0 ? Math.floor(i.quantity / i.dailyUsageAvg) : 999,
      }))
      .filter((i) => {
        if (search && !`${i.itemCode} ${i.name} ${i.supplier} ${i.category}`.toLowerCase().includes(search)) {
          return false;
        }
        if (category && category !== 'All' && i.category !== category) return false;
        if (lowOnly && !i.isLowStock) return false;
        return true;
      });

    res.json({ items: enriched });
  } catch (err) {
    handleDbError(res, err, 'Failed to load inventory.');
  }
});

app.get('/api/inventory/transactions', requireAuth, async (req: AuthRequest, res) => {
  try {
    const itemIdParam = typeof req.query['itemId'] === 'string' ? Number(req.query['itemId']) : 0;
    const [txRows, itemRows] = await Promise.all([
      itemIdParam > 0
        ? db.select().from(inventoryTransactions).where(eq(inventoryTransactions.itemId, itemIdParam)).orderBy(desc(inventoryTransactions.createdAt)).limit(50)
        : db.select().from(inventoryTransactions).orderBy(desc(inventoryTransactions.createdAt)).limit(50),
      db.select().from(inventoryItems),
    ]);
    const iMap = new Map(itemRows.map((i) => [i.id, i]));
    res.json({
      transactions: txRows.map((t) => ({
        ...t,
        itemName: iMap.get(t.itemId)?.name ?? 'Item',
        itemCode: iMap.get(t.itemId)?.itemCode ?? '',
      })),
    });
  } catch (err) {
    handleDbError(res, err, 'Failed to load stock transactions.');
  }
});

const invSchema = z.object({
  name: z.string().trim().min(2).max(120),
  category: z.enum(['Medical Supplies', 'PPE', 'Surgical Supplies', 'Consumables', 'General Inventory']),
  departmentId: z.coerce.number().int().positive(),
  unit: z.string().trim().min(1).max(30),
  quantity: z.coerce.number().int().min(0).max(100000),
  minThreshold: z.coerce.number().int().min(0).max(100000),
  unitCost: z.coerce.number().min(0).max(100000),
  supplier: z.string().trim().min(2).max(120),
  dailyUsageAvg: z.coerce.number().min(0.1).max(10000),
});

app.post('/api/inventory', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res) => {
  try {
    const parsed = invSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid inventory item.' });
      return;
    }
    const itemCode = `INV-${500 + Math.floor(Math.random() * 499)}`;
    const [created] = await db.insert(inventoryItems).values({ ...parsed.data, itemCode }).returning();
    await db.insert(inventoryTransactions).values({
      itemId: created.id,
      transactionType: 'IN',
      quantity: created.quantity,
      balanceAfter: created.quantity,
      reason: 'Initial inventory entry',
      performedBy: req.authUser!.fullName,
    });
    await logActivity(req.authUser!, 'Added Item', 'Inventory', itemCode, `Added ${created.name} (${created.quantity} ${created.unit})`);
    res.status(201).json({ item: created });
  } catch (err) {
    handleDbError(res, err, 'Failed to create inventory item.');
  }
});

app.patch('/api/inventory/:id', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid inventory ID.' });
      return;
    }
    const parsed = invSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid inventory update.' });
      return;
    }
    const [updated] = await db
      .update(inventoryItems)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(inventoryItems.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Inventory item not found.' });
      return;
    }
    await logActivity(req.authUser!, 'Updated Item', 'Inventory', updated.itemCode, `Updated thresholds/details for ${updated.name}`);
    res.json({ item: updated });
  } catch (err) {
    handleDbError(res, err, 'Failed to update inventory item.');
  }
});

const txSchema = z.object({
  transactionType: z.enum(['IN', 'OUT']),
  quantity: z.coerce.number().int().min(1, 'Quantity must be at least 1').max(50000),
  reason: z.string().trim().min(2, 'Provide a brief reason').max(200),
});

app.post('/api/inventory/:id/transaction', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid item ID.' });
      return;
    }
    const parsed = txSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid stock transaction.' });
      return;
    }
    const [item] = await db.select().from(inventoryItems).where(eq(inventoryItems.id, id)).limit(1);
    if (!item) {
      res.status(404).json({ error: 'Inventory item not found.' });
      return;
    }

    const delta = parsed.data.transactionType === 'IN' ? parsed.data.quantity : -parsed.data.quantity;
    const nextQty = item.quantity + delta;
    if (nextQty < 0) {
      res.status(409).json({ error: `Insufficient stock. Only ${item.quantity} ${item.unit} available.` });
      return;
    }

    const [updated] = await db
      .update(inventoryItems)
      .set({ quantity: nextQty, updatedAt: new Date() })
      .where(eq(inventoryItems.id, id))
      .returning();

    const [tx] = await db
      .insert(inventoryTransactions)
      .values({
        itemId: id,
        transactionType: parsed.data.transactionType,
        quantity: parsed.data.quantity,
        balanceAfter: nextQty,
        reason: parsed.data.reason,
        performedBy: req.authUser!.fullName,
      })
      .returning();

    if (nextQty <= item.minThreshold) {
      const title = `Low Stock — ${item.name}`;
      const existing = await db
        .select({ id: notifications.id })
        .from(notifications)
        .where(and(eq(notifications.title, title), eq(notifications.isRead, false)))
        .limit(1);
      if (existing.length === 0) {
        await db.insert(notifications).values({
          title,
          message: `Stock dropped to ${nextQty} ${item.unit}, below minimum threshold of ${item.minThreshold}.`,
          category: 'Inventory',
          severity: nextQty < item.minThreshold * 0.45 ? 'Critical' : 'Warning',
          isRead: false,
          departmentId: item.departmentId,
        });
      }
    }

    await logActivity(
      req.authUser!,
      parsed.data.transactionType === 'IN' ? 'Stock In' : 'Stock Out',
      'Inventory',
      item.itemCode,
      `${parsed.data.transactionType === 'IN' ? '+' : '-'}${parsed.data.quantity} ${item.unit} (${parsed.data.reason})`,
    );

    res.json({ item: updated, transaction: tx });
  } catch (err) {
    handleDbError(res, err, 'Failed to record stock transaction.');
  }
});

app.delete('/api/inventory/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid item ID.' });
      return;
    }
    const [deleted] = await db.delete(inventoryItems).where(eq(inventoryItems.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'Inventory item not found.' });
      return;
    }
    await logActivity(req.authUser!, 'Deleted Item', 'Inventory', deleted.itemCode, `Removed ${deleted.name}`);
    res.json({ success: true });
  } catch (err) {
    handleDbError(res, err, 'Failed to delete inventory item.');
  }
});

// ---------- AI Predictions ----------
app.get('/api/predictions', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const horizonParam = Number(req.query['horizonDays'] ?? 14);
    const horizon = [7, 14, 30].includes(horizonParam) ? horizonParam : 14;

    let rows = await db.select().from(predictions).where(eq(predictions.horizonDays, horizon));
    if (rows.length === 0) {
      await generateAndPersistPredictions(horizon);
      rows = await db.select().from(predictions).where(eq(predictions.horizonDays, horizon));
    }
    const deptRows = await db.select().from(departments);
    const dMap = new Map(deptRows.map((d) => [d.id, d.name]));

    res.json({
      horizonDays: horizon,
      predictions: rows.map((p) => ({
        id: p.id,
        category: p.category,
        departmentId: p.departmentId,
        departmentName: p.departmentId ? dMap.get(p.departmentId) ?? null : 'All Departments',
        targetEntity: p.targetEntity,
        horizonDays: p.horizonDays,
        modelName: p.modelName,
        currentValue: p.currentValue,
        predictedValue: p.predictedValue,
        lowerBound: p.lowerBound,
        upperBound: p.upperBound,
        confidencePct: p.confidencePct,
        shortageWarning: p.shortageWarning,
        recommendedAction: p.recommendedAction,
        series: JSON.parse(p.seriesJson),
        generatedAt: p.generatedAt,
      })),
    });
  } catch (err) {
    handleDbError(res, err, 'Failed to load predictions.');
  }
});

app.post('/api/predictions/run', requireAuth, async (req: AuthRequest, res) => {
  try {
    const horizonParam = Number(req.body?.horizonDays ?? 14);
    const horizon = [7, 14, 30].includes(horizonParam) ? horizonParam : 14;
    const count = await generateAndPersistPredictions(horizon);
    await logActivity(req.authUser!, 'Ran Forecast', 'Prediction', `${horizon}d`, `Recalculated ${count} resource forecasts from live historical data`);
    res.json({ success: true, count, horizonDays: horizon });
  } catch (err) {
    handleDbError(res, err, 'Failed to run forecasting engine.');
  }
});

app.post('/api/predictions/briefing', requireAuth, async (req: AuthRequest, res) => {
  try {
    const horizonParam = Number(req.body?.horizonDays ?? 14);
    const horizon = [7, 14, 30].includes(horizonParam) ? horizonParam : 14;
    const rows = await db.select().from(predictions).where(eq(predictions.horizonDays, horizon));
    const warnings = rows.filter((r) => r.shortageWarning);

    const apiKey = process.env['GEMINI_API_KEY'];
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.json({
        source: 'local-statistical',
        summary: `Across ${rows.length} forecasted resource series over a ${horizon}-day horizon, ${warnings.length} area(s) show elevated shortage risk: ${warnings.map((w) => w.targetEntity).slice(0, 4).join(', ') || 'none'}. Prioritize actions flagged in the Resource Allocation panel before demand peaks.`,
      });
      return;
    }

    const ai = new GoogleGenAI({ apiKey });
    const compactData = rows.slice(0, 14).map((r) => ({
      entity: r.targetEntity,
      category: r.category,
      current: r.currentValue,
      predicted: r.predictedValue,
      confidencePct: r.confidencePct,
      warning: r.shortageWarning,
      action: r.recommendedAction,
    }));

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: `Write a crisp 3-sentence executive hospital operations briefing summarizing these ${horizon}-day statistical forecasts (no markdown headings, no buzzwords, concrete numbers only):\n${JSON.stringify(compactData)}`,
    });

    res.json({
      source: 'gemini',
      summary: response.text?.trim() || 'Executive briefing unavailable at this time.',
    });
  } catch (err) {
    console.error('Executive briefing fallback:', err);
    res.json({
      source: 'local-statistical',
      summary: 'Forecasts generated successfully using local Holt-OLS hybrid regression models. Review flagged shortage items below for department-level actions.',
    });
  }
});

// ---------- Resource Allocations ----------
app.get('/api/allocations', requireAuth, async (_req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const [rows, deptRows] = await Promise.all([
      db.select().from(resourceAllocations).orderBy(desc(resourceAllocations.createdAt)),
      db.select().from(departments),
    ]);
    const dMap = new Map(deptRows.map((d) => [d.id, d.name]));

    res.json({
      allocations: rows.map((r) => ({
        ...r,
        departmentName: dMap.get(r.departmentId) ?? 'Hospital-Wide',
      })),
    });
  } catch (err) {
    handleDbError(res, err, 'Failed to load resource recommendations.');
  }
});

app.post('/api/allocations/run', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res) => {
  try {
    const count = await generateAllocationRecommendations();
    await logActivity(req.authUser!, 'Generated Recommendations', 'Allocation', `${count} items`, `Re-evaluated live hospital resource balance`);
    res.json({ success: true, count });
  } catch (err) {
    handleDbError(res, err, 'Failed to run allocation engine.');
  }
});

const allocStatusSchema = z.object({
  status: z.enum(['Accepted', 'Rejected', 'Completed']),
});

app.patch('/api/allocations/:id', requireAuth, requireRole('admin', 'manager'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid recommendation ID.' });
      return;
    }
    const parsed = allocStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid allocation status.' });
      return;
    }
    const [updated] = await db
      .update(resourceAllocations)
      .set({
        status: parsed.data.status,
        reviewedBy: req.authUser!.fullName,
        reviewedAt: new Date(),
      })
      .where(eq(resourceAllocations.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Recommendation not found.' });
      return;
    }
    await logActivity(req.authUser!, parsed.data.status, 'Allocation', `#${updated.id}`, updated.title);
    res.json({ allocation: updated });
  } catch (err) {
    handleDbError(res, err, 'Failed to update recommendation.');
  }
});

// ---------- Notifications ----------
app.get('/api/notifications', requireAuth, async (_req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const [rows, deptRows] = await Promise.all([
      db.select().from(notifications).orderBy(desc(notifications.createdAt)).limit(40),
      db.select().from(departments),
    ]);
    const dMap = new Map(deptRows.map((d) => [d.id, d.name]));
    res.json({
      notifications: rows.map((n) => ({
        ...n,
        departmentName: n.departmentId ? dMap.get(n.departmentId) ?? null : null,
      })),
    });
  } catch (err) {
    handleDbError(res, err, 'Failed to load notifications.');
  }
});

app.patch('/api/notifications/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid notification ID.' });
      return;
    }
    const isRead = Boolean(req.body?.isRead);
    const [updated] = await db
      .update(notifications)
      .set({ isRead })
      .where(eq(notifications.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    res.json({ notification: updated });
  } catch (err) {
    handleDbError(res, err, 'Failed to update notification.');
  }
});

app.post('/api/notifications/mark-all-read', requireAuth, async (_req: AuthRequest, res) => {
  try {
    await db.update(notifications).set({ isRead: true }).where(eq(notifications.isRead, false));
    res.json({ success: true });
  } catch (err) {
    handleDbError(res, err, 'Failed to mark notifications read.');
  }
});

// ---------- Reports ----------
app.get('/api/reports', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const reportType = typeof req.query['type'] === 'string' ? req.query['type'] : 'admissions';
    const departmentId = Number(req.query['departmentId'] ?? 0);
    const fromDate = typeof req.query['from'] === 'string' ? req.query['from'] : '';
    const toDate = typeof req.query['to'] === 'string' ? req.query['to'] : '';

    const deptRows = await db.select().from(departments);
    const dMap = new Map(deptRows.map((d) => [d.id, d.name]));

    if (reportType === 'admissions') {
      const rows = await db.select().from(patients).orderBy(desc(patients.admissionDate));
      const filtered = rows
        .filter((r) => (departmentId > 0 ? r.departmentId === departmentId : true))
        .filter((r) => (fromDate ? r.admissionDate >= fromDate : true))
        .filter((r) => (toDate ? r.admissionDate <= toDate : true))
        .map((r) => ({
          patientCode: r.patientCode,
          fullName: r.fullName,
          department: dMap.get(r.departmentId) ?? 'Unknown',
          diagnosis: r.diagnosis,
          admissionDate: r.admissionDate,
          dischargeDate: r.dischargeDate ?? '—',
          status: r.status,
        }));
      res.json({ type: reportType, rows: filtered });
      return;
    }

    if (reportType === 'occupancy') {
      const rows = await db.select().from(beds).orderBy(beds.bedCode);
      const filtered = rows
        .filter((r) => (departmentId > 0 ? r.departmentId === departmentId : true))
        .map((r) => ({
          bedCode: r.bedCode,
          ward: r.ward,
          department: dMap.get(r.departmentId) ?? 'Unknown',
          status: r.status,
          dailyRate: r.dailyRate,
        }));
      res.json({ type: reportType, rows: filtered });
      return;
    }

    if (reportType === 'staff') {
      const rows = await db.select().from(staff).orderBy(staff.staffCode);
      const filtered = rows
        .filter((r) => (departmentId > 0 ? r.departmentId === departmentId : true))
        .map((r) => ({
          staffCode: r.staffCode,
          fullName: r.fullName,
          designation: r.designation,
          department: dMap.get(r.departmentId) ?? 'Unknown',
          shift: r.shift,
          availability: r.availability,
          workloadPct: r.workloadPct,
          patientsAssigned: r.patientsAssigned,
        }));
      res.json({ type: reportType, rows: filtered });
      return;
    }

    if (reportType === 'equipment') {
      const rows = await db.select().from(equipment).orderBy(equipment.equipmentCode);
      const filtered = rows
        .filter((r) => (departmentId > 0 ? r.departmentId === departmentId : true))
        .map((r) => ({
          equipmentCode: r.equipmentCode,
          name: r.name,
          category: r.category,
          department: dMap.get(r.departmentId) ?? 'Unknown',
          quantity: r.quantity,
          availableQty: r.availableQty,
          utilizationPct: r.utilizationPct,
          status: r.status,
          nextMaintenanceDate: r.nextMaintenanceDate,
        }));
      res.json({ type: reportType, rows: filtered });
      return;
    }

    if (reportType === 'inventory') {
      const rows = await db.select().from(inventoryItems).orderBy(inventoryItems.itemCode);
      const filtered = rows
        .filter((r) => (departmentId > 0 ? r.departmentId === departmentId : true))
        .map((r) => ({
          itemCode: r.itemCode,
          name: r.name,
          category: r.category,
          department: dMap.get(r.departmentId) ?? 'Unknown',
          quantity: r.quantity,
          minThreshold: r.minThreshold,
          dailyUsageAvg: r.dailyUsageAvg,
          status: r.quantity <= r.minThreshold ? 'Low Stock' : 'Optimal',
          stockValue: Math.round(r.quantity * r.unitCost * 100) / 100,
        }));
      res.json({ type: reportType, rows: filtered });
      return;
    }

    // shortages summary report
    const [invRows, eqRows, staffRows, bedRows] = await Promise.all([
      db.select().from(inventoryItems),
      db.select().from(equipment),
      db.select().from(staff),
      db.select().from(beds),
    ]);
    const shortageRows: Array<Record<string, string | number>> = [];
    for (const d of deptRows) {
      if (departmentId > 0 && d.id !== departmentId) continue;
      const dBeds = bedRows.filter((b) => b.departmentId === d.id);
      const dOcc = dBeds.filter((b) => b.status === 'Occupied').length;
      const occPct = dBeds.length > 0 ? Math.round((dOcc / dBeds.length) * 100) : 0;
      if (occPct >= d.occupancyAlertPct) {
        shortageRows.push({
          category: 'Bed Capacity',
          department: d.name,
          item: `${d.name} Ward Beds`,
          current: `${dOcc}/${dBeds.length} (${occPct}%)`,
          threshold: `${d.occupancyAlertPct}% alert`,
          severity: occPct >= 92 ? 'Critical' : 'Warning',
        });
      }
      const dStaff = staffRows.filter((s) => s.departmentId === d.id && s.availability !== 'On Leave').length;
      if (dStaff < d.minStaffThreshold) {
        shortageRows.push({
          category: 'Staffing',
          department: d.name,
          item: 'Active Clinical Roster',
          current: `${dStaff} staff`,
          threshold: `${d.minStaffThreshold} minimum`,
          severity: 'Warning',
        });
      }
    }
    for (const i of invRows) {
      if (departmentId > 0 && i.departmentId !== departmentId) continue;
      if (i.quantity <= i.minThreshold) {
        shortageRows.push({
          category: 'Inventory',
          department: dMap.get(i.departmentId) ?? 'Unknown',
          item: i.name,
          current: `${i.quantity} ${i.unit}`,
          threshold: `${i.minThreshold} ${i.unit}`,
          severity: i.quantity < i.minThreshold * 0.45 ? 'Critical' : 'Warning',
        });
      }
    }
    for (const e of eqRows) {
      if (departmentId > 0 && e.departmentId !== departmentId) continue;
      if (e.status === 'Maintenance') {
        shortageRows.push({
          category: 'Equipment',
          department: dMap.get(e.departmentId) ?? 'Unknown',
          item: e.name,
          current: 'Maintenance',
          threshold: 'Operational',
          severity: e.category === 'Life Support' ? 'Critical' : 'Warning',
        });
      }
    }
    res.json({ type: 'shortages', rows: shortageRows });
  } catch (err) {
    handleDbError(res, err, 'Failed to generate report.');
  }
});

// ---------- User & Settings Admin Routes ----------
app.get('/api/users', requireAuth, requireRole('admin'), async (_req: AuthRequest, res) => {
  try {
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        role: roles.name,
        roleLabel: roles.label,
        departmentId: users.departmentId,
        departmentName: departments.name,
        authProvider: users.authProvider,
        isActive: users.isActive,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
      })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .leftJoin(departments, eq(users.departmentId, departments.id))
      .orderBy(users.id);
    res.json({ users: rows });
  } catch (err) {
    handleDbError(res, err, 'Failed to load user accounts.');
  }
});

const userUpdateSchema = z.object({
  role: z.enum(['admin', 'manager', 'staff']).optional(),
  departmentId: z.number().int().positive().nullable().optional(),
  isActive: z.boolean().optional(),
});

app.patch('/api/users/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    const parsed = userUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid user update payload.' });
      return;
    }
    const updateData: { roleId?: number; departmentId?: number | null; isActive?: boolean } = {};
    if (parsed.data.role) {
      const [r] = await db.select().from(roles).where(eq(roles.name, parsed.data.role)).limit(1);
      if (r) updateData.roleId = r.id;
    }
    if (parsed.data.departmentId !== undefined) updateData.departmentId = parsed.data.departmentId;
    if (parsed.data.isActive !== undefined) {
      if (id === req.authUser!.id && parsed.data.isActive === false) {
        res.status(400).json({ error: 'You cannot deactivate your own active administrator account.' });
        return;
      }
      updateData.isActive = parsed.data.isActive;
    }
    const [updated] = await db.update(users).set(updateData).where(eq(users.id, id)).returning();
    if (!updated) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    await logActivity(req.authUser!, 'Updated Account', 'User', updated.email, `Updated permissions or status`);
    res.json({ success: true });
  } catch (err) {
    handleDbError(res, err, 'Failed to update user account.');
  }
});

app.post('/api/settings/reset-demo', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    await seedHospitalData(true);
    await logActivity(req.authUser!, 'Reset Demo Data', 'System', 'Hospital DB', 'Restored synthetic demonstration dataset');
    res.json({ success: true, message: 'Demonstration hospital dataset restored.' });
  } catch (err) {
    handleDbError(res, err, 'Failed to reset demonstration data.');
  }
});

// Unknown API routes return JSON 404
app.use('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// ---------- Frontend Dev / Static Mounting ----------
const PORT = Number(process.env['PORT'] || 3000);
const isProd = process.env['NODE_ENV'] === 'production';

async function startServer() {
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Meridian Care server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
