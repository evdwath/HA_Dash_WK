import { NextRequest, NextResponse } from 'next/server';
import { canUserAccessSite, getHiddenSensorIdsForUser, requireAuth } from '@/lib/auth';
import { getDb, type AlarmEventRow, type SensorRow, type SiteRow } from '@/lib/db';
import { computeSiteKpis } from '@/lib/kpi';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if ('response' in auth) return auth.response;
  const { user } = auth;
  const { id } = await context.params;

  if (!(await canUserAccessSite(user, id))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const db = getDb();
  const site = await db.queryOne<SiteRow>(
    `SELECT id, client_id, name, code, location, timezone, heartbeat_timeout_sec, status, last_seen_at, is_active, created_at
     FROM sites WHERE id = ? AND is_active = 1`,
    [id]
  );
  if (!site) {
    return NextResponse.json({ error: 'Site not found' }, { status: 404 });
  }

  const [allSensors, hiddenIds, recentAlarms] = await Promise.all([
    db.query<SensorRow>(`SELECT * FROM sensors WHERE site_id = ? AND is_enabled = 1 ORDER BY sort_order ASC`, [id]),
    getHiddenSensorIdsForUser(user, id),
    db.query<AlarmEventRow>(
      `SELECT * FROM alarm_events WHERE site_id = ? ORDER BY triggered_at DESC LIMIT 20`,
      [id]
    ),
  ]);

  const visibleSensors = allSensors.filter((s) => !hiddenIds.has(s.id));

  const now = Date.now();
  const rangeParam = req.nextUrl.searchParams.get('range') || '24h';
  const rangeMs = rangeParam === '7d' ? 7 * 86400000 : rangeParam === '30d' ? 30 * 86400000 : 86400000;
  const kpis = await computeSiteKpis(id, visibleSensors, now - rangeMs, now);

  return NextResponse.json({
    site,
    sensors: visibleSensors,
    kpis,
    recent_alarms: recentAlarms,
  });
}
