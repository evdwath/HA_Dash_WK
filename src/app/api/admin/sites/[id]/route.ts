import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth';
import { getDb, type SiteRow } from '@/lib/db';

const updateSiteSchema = z.object({
  name: z.string().min(1).max(160).optional(),
  location: z.string().max(255).optional(),
  timezone: z.string().max(64).optional(),
  client_id: z.string().nullable().optional(),
  heartbeat_timeout_sec: z.number().int().min(30).max(3600).optional(),
  is_active: z.boolean().optional(),
});

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(['admin']);
  if ('response' in auth) return auth.response;
  const { id } = await context.params;

  const body = await req.json();
  const parsed = updateSiteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid site update' }, { status: 400 });
  }

  const db = getDb();
  const existing = await db.queryOne<SiteRow>(`SELECT * FROM sites WHERE id = ?`, [id]);
  if (!existing) return NextResponse.json({ error: 'Site not found' }, { status: 404 });

  await db.execute(
    `UPDATE sites SET name = ?, location = ?, timezone = ?, client_id = ?, heartbeat_timeout_sec = ?, is_active = ? WHERE id = ?`,
    [
      parsed.data.name ? parsed.data.name.trim() : existing.name,
      parsed.data.location !== undefined ? parsed.data.location.trim() : existing.location,
      parsed.data.timezone ? parsed.data.timezone.trim() : existing.timezone,
      parsed.data.client_id !== undefined ? parsed.data.client_id : existing.client_id,
      parsed.data.heartbeat_timeout_sec ?? existing.heartbeat_timeout_sec,
      parsed.data.is_active !== undefined ? (parsed.data.is_active ? 1 : 0) : existing.is_active,
      id,
    ]
  );

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(['admin']);
  if ('response' in auth) return auth.response;
  const { id } = await context.params;

  const db = getDb();
  const res = await db.execute(`DELETE FROM sites WHERE id = ?`, [id]);
  if (res.changes === 0) return NextResponse.json({ error: 'Site not found' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
