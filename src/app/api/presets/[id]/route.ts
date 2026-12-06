import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth';
import { getDb } from '@/lib/db';

const updatePresetSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  is_default: z.boolean().optional(),
  config: z
    .object({
      hiddenSiteIds: z.array(z.string()).default([]),
      hiddenCategories: z.array(z.string()).default([]),
      hiddenSensorKeys: z.array(z.string()).default([]),
      hideSummaryStrip: z.boolean().default(false),
    })
    .optional(),
});

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if ('response' in auth) return auth.response;
  const { id } = await context.params;

  const body = await req.json();
  const parsed = updatePresetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid preset update' }, { status: 400 });
  }

  const db = getDb();
  const existing = await db.queryOne<{ id: string; name: string; is_default: number; config_json: string }>(
    `SELECT * FROM user_view_presets WHERE id = ? AND user_id = ?`,
    [id, auth.user.id]
  );
  if (!existing) {
    return NextResponse.json({ error: 'Preset not found' }, { status: 404 });
  }

  const now = Date.now();
  const isDefault = parsed.data.is_default !== undefined ? (parsed.data.is_default ? 1 : 0) : existing.is_default;
  if (isDefault) {
    await db.execute(`UPDATE user_view_presets SET is_default = 0 WHERE user_id = ?`, [auth.user.id]);
  }

  const nextName = parsed.data.name ? parsed.data.name.trim() : existing.name;
  const nextConfigJson = parsed.data.config ? JSON.stringify(parsed.data.config) : existing.config_json;

  await db.execute(
    `UPDATE user_view_presets SET name = ?, is_default = ?, config_json = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
    [nextName, isDefault, nextConfigJson, now, id, auth.user.id]
  );

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if ('response' in auth) return auth.response;
  const { id } = await context.params;

  const db = getDb();
  const res = await db.execute(`DELETE FROM user_view_presets WHERE id = ? AND user_id = ?`, [id, auth.user.id]);
  if (res.changes === 0) {
    return NextResponse.json({ error: 'Preset not found' }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
