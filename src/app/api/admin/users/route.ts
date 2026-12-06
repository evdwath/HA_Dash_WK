import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { hashPassword, requireRole } from '@/lib/auth';
import { getDb } from '@/lib/db';

export const dynamic = 'force-dynamic';

const siteAccessSchema = z.object({
  site_id: z.string().min(1),
  hidden_sensor_ids: z.array(z.string()).default([]),
});

const createUserSchema = z.object({
  email: z.string().email().max(190),
  password: z.string().min(6).max(200),
  full_name: z.string().min(1).max(160),
  role: z.enum(['admin', 'technician', 'client']).default('client'),
  client_id: z.string().nullable().optional(),
  is_active: z.boolean().default(true),
  site_access: z.array(siteAccessSchema).default([]),
});

export async function GET() {
  const auth = await requireRole(['admin']);
  if ('response' in auth) return auth.response;

  const db = getDb();
  const [users, accessRows] = await Promise.all([
    db.query<{
      id: string;
      email: string;
      full_name: string;
      role: string;
      client_id: string | null;
      is_active: number;
      last_login_at: number | null;
      created_at: number;
    }>(`SELECT id, email, full_name, role, client_id, is_active, last_login_at, created_at FROM users ORDER BY created_at ASC`),
    db.query<{ user_id: string; site_id: string; hidden_sensor_ids_json: string }>(
      `SELECT user_id, site_id, hidden_sensor_ids_json FROM user_site_access`
    ),
  ]);

  const accessByUser = new Map<string, Array<{ site_id: string; hidden_sensor_ids: string[] }>>();
  for (const row of accessRows) {
    let hidden: string[] = [];
    try {
      hidden = JSON.parse(row.hidden_sensor_ids_json);
    } catch {
      hidden = [];
    }
    const list = accessByUser.get(row.user_id) || [];
    list.push({ site_id: row.site_id, hidden_sensor_ids: Array.isArray(hidden) ? hidden : [] });
    accessByUser.set(row.user_id, list);
  }

  return NextResponse.json({
    users: users.map((u) => ({
      ...u,
      is_active: Boolean(u.is_active),
      site_access: accessByUser.get(u.id) || [],
    })),
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireRole(['admin']);
  if ('response' in auth) return auth.response;

  const body = await req.json();
  const parsed = createUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid user data', details: parsed.error.flatten() }, { status: 400 });
  }

  const db = getDb();
  const email = parsed.data.email.trim().toLowerCase();
  const existing = await db.queryOne<{ id: string }>(`SELECT id FROM users WHERE LOWER(email) = ?`, [email]);
  if (existing) {
    return NextResponse.json({ error: 'A user with this email already exists.' }, { status: 409 });
  }

  const userId = crypto.randomUUID();
  const now = Date.now();
  const passwordHash = await hashPassword(parsed.data.password);

  await db.execute(
    `INSERT INTO users (id, email, password_hash, full_name, role, client_id, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      userId,
      email,
      passwordHash,
      parsed.data.full_name.trim(),
      parsed.data.role,
      parsed.data.client_id || null,
      parsed.data.is_active ? 1 : 0,
      now,
    ]
  );

  for (const access of parsed.data.site_access) {
    await db.execute(
      `INSERT INTO user_site_access (user_id, site_id, hidden_sensor_ids_json) VALUES (?, ?, ?)`,
      [userId, access.site_id, JSON.stringify(access.hidden_sensor_ids)]
    );
  }

  return NextResponse.json({ id: userId }, { status: 201 });
}
