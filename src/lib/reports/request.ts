import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { canUserAccessSite, getHiddenSensorIdsForUser, requireAuth } from '@/lib/auth';
import { getBranding } from '@/lib/branding';
import { getDb, type AlarmEventRow, type SensorRow, type SiteRow } from '@/lib/db';
import { querySensorHistory, type HistoryInterval } from '@/lib/history';
import { computeSiteKpis } from '@/lib/kpi';

export const reportRequestSchema = z.object({
  siteId: z.string().min(1),
  from: z.number().int().positive(),
  to: z.number().int().positive(),
  interval: z.enum(['raw', '5m', '1h', '1d']).default('1h'),
  sensorIds: z.array(z.string()).optional(),
  sections: z
    .object({
      kpis: z.boolean().default(true),
      charts: z.boolean().default(true),
      sensorTable: z.boolean().default(true),
      alarms: z.boolean().default(true),
    })
    .default({ kpis: true, charts: true, sensorTable: true, alarms: true }),
});

export async function prepareReportContext(req: NextRequest) {
  const auth = await requireAuth();
  if ('response' in auth) return { errorResponse: auth.response };

  const body = await req.json();
  const parsed = reportRequestSchema.safeParse(body);
  if (!parsed.success) {
    return {
      errorResponse: NextResponse.json(
        { error: 'Invalid report request', details: parsed.error.flatten() },
        { status: 400 }
      ),
    };
  }

  const { siteId, from, to, interval, sensorIds, sections } = parsed.data;
  if (!(await canUserAccessSite(auth.user, siteId))) {
    return { errorResponse: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  }

  const db = getDb();
  const site = await db.queryOne<SiteRow>(`SELECT * FROM sites WHERE id = ? AND is_active = 1`, [siteId]);
  if (!site) {
    return { errorResponse: NextResponse.json({ error: 'Site not found' }, { status: 404 }) };
  }

  const [branding, allSensors, hiddenIds, alarms] = await Promise.all([
    getBranding(),
    db.query<SensorRow>(`SELECT * FROM sensors WHERE site_id = ? AND is_enabled = 1 ORDER BY sort_order ASC`, [siteId]),
    getHiddenSensorIdsForUser(auth.user, siteId),
    db.query<AlarmEventRow>(
      `SELECT * FROM alarm_events WHERE site_id = ? AND triggered_at >= ? AND triggered_at <= ? ORDER BY triggered_at DESC`,
      [siteId, from, to]
    ),
  ]);

  const requestedSet = sensorIds && sensorIds.length > 0 ? new Set(sensorIds) : null;
  const permittedSensors = allSensors.filter(
    (s) => !hiddenIds.has(s.id) && (!requestedSet || requestedSet.has(s.id))
  );

  const [kpis, history] = await Promise.all([
    computeSiteKpis(siteId, permittedSensors, from, to),
    querySensorHistory({
      siteId,
      sensors: permittedSensors,
      from,
      to,
      interval: interval as HistoryInterval,
    }),
  ]);

  return {
    branding,
    site,
    kpis,
    history,
    alarms,
    from,
    to,
    sections,
  };
}
