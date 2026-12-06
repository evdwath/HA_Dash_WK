import { NextResponse } from 'next/server';
import { getHiddenSensorIdsForUser, getPermittedSitesForUser, requireAuth } from '@/lib/auth';
import { getBranding } from '@/lib/branding';
import { getDb, type SensorRow } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireAuth();
  if ('response' in auth) return auth.response;
  const { user } = auth;

  const db = getDb();
  const [sites, branding] = await Promise.all([
    getPermittedSitesForUser(user),
    getBranding(),
  ]);

  const sitePayload = await Promise.all(
    sites.map(async (site) => {
      const [allSensors, hiddenIds, activeAlarmRow] = await Promise.all([
        db.query<SensorRow>(
          `SELECT * FROM sensors WHERE site_id = ? AND is_enabled = 1 ORDER BY sort_order ASC`,
          [site.id]
        ),
        getHiddenSensorIdsForUser(user, site.id),
        db.queryOne<{ active_count: number; critical_count: number }>(
          `SELECT
             COUNT(*) AS active_count,
             SUM(CASE WHEN severity = 'critical' THEN 1 ELSE 0 END) AS critical_count
           FROM alarm_events
           WHERE site_id = ? AND status IN ('active', 'acknowledged')`,
          [site.id]
        ),
      ]);

      const visibleSensors = allSensors.filter((s) => !hiddenIds.has(s.id));

      return {
        id: site.id,
        client_id: site.client_id,
        name: site.name,
        code: site.code,
        location: site.location,
        timezone: site.timezone,
        heartbeat_timeout_sec: site.heartbeat_timeout_sec,
        status: site.status,
        last_seen_at: site.last_seen_at ? Number(site.last_seen_at) : null,
        active_alarms: Number(activeAlarmRow?.active_count ?? 0),
        critical_alarms: Number(activeAlarmRow?.critical_count ?? 0),
        sensors: visibleSensors,
      };
    })
  );

  // Fleet KPIs
  const totalSites = sitePayload.length;
  const onlineSites = sitePayload.filter((s) => s.status !== 'offline').length;
  const totalActiveAlarms = sitePayload.reduce((acc, s) => acc + s.active_alarms, 0);

  let tankSum = 0;
  let tankCount = 0;
  let totalPumpKw = 0;

  for (const s of sitePayload) {
    for (const sensor of s.sensors) {
      if (sensor.category === 'water_level' && sensor.latest_num !== null) {
        tankSum += Number(sensor.latest_num);
        tankCount += 1;
      }
      if (sensor.sensor_key === 'pump_power_w' && sensor.latest_num !== null) {
        totalPumpKw += Number(sensor.latest_num) / 1000;
      }
    }
  }

  return NextResponse.json({
    server_time: Date.now(),
    branding,
    fleet: {
      total_sites: totalSites,
      online_sites: onlineSites,
      active_alarms: totalActiveAlarms,
      avg_tank_pct: tankCount > 0 ? Number((tankSum / tankCount).toFixed(1)) : null,
      total_pump_kw: Number(totalPumpKw.toFixed(2)),
    },
    sites: sitePayload,
  });
}
