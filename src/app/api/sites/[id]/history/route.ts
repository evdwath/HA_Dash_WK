import { NextRequest, NextResponse } from 'next/server';
import { canUserAccessSite, getHiddenSensorIdsForUser, requireAuth } from '@/lib/auth';
import { getDb, type SensorRow } from '@/lib/db';
import { querySensorHistory, type HistoryInterval } from '@/lib/history';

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

  const now = Date.now();
  const from = Number(req.nextUrl.searchParams.get('from') || now - 24 * 3600000);
  const to = Number(req.nextUrl.searchParams.get('to') || now);
  const rawInterval = req.nextUrl.searchParams.get('interval') || '5m';
  const interval: HistoryInterval = (['raw', '5m', '1h', '1d'] as const).includes(rawInterval as HistoryInterval)
    ? (rawInterval as HistoryInterval)
    : '5m';
  const sensorIdsParam = req.nextUrl.searchParams.get('sensorIds');
  const requestedIds = sensorIdsParam ? new Set(sensorIdsParam.split(',').filter(Boolean)) : null;

  const db = getDb();
  const [allSensors, hiddenIds] = await Promise.all([
    db.query<SensorRow>(`SELECT * FROM sensors WHERE site_id = ? AND is_enabled = 1 ORDER BY sort_order ASC`, [id]),
    getHiddenSensorIdsForUser(user, id),
  ]);

  const permittedSensors = allSensors.filter(
    (s) => !hiddenIds.has(s.id) && (!requestedIds || requestedIds.has(s.id))
  );

  const series = await querySensorHistory({
    siteId: id,
    sensors: permittedSensors,
    from,
    to,
    interval,
  });

  return NextResponse.json({
    site_id: id,
    from,
    to,
    interval,
    series,
  });
}
