import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifySessionToken } from '../lib/auth-crypto.ts';
import { db } from '../db/index.ts';
import { departments, roles, users } from '../db/schema.ts';
import { ensureRolesExist } from '../db/seed.ts';
import type { AuthUser, RoleName } from '../lib/types.ts';

export interface AuthRequest extends Request {
  authUser?: AuthUser;
}

async function resolveUserRecord(uid: string, email: string, fullName?: string, avatarUrl?: string | null, provider = 'google'): Promise<AuthUser> {
  await ensureRolesExist();

  const existing = await db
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
    .where(eq(users.uid, uid))
    .limit(1);

  if (existing.length > 0) {
    const row = existing[0];
    if (!row.user.isActive) {
      throw new Error('ACCOUNT_DISABLED');
    }
    await db
      .update(users)
      .set({ lastLoginAt: new Date() })
      .where(eq(users.id, row.user.id));

    return {
      id: row.user.id,
      uid: row.user.uid,
      email: row.user.email,
      fullName: row.user.fullName,
      role: row.roleName as RoleName,
      roleLabel: row.roleLabel,
      departmentId: row.user.departmentId,
      departmentName: row.departmentName ?? null,
      avatarUrl: row.user.avatarUrl ?? avatarUrl ?? null,
      authProvider: row.user.authProvider,
      permissions: row.permissions.split(',').filter(Boolean),
    };
  }

  // First user ever gets Administrator role; subsequent self-signups default to Staff (upgradable by Admin)
  const allUsers = await db.select({ id: users.id }).from(users).limit(1);
  const desiredRoleName: RoleName = allUsers.length === 0 ? 'admin' : 'staff';
  const [roleRow] = await db.select().from(roles).where(eq(roles.name, desiredRoleName)).limit(1);

  const displayName = fullName?.trim() || email.split('@')[0] || 'Hospital User';

  const inserted = await db
    .insert(users)
    .values({
      uid,
      email: email.toLowerCase(),
      fullName: displayName,
      roleId: roleRow.id,
      avatarUrl: avatarUrl ?? null,
      authProvider: provider,
      isActive: true,
      lastLoginAt: new Date(),
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: { email: email.toLowerCase(), lastLoginAt: new Date() },
    })
    .returning();

  const u = inserted[0];
  return {
    id: u.id,
    uid: u.uid,
    email: u.email,
    fullName: u.fullName,
    role: desiredRoleName,
    roleLabel: roleRow.label,
    departmentId: u.departmentId,
    departmentName: null,
    avatarUrl: u.avatarUrl ?? null,
    authProvider: u.authProvider,
    permissions: roleRow.permissions.split(',').filter(Boolean),
  };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication token is empty.' });
    return;
  }

  try {
    // 1. Check server-signed local email/password session token
    if (token.startsWith('mc.')) {
      const verified = verifySessionToken(token);
      if (!verified) {
        res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
        return;
      }
      const resolved = await resolveUserRecord(verified.uid, verified.email, undefined, null, 'password');
      req.authUser = resolved;
      next();
      return;
    }

    // 2. Verify Firebase ID Token cryptographically via firebase-admin
    const decoded = await adminAuth.verifyIdToken(token);
    const email = decoded.email;
    if (!email) {
      res.status(401).json({ error: 'Verified account must have an email address.' });
      return;
    }
    const resolved = await resolveUserRecord(
      decoded.uid,
      email,
      decoded.name,
      decoded.picture ?? null,
      'google',
    );
    req.authUser = resolved;
    next();
  } catch (error) {
    if (error instanceof Error && error.message === 'ACCOUNT_DISABLED') {
      res.status(403).json({ error: 'This account has been deactivated by an administrator.' });
      return;
    }
    console.error('Auth verification error:', error);
    res.status(401).json({ error: 'Invalid or expired authentication credentials.' });
  }
};

export function requireRole(...allowedRoles: RoleName[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    const user = req.authUser;
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowedRoles.includes(user.role)) {
      res.status(403).json({
        error: `Access restricted. This action requires one of: ${allowedRoles.join(', ')}.`,
      });
      return;
    }
    next();
  };
}
