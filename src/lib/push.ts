import webpush from 'web-push';
import { getDb, type AlarmSeverity } from './db';

let vapidConfigured = false;

export function getVapidPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY || null;
}

function ensureVapidConfigured(): boolean {
  if (vapidConfigured) return true;
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || 'mailto:alerts@waterplant.local';
  if (!pub || !priv) return false;
  webpush.setVapidDetails(subject, pub, priv);
  vapidConfigured = true;
  return true;
}

const SEVERITY_RANK: Record<AlarmSeverity, number> = {
  info: 1,
  warning: 2,
  critical: 3,
};

interface PushSubRow {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  role: string;
  push_enabled: number | null;
  min_severity: AlarmSeverity | null;
  cooldown_sec: number | null;
  last_notified_json: string | null;
}

export async function dispatchAlarmPushNotifications(params: {
  siteId: string;
  siteName: string;
  alarmType: string;
  severity: AlarmSeverity;
  message: string;
}): Promise<{ sent: number; failed: number }> {
  if (!ensureVapidConfigured()) {
    return { sent: 0, failed: 0 };
  }

  const db = getDb();
  const subs = await db.query<PushSubRow>(
    `SELECT ps.id, ps.user_id, ps.endpoint, ps.p256dh, ps.auth, u.role,
            np.push_enabled, np.min_severity, np.cooldown_sec, np.last_notified_json
     FROM push_subscriptions ps
     JOIN users u ON u.id = ps.user_id
     LEFT JOIN notification_preferences np ON np.user_id = ps.user_id
     WHERE u.is_active = 1
       AND (
         u.role IN ('admin', 'technician')
         OR EXISTS (
           SELECT 1 FROM user_site_access usa WHERE usa.user_id = u.id AND usa.site_id = ?
         )
       )`,
    [params.siteId]
  );

  if (subs.length === 0) return { sent: 0, failed: 0 };

  const now = Date.now();
  const cooldownKey = `${params.siteId}:${params.alarmType}`;
  const checkedUsers = new Map<string, boolean>();
  let sent = 0;
  let failed = 0;

  for (const sub of subs) {
    let allowed = checkedUsers.get(sub.user_id);
    if (allowed === undefined) {
      const enabled = sub.push_enabled === null ? true : Boolean(sub.push_enabled);
      const minSev = sub.min_severity || 'warning';
      const cooldownSec = sub.cooldown_sec ?? 300;
      let lastMap: Record<string, number> = {};
      try {
        if (sub.last_notified_json) lastMap = JSON.parse(sub.last_notified_json);
      } catch {
        lastMap = {};
      }
      const lastTs = lastMap[cooldownKey] || 0;
      const passesSeverity = SEVERITY_RANK[params.severity] >= SEVERITY_RANK[minSev];
      const passesCooldown = now - lastTs >= cooldownSec * 1000;
      allowed = enabled && passesSeverity && passesCooldown;
      checkedUsers.set(sub.user_id, allowed);

      if (allowed) {
        lastMap[cooldownKey] = now;
        const jsonStr = JSON.stringify(lastMap);
        if (db.driver === 'mariadb') {
          await db.execute(
            `INSERT INTO notification_preferences (user_id, push_enabled, min_severity, cooldown_sec, last_notified_json)
             VALUES (?, 1, ?, ?, ?)
             ON DUPLICATE KEY UPDATE last_notified_json = VALUES(last_notified_json)`,
            [sub.user_id, minSev, cooldownSec, jsonStr]
          );
        } else {
          await db.execute(
            `INSERT INTO notification_preferences (user_id, push_enabled, min_severity, cooldown_sec, last_notified_json)
             VALUES (?, 1, ?, ?, ?)
             ON CONFLICT(user_id) DO UPDATE SET last_notified_json = excluded.last_notified_json`,
            [sub.user_id, minSev, cooldownSec, jsonStr]
          );
        }
      }
    }

    if (!allowed) continue;

    const payload = JSON.stringify({
      title: `${params.severity === 'critical' ? 'CRITICAL: ' : ''}${params.siteName}`,
      body: params.message,
      severity: params.severity,
      url: `/sites/${params.siteId}`,
      tag: cooldownKey,
    });

    try {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        },
        payload
      );
      sent += 1;
    } catch (err: unknown) {
      failed += 1;
      const statusCode = (err as { statusCode?: number })?.statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await db.execute(`DELETE FROM push_subscriptions WHERE id = ?`, [sub.id]);
      }
    }
  }

  return { sent, failed };
}

export async function sendTestPushToUser(userId: string): Promise<{ sent: number; failed: number; configured: boolean }> {
  if (!ensureVapidConfigured()) {
    return { sent: 0, failed: 0, configured: false };
  }
  const db = getDb();
  const subs = await db.query<{ id: string; endpoint: string; p256dh: string; auth: string }>(
    `SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?`,
    [userId]
  );

  let sent = 0;
  let failed = 0;
  for (const sub of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify({
          title: 'Water Plant Monitor — Test Alert',
          body: 'Push notifications are active and working on this device.',
          severity: 'info',
          url: '/alarms',
          tag: 'test-push',
        })
      );
      sent += 1;
    } catch (err: unknown) {
      failed += 1;
      const statusCode = (err as { statusCode?: number })?.statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await db.execute(`DELETE FROM push_subscriptions WHERE id = ?`, [sub.id]);
      }
    }
  }
  return { sent, failed, configured: true };
}
