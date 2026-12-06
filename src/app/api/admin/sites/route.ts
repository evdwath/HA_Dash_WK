import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { hashToken, requireRole } from '@/lib/auth';
import { getDb, type SensorRow, type SiteRow } from '@/lib/db';
import { WATER_PLANT_SENSOR_TEMPLATES } from '@/lib/sensor-templates';

export const dynamic = 'force-dynamic';

const createSiteSchema = z.object({
  name: z.string().min(1).max(160),
  code: z.string().min(2).max(64),
  location: z.string().max(255).default(''),
  timezone: z.string().max(64).default('Africa/Johannesburg'),
  client_id: z.string().nullable().optional(),
  heartbeat_timeout_sec: z.number().int().min(30).max(3600).default(180),
  seed_template_sensors: z.boolean().default(true),
});

export async function GET() {
  const auth = await requireRole(['admin']);
  if ('response' in auth) return auth.response;

  const db = getDb();
  const [sites, sensors] = await Promise.all([
    db.query<SiteRow>(
      `SELECT id, client_id, name, code, location, timezone, api_key_prefix, heartbeat_timeout_sec, status, last_seen_at, is_active, created_at
       FROM sites ORDER BY code ASC, name ASC`
    ),
    db.query<SensorRow>(`SELECT * FROM sensors ORDER BY sort_order ASC`),
  ]);

  const sensorsBySite = new Map<string, SensorRow[]>();
  for (const s of sensors) {
    const arr = sensorsBySite.get(s.site_id) || [];
    arr.push(s);
    sensorsBySite.set(s.site_id, arr);
  }

  return NextResponse.json({
    sites: sites.map((site) => ({
      ...site,
      is_active: Boolean(site.is_active),
      sensors: sensorsBySite.get(site.id) || [],
    })),
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireRole(['admin']);
  if ('response' in auth) return auth.response;

  const body = await req.json();
  const parsed = createSiteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid site payload', details: parsed.error.flatten() }, { status: 400 });
  }

  const db = getDb();
  const code = parsed.data.code.trim().toUpperCase();
  const existing = await db.queryOne<{ id: string }>(`SELECT id FROM sites WHERE code = ?`, [code]);
  if (existing) {
    return NextResponse.json({ error: `Site code ${code} already exists.` }, { status: 409 });
  }

  const siteId = crypto.randomUUID();
  const rawApiKey = `wp_${crypto.randomBytes(24).toString('hex')}`;
  const now = Date.now();

  await db.execute(
    `INSERT INTO sites (id, client_id, name, code, location, timezone, api_key_hash, api_key_prefix, heartbeat_timeout_sec, status, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'offline', 1, ?)`,
    [
      siteId,
      parsed.data.client_id || null,
      parsed.data.name.trim(),
      code,
      parsed.data.location.trim(),
      parsed.data.timezone.trim(),
      hashToken(rawApiKey),
      rawApiKey.slice(0, 14),
      parsed.data.heartbeat_timeout_sec,
      now,
    ]
  );

  if (parsed.data.seed_template_sensors) {
    for (const tmpl of WATER_PLANT_SENSOR_TEMPLATES) {
      await db.execute(
        `INSERT INTO sensors (id, site_id, sensor_key, label, category, data_type, unit, tank_capacity_l, min_warn, min_crit, max_warn, max_crit, spike_filter_enabled, sort_order, is_enabled, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          crypto.randomUUID(),
          siteId,
          tmpl.sensor_key,
          tmpl.label,
          tmpl.category,
          tmpl.data_type,
          tmpl.unit,
          tmpl.tank_capacity_l,
          tmpl.min_warn,
          tmpl.min_crit,
          tmpl.max_warn,
          tmpl.max_crit,
          tmpl.spike_filter_enabled,
          tmpl.sort_order,
          tmpl.is_enabled,
          now,
        ]
      );
    }
  }

  const site = await db.queryOne<SiteRow>(
    `SELECT id, client_id, name, code, location, timezone, api_key_prefix, heartbeat_timeout_sec, status, last_seen_at, is_active, created_at
     FROM sites WHERE id = ?`,
    [siteId]
  );

  return NextResponse.json({ site, api_key: rawApiKey }, { status: 201 });
}
