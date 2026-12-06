import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth';
import { getDb, type SensorRow } from '@/lib/db';

const createSensorSchema = z.object({
  sensor_key: z.string().min(1).max(96).regex(/^[a-z0-9_]+$/),
  label: z.string().min(1).max(160),
  category: z.enum(['water_level', 'pump', 'valve', 'flood', 'siren', 'water_meter', 'pressure', 'system']),
  data_type: z.enum(['number', 'boolean']).default('number'),
  unit: z.string().max(32).default(''),
  tank_capacity_l: z.number().positive().nullable().optional(),
  min_warn: z.number().nullable().optional(),
  min_crit: z.number().nullable().optional(),
  max_warn: z.number().nullable().optional(),
  max_crit: z.number().nullable().optional(),
  spike_filter_enabled: z.boolean().default(false),
  sort_order: z.number().int().default(150),
  is_enabled: z.boolean().default(true),
});

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(['admin']);
  if ('response' in auth) return auth.response;
  const { id } = await context.params;

  const db = getDb();
  const sensors = await db.query<SensorRow>(`SELECT * FROM sensors WHERE site_id = ? ORDER BY sort_order ASC`, [id]);
  return NextResponse.json({ sensors });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(['admin']);
  if ('response' in auth) return auth.response;
  const { id } = await context.params;

  const body = await req.json();
  const parsed = createSensorSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid sensor data', details: parsed.error.flatten() }, { status: 400 });
  }

  const db = getDb();
  const existing = await db.queryOne<{ id: string }>(
    `SELECT id FROM sensors WHERE site_id = ? AND sensor_key = ?`,
    [id, parsed.data.sensor_key]
  );
  if (existing) {
    return NextResponse.json({ error: 'Sensor key already exists for this site.' }, { status: 409 });
  }

  const sensorId = crypto.randomUUID();
  const now = Date.now();
  await db.execute(
    `INSERT INTO sensors (id, site_id, sensor_key, label, category, data_type, unit, tank_capacity_l, min_warn, min_crit, max_warn, max_crit, spike_filter_enabled, sort_order, is_enabled, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      sensorId,
      id,
      parsed.data.sensor_key,
      parsed.data.label.trim(),
      parsed.data.category,
      parsed.data.data_type,
      parsed.data.unit.trim(),
      parsed.data.tank_capacity_l ?? null,
      parsed.data.min_warn ?? null,
      parsed.data.min_crit ?? null,
      parsed.data.max_warn ?? null,
      parsed.data.max_crit ?? null,
      parsed.data.spike_filter_enabled ? 1 : 0,
      parsed.data.sort_order,
      parsed.data.is_enabled ? 1 : 0,
      now,
    ]
  );

  const sensor = await db.queryOne<SensorRow>(`SELECT * FROM sensors WHERE id = ?`, [sensorId]);
  return NextResponse.json({ sensor }, { status: 201 });
}
