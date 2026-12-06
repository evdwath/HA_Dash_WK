import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { getDb, type SiteRow, type UserRole, type UserRow } from './db';

export const SESSION_COOKIE_NAME = 'wp_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

// Simple in-memory sliding-window rate limiter for login attempts
const loginAttempts = new Map<string, number[]>();
const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 20;

export function checkLoginRateLimit(key: string): boolean {
  const now = Date.now();
  const timestamps = (loginAttempts.get(key) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (timestamps.length >= MAX_LOGIN_ATTEMPTS) {
    loginAttempts.set(key, timestamps);
    return false;
  }
  timestamps.push(now);
  loginAttempts.set(key, timestamps);
  return true;
}

export function clearLoginRateLimit(key: string): void {
  loginAttempts.delete(key);
}

export function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  client_id: string | null;
}

export async function createSession(userId: string): Promise<{ rawToken: string; expiresAt: number }> {
  const db = getDb();
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;

  await db.execute(
    `INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)`,
    [crypto.randomUUID(), userId, tokenHash, expiresAt, now]
  );

  await db.execute(`UPDATE users SET last_login_at = ? WHERE id = ?`, [now, userId]);

  return { rawToken, expiresAt };
}

export async function deleteSessionByToken(rawToken: string): Promise<void> {
  const db = getDb();
  await db.execute(`DELETE FROM sessions WHERE token_hash = ?`, [hashToken(rawToken)]);
}

export function attachSessionCookie(res: NextResponse, rawToken: string, expiresAt: number): void {
  res.cookies.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && (process.env.APP_URL || '').startsWith('https://'),
    path: '/',
    expires: new Date(expiresAt),
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  try {
    const cookieStore = await cookies();
    const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!rawToken) return null;

    const db = getDb();
    const row = await db.queryOne<
      UserRow & { session_expires_at: number }
    >(
      `SELECT u.id, u.email, u.full_name, u.role, u.client_id, u.is_active, s.expires_at AS session_expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`,
      [hashToken(rawToken)]
    );

    if (!row || !row.is_active || Number(row.session_expires_at) < Date.now()) {
      return null;
    }

    return {
      id: row.id,
      email: row.email,
      full_name: row.full_name,
      role: row.role,
      client_id: row.client_id,
    };
  } catch {
    return null;
  }
}

export async function requireAuth(): Promise<{ user: AuthUser } | { response: NextResponse }> {
  const user = await getCurrentUser();
  if (!user) {
    return { response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }
  return { user };
}

export async function requireRole(
  allowedRoles: UserRole[]
): Promise<{ user: AuthUser } | { response: NextResponse }> {
  const auth = await requireAuth();
  if ('response' in auth) return auth;
  if (!allowedRoles.includes(auth.user.role)) {
    return { response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  }
  return auth;
}

export async function getPermittedSitesForUser(user: AuthUser): Promise<SiteRow[]> {
  const db = getDb();
  if (user.role === 'admin' || user.role === 'technician') {
    return db.query<SiteRow>(
      `SELECT * FROM sites WHERE is_active = 1 ORDER BY code ASC, name ASC`
    );
  }

  return db.query<SiteRow>(
    `SELECT s.*
     FROM sites s
     JOIN user_site_access usa ON usa.site_id = s.id
     WHERE s.is_active = 1 AND usa.user_id = ?
     ORDER BY s.code ASC, s.name ASC`,
    [user.id]
  );
}

export async function canUserAccessSite(user: AuthUser, siteId: string): Promise<boolean> {
  if (user.role === 'admin' || user.role === 'technician') return true;
  const db = getDb();
  const row = await db.queryOne<{ site_id: string }>(
    `SELECT usa.site_id
     FROM user_site_access usa
     JOIN sites s ON s.id = usa.site_id
     WHERE usa.user_id = ? AND usa.site_id = ? AND s.is_active = 1`,
    [user.id, siteId]
  );
  return Boolean(row);
}

export async function getHiddenSensorIdsForUser(user: AuthUser, siteId: string): Promise<Set<string>> {
  if (user.role === 'admin' || user.role === 'technician') {
    return new Set<string>();
  }
  const db = getDb();
  const row = await db.queryOne<{ hidden_sensor_ids_json: string }>(
    `SELECT hidden_sensor_ids_json FROM user_site_access WHERE user_id = ? AND site_id = ?`,
    [user.id, siteId]
  );
  if (!row || !row.hidden_sensor_ids_json) return new Set<string>();
  try {
    const parsed = JSON.parse(row.hidden_sensor_ids_json);
    if (Array.isArray(parsed)) {
      return new Set<string>(parsed.filter((v): v is string => typeof v === 'string'));
    }
  } catch {
    // ignore malformed JSON
  }
  return new Set<string>();
}
