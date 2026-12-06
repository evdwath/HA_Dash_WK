import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { hashPassword, requireRole } from '@/lib/auth';
import { getDb } from '@/lib/db';

const updateUserSchema = z.object({
  full_name: z.string().min(1).max(160).optional(),
  password: z.string().min(6).max(200).optional(),
  role: z.enum(['admin', 'technician', 'client']).optional(),
  client_id: z.string().nullable().optional(),
  is_active: z.boolean().optional(),
  site_access: z
    .array(
      z.object({
        site_id: z.string().min(1),
        hidden_sensor_ids: z.array(z.string()).default([]),
      })
    )
    .optional(),
});

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(['admin']);
  if ('response' in auth) return auth.response;
  const { id } = await context.params;

  const body = await req.json();
  const parsed = updateUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid user update', details: parsed.error.flatten() }, { status: 400 });
  }

  const db = getDb();
  const existing = await db.queryOne<{
    id: string;
    full_name: string;
    role: string;
    client_id: string | null;
    is_active: number;
  }>(`SELECT id, full_name, role, client_id, is_active FROM users WHERE id = ?`, [id]);

  if (!existing) {
    return NextResponse.json({ error: 'User not found' }, { status: 404 });
  }

  await db.execute(
    `UPDATE users SET full_name = ?, role = ?, client_id = ?, is_active = ? WHERE id = ?`,
    [
      parsed.data.full_name ? parsed.data.full_name.trim() : existing.full_name,
      parsed.data.role || existing.role,
      parsed.data.client_id !== undefined ? parsed.data.client_id : existing.client_id,
      parsed.data.is_active !== undefined ? (parsed.data.is_active ? 1 : 0) : existing.is_active,
      id,
    ]
  );

  if (parsed.data.password) {
    const pwHash = await hashPassword(parsed.data.password);
    await db.execute(`UPDATE users SET password_hash = ? WHERE id = ?`, [pwHash, id]);
  }

  if (parsed.data.site_access !== undefined) {
    await db.execute(`DELETE FROM user_site_access WHERE user_id = ?`, [id]);
    for (const access of parsed.data.site_access) {
      await db.execute(
        `INSERT INTO user_site_access (user_id, site_id, hidden_sensor_ids_json) VALUES (?, ?, ?)`,
        [id, access.site_id, JSON.stringify(access.hidden_sensor_ids)]
      );
    }
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(['admin']);
  if ('response' in auth) return auth.response;
  const { id } = await context.params;

  if (id === auth.user.id) {
    return NextResponse.json({ error: 'Cannot delete your own admin account.' }, { status: 400 });
  }

  const db = getDb();
  const res = await db.execute(`DELETE FROM users WHERE id = ?`, [id]);
  if (res.changes === 0) return NextResponse.json({ error: 'User not found' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
