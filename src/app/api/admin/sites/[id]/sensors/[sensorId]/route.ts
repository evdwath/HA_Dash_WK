import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth';
import { getDb, type SensorRow } from '@/lib/db';

const updateSensorSchema = z.object({
  label: z.string().min(1).max(160).optional(),
  unit: z.string().max(32).optional(),
  tank_capacity_l: z.number().positive().nullable().optional(),
  min_warn: z.number().nullable().optional(),
  min_crit: z.number().nullable().optional(),
  max_warn: z.number().nullable().optional(),
  max_crit: z.number().nullable().optional(),
  spike_filter_enabled: z.boolean().optional(),
  is_enabled: z.boolean().optional(),
  sort_order: z.number().int().optional(),
});

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string; sensorId: string }> }
) {
  const auth = await requireRole(['admin']);
  if ('response' in auth) return auth.response;
  const { id, sensorId } = await context.params;

  const body = await req.json();
  const parsed = updateSensorSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid sensor update' }, { status: 400 });
  }

  const db = getDb();
  const existing = await db.queryOne<SensorRow>(`SELECT * FROM sensors WHERE id = ? AND site_id = ?`, [
    sensorId,
    id,
  ]);
  if (!existing) {
    return NextResponse.json({ error: 'Sensor not found' }, { status: 404 });
  }

  await db.execute(
    `UPDATE sensors
     SET label = ?, unit = ?, tank_capacity_l = ?, min_warn = ?, min_crit = ?, max_warn = ?, max_crit = ?,
         spike_filter_enabled = ?, is_enabled = ?, sort_order = ?
     WHERE id = ? AND site_id = ?`,
    [
      parsed.data.label !== undefined ? parsed.data.label.trim() : existing.label,
      parsed.data.unit !== undefined ? parsed.data.unit.trim() : existing.unit,
      parsed.data.tank_capacity_l !== undefined ? parsed.data.tank_capacity_l : existing.tank_capacity_l,
      parsed.data.min_warn !== undefined ? parsed.data.min_warn : existing.min_warn,
      parsed.data.min_crit !== undefined ? parsed.data.min_crit : existing.min_crit,
      parsed.data.max_warn !== undefined ? parsed.data.max_warn : existing.max_warn,
      parsed.data.max_crit !== undefined ? parsed.data.max_crit : existing.max_crit,
      parsed.data.spike_filter_enabled !== undefined
        ? parsed.data.spike_filter_enabled
          ? 1
          : 0
        : existing.spike_filter_enabled,
      parsed.data.is_enabled !== undefined ? (parsed.data.is_enabled ? 1 : 0) : existing.is_enabled,
      parsed.data.sort_order ?? existing.sort_order,
      sensorId,
      id,
    ]
  );

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string; sensorId: string }> }
) {
  const auth = await requireRole(['admin']);
  if ('response' in auth) return auth.response;
  const { id, sensorId } = await context.params;

  const db = getDb();
  const res = await db.execute(`DELETE FROM sensors WHERE id = ? AND site_id = ?`, [sensorId, id]);
  if (res.changes === 0) return NextResponse.json({ error: 'Sensor not found' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
