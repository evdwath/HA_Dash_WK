import crypto from 'node:crypto';
import { getDb, type SiteRow } from './db';
import { dispatchAlarmPushNotifications } from './push';

export interface WatchdogSummary {
  checked_sites: number;
  newly_offline: number;
  expired_sessions_pruned: number;
  ran_at: number;
}

export async function runWatchdogTick(): Promise<WatchdogSummary> {
  const db = getDb();
  const now = Date.now();

  const sites = await db.query<SiteRow>(`SELECT * FROM sites WHERE is_active = 1`);
  let newlyOffline = 0;

  for (const site of sites) {
    const timeoutMs = (site.heartbeat_timeout_sec || 180) * 1000;
    const isStale = !site.last_seen_at || now - Number(site.last_seen_at) > timeoutMs;

    if (isStale) {
      if (site.status !== 'offline') {
        await db.execute(`UPDATE sites SET status = 'offline' WHERE id = ?`, [site.id]);
        newlyOffline += 1;
      }

      const existingOffline = await db.queryOne<{ id: string }>(
        `SELECT id FROM alarm_events
         WHERE site_id = ? AND alarm_type = 'site_offline' AND status IN ('active', 'acknowledged')
         LIMIT 1`,
        [site.id]
      );

      if (!existingOffline) {
        const msg = `Site ${site.name} (${site.code}) has not reported for over ${site.heartbeat_timeout_sec}s.`;
        await db.execute(
          `INSERT INTO alarm_events (id, site_id, sensor_id, alarm_type, severity, status, message, trigger_value, triggered_at)
           VALUES (?, ?, NULL, 'site_offline', 'critical', 'active', ?, ?, ?)`,
          [crypto.randomUUID(), site.id, msg, `${site.heartbeat_timeout_sec}s timeout`, now]
        );

        await dispatchAlarmPushNotifications({
          siteId: site.id,
          siteName: site.name,
          alarmType: 'site_offline',
          severity: 'critical',
          message: msg,
        });
      }
    }
  }

  const pruned = await db.execute(`DELETE FROM sessions WHERE expires_at < ?`, [now]);

  return {
    checked_sites: sites.length,
    newly_offline: newlyOffline,
    expired_sessions_pruned: pruned.changes,
    ran_at: now,
  };
}
