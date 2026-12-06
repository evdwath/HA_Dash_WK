import crypto from 'node:crypto';
import { hashToken } from './auth';
import { getDb, type AlarmSeverity, type SensorRow, type SiteRow } from './db';
import { dispatchAlarmPushNotifications } from './push';

export interface IngestReadingInput {
  sensor_key: string;
  value: number | boolean;
  recorded_at?: number;
}

export interface IngestResult {
  siteId: string;
  accepted: number;
  ignoredUnknownSensors: string[];
  spikesFiltered: number;
  alarmsOpened: number;
  alarmsResolved: number;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function toBooleanNum(val: number | boolean): number {
  if (typeof val === 'boolean') return val ? 1 : 0;
  return val > 0 ? 1 : 0;
}

function toNumericVal(val: number | boolean): number {
  if (typeof val === 'boolean') return val ? 1 : 0;
  return val;
}

async function openOrKeepAlarm(params: {
  siteId: string;
  siteName: string;
  sensorId: string | null;
  alarmType: string;
  severity: AlarmSeverity;
  message: string;
  triggerValue: string;
  triggeredAt: number;
}): Promise<boolean> {
  const db = getDb();
  const existing = await db.queryOne<{ id: string }>(
    `SELECT id FROM alarm_events
     WHERE site_id = ? AND alarm_type = ? AND (sensor_id = ? OR (sensor_id IS NULL AND ? IS NULL))
       AND status IN ('active', 'acknowledged')
     LIMIT 1`,
    [params.siteId, params.alarmType, params.sensorId, params.sensorId]
  );

  if (existing) return false;

  await db.execute(
    `INSERT INTO alarm_events (id, site_id, sensor_id, alarm_type, severity, status, message, trigger_value, triggered_at)
     VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
    [
      crypto.randomUUID(),
      params.siteId,
      params.sensorId,
      params.alarmType,
      params.severity,
      params.message,
      params.triggerValue,
      params.triggeredAt,
    ]
  );

  await dispatchAlarmPushNotifications({
    siteId: params.siteId,
    siteName: params.siteName,
    alarmType: params.alarmType,
    severity: params.severity,
    message: params.message,
  });

  return true;
}

async function resolveAlarmsByType(params: {
  siteId: string;
  sensorId: string | null;
  alarmTypes: string[];
  resolvedAt: number;
}): Promise<number> {
  if (params.alarmTypes.length === 0) return 0;
  const db = getDb();
  const placeholders = params.alarmTypes.map(() => '?').join(',');
  const res = await db.execute(
    `UPDATE alarm_events
     SET status = 'resolved', resolved_at = ?
     WHERE site_id = ?
       AND (sensor_id = ? OR (sensor_id IS NULL AND ? IS NULL))
       AND alarm_type IN (${placeholders})
       AND status IN ('active', 'acknowledged')`,
    [params.resolvedAt, params.siteId, params.sensorId, params.sensorId, ...params.alarmTypes]
  );
  return res.changes;
}

export async function recomputeSiteStatus(siteId: string): Promise<'online' | 'warning' | 'alarm'> {
  const db = getDb();
  const counts = await db.queryOne<{ crit_cnt: number; warn_cnt: number }>(
    `SELECT
       SUM(CASE WHEN severity = 'critical' THEN 1 ELSE 0 END) AS crit_cnt,
       SUM(CASE WHEN severity = 'warning' THEN 1 ELSE 0 END) AS warn_cnt
     FROM alarm_events
     WHERE site_id = ? AND status IN ('active', 'acknowledged')`,
    [siteId]
  );
  const nextStatus: 'online' | 'warning' | 'alarm' =
    Number(counts?.crit_cnt ?? 0) > 0
      ? 'alarm'
      : Number(counts?.warn_cnt ?? 0) > 0
      ? 'warning'
      : 'online';

  await db.execute(`UPDATE sites SET status = ? WHERE id = ?`, [nextStatus, siteId]);
  return nextStatus;
}

export async function processIngestBatch(
  rawApiKey: string,
  readings: IngestReadingInput[]
): Promise<IngestResult | null> {
  const db = getDb();
  const site = await db.queryOne<SiteRow>(
    `SELECT * FROM sites WHERE api_key_hash = ? AND is_active = 1`,
    [hashToken(rawApiKey)]
  );
  if (!site) return null;

  const sensors = await db.query<SensorRow>(
    `SELECT * FROM sensors WHERE site_id = ?`,
    [site.id]
  );
  const sensorByKey = new Map<string, SensorRow>();
  for (const s of sensors) {
    sensorByKey.set(s.sensor_key, s);
  }

  const now = Date.now();
  const sorted = [...readings]
    .map((r) => ({
      ...r,
      recorded_at: r.recorded_at && r.recorded_at > 1_000_000_000_000 ? Math.floor(r.recorded_at) : now,
    }))
    .sort((a, b) => a.recorded_at - b.recorded_at);

  let accepted = 0;
  let spikesFiltered = 0;
  let alarmsOpened = 0;
  let alarmsResolved = 0;
  const ignoredSet = new Set<string>();
  const latestBySensor = new Map<string, { sensor: SensorRow; num: number; bool: number | null; ts: number }>();

  // Cache recent numeric values per sensor for ultrasonic spike rejection
  const recentCache = new Map<string, number[]>();

  for (const item of sorted) {
    const sensor = sensorByKey.get(item.sensor_key);
    if (!sensor) {
      ignoredSet.add(item.sensor_key);
      continue;
    }

    const rawNum = toNumericVal(item.value);
    const valBool = sensor.data_type === 'boolean' ? toBooleanNum(item.value) : null;
    let filteredNum = rawNum;

    if (sensor.data_type === 'number' && sensor.spike_filter_enabled) {
      let recent = recentCache.get(sensor.id);
      if (!recent) {
        const rows = await db.query<{ value_num: number }>(
          `SELECT value_num FROM sensor_readings
           WHERE site_id = ? AND sensor_id = ? AND value_num IS NOT NULL
           ORDER BY recorded_at DESC LIMIT 5`,
          [site.id, sensor.id]
        );
        recent = rows.map((r) => Number(r.value_num));
        recentCache.set(sensor.id, recent);
      }

      if (recent.length >= 3) {
        const med = median(recent);
        if (Math.abs(rawNum - med) > 25) {
          filteredNum = Number(med.toFixed(2));
          spikesFiltered += 1;
        }
      }
      recent.unshift(filteredNum);
      if (recent.length > 5) recent.pop();
    }

    await db.execute(
      `INSERT INTO sensor_readings (site_id, sensor_id, recorded_at, value_num, value_bool, raw_value_num)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [site.id, sensor.id, item.recorded_at, filteredNum, valBool, rawNum]
    );

    const prevLatest = latestBySensor.get(sensor.id);
    const prevTs = prevLatest?.ts ?? sensor.latest_at ?? 0;
    const elapsedSec = prevTs > 0 && item.recorded_at > prevTs
      ? Math.min(3600, Math.round((item.recorded_at - prevTs) / 1000))
      : 60;
    const isActiveSample =
      (sensor.data_type === 'boolean' && valBool === 1) ||
      (sensor.sensor_key === 'pump_power_w' && filteredNum > 50);

    const bucketMs = Math.floor(item.recorded_at / 3600000) * 3600000;
    await db.upsertRollupHour({
      siteId: site.id,
      sensorId: sensor.id,
      bucketMs,
      val: filteredNum,
      activeSecondsDelta: isActiveSample ? elapsedSec : 0,
    });

    if (!prevLatest || item.recorded_at >= prevLatest.ts) {
      latestBySensor.set(sensor.id, {
        sensor,
        num: filteredNum,
        bool: valBool,
        ts: item.recorded_at,
      });
    }

    accepted += 1;
  }

  // Update sensor latest values and evaluate alarm rules on latest reading per sensor
  for (const { sensor, num, bool, ts } of latestBySensor.values()) {
    if (!sensor.latest_at || ts >= sensor.latest_at) {
      await db.execute(
        `UPDATE sensors SET latest_num = ?, latest_bool = ?, latest_at = ? WHERE id = ?`,
        [num, bool, ts, sensor.id]
      );
    }

    if (!sensor.is_enabled) continue;

    // 1. Flood sensor (Critical)
    if (sensor.category === 'flood') {
      if (bool === 1) {
        if (
          await openOrKeepAlarm({
            siteId: site.id,
            siteName: site.name,
            sensorId: sensor.id,
            alarmType: 'flood_detected',
            severity: 'critical',
            message: `${sensor.label} triggered! Water detected in plant room.`,
            triggerValue: 'FLOOD',
            triggeredAt: ts,
          })
        ) {
          alarmsOpened += 1;
        }
      } else {
        alarmsResolved += await resolveAlarmsByType({
          siteId: site.id,
          sensorId: sensor.id,
          alarmTypes: ['flood_detected'],
          resolvedAt: ts,
        });
      }
    }

    // 2. Siren active (Critical)
    if (sensor.category === 'siren') {
      if (bool === 1) {
        if (
          await openOrKeepAlarm({
            siteId: site.id,
            siteName: site.name,
            sensorId: sensor.id,
            alarmType: 'siren_active',
            severity: 'critical',
            message: `${sensor.label} is sounding on site.`,
            triggerValue: 'ACTIVE',
            triggeredAt: ts,
          })
        ) {
          alarmsOpened += 1;
        }
      } else {
        alarmsResolved += await resolveAlarmsByType({
          siteId: site.id,
          sensorId: sensor.id,
          alarmTypes: ['siren_active'],
          resolvedAt: ts,
        });
      }
    }

    // 3. Numeric thresholds (Water levels, Pump power/current, Pressure)
    if (sensor.data_type === 'number') {
      if (sensor.min_crit !== null && num <= sensor.min_crit) {
        await resolveAlarmsByType({ siteId: site.id, sensorId: sensor.id, alarmTypes: ['threshold_low_warn'], resolvedAt: ts });
        if (
          await openOrKeepAlarm({
            siteId: site.id,
            siteName: site.name,
            sensorId: sensor.id,
            alarmType: 'threshold_low_crit',
            severity: 'critical',
            message: `${sensor.label} critically low (${num}${sensor.unit} <= ${sensor.min_crit}${sensor.unit})`,
            triggerValue: `${num}${sensor.unit}`,
            triggeredAt: ts,
          })
        ) {
          alarmsOpened += 1;
        }
      } else if (sensor.min_warn !== null && num <= sensor.min_warn) {
        await resolveAlarmsByType({ siteId: site.id, sensorId: sensor.id, alarmTypes: ['threshold_low_crit'], resolvedAt: ts });
        if (
          await openOrKeepAlarm({
            siteId: site.id,
            siteName: site.name,
            sensorId: sensor.id,
            alarmType: 'threshold_low_warn',
            severity: 'warning',
            message: `${sensor.label} below warning level (${num}${sensor.unit} <= ${sensor.min_warn}${sensor.unit})`,
            triggerValue: `${num}${sensor.unit}`,
            triggeredAt: ts,
          })
        ) {
          alarmsOpened += 1;
        }
      } else {
        alarmsResolved += await resolveAlarmsByType({
          siteId: site.id,
          sensorId: sensor.id,
          alarmTypes: ['threshold_low_crit', 'threshold_low_warn'],
          resolvedAt: ts,
        });
      }

      if (sensor.max_crit !== null && num >= sensor.max_crit) {
        await resolveAlarmsByType({ siteId: site.id, sensorId: sensor.id, alarmTypes: ['threshold_high_warn'], resolvedAt: ts });
        if (
          await openOrKeepAlarm({
            siteId: site.id,
            siteName: site.name,
            sensorId: sensor.id,
            alarmType: 'threshold_high_crit',
            severity: 'critical',
            message: `${sensor.label} critically high (${num}${sensor.unit} >= ${sensor.max_crit}${sensor.unit})`,
            triggerValue: `${num}${sensor.unit}`,
            triggeredAt: ts,
          })
        ) {
          alarmsOpened += 1;
        }
      } else if (sensor.max_warn !== null && num >= sensor.max_warn) {
        await resolveAlarmsByType({ siteId: site.id, sensorId: sensor.id, alarmTypes: ['threshold_high_crit'], resolvedAt: ts });
        if (
          await openOrKeepAlarm({
            siteId: site.id,
            siteName: site.name,
            sensorId: sensor.id,
            alarmType: 'threshold_high_warn',
            severity: 'warning',
            message: `${sensor.label} above warning limit (${num}${sensor.unit} >= ${sensor.max_warn}${sensor.unit})`,
            triggerValue: `${num}${sensor.unit}`,
            triggeredAt: ts,
          })
        ) {
          alarmsOpened += 1;
        }
      } else {
        alarmsResolved += await resolveAlarmsByType({
          siteId: site.id,
          sensorId: sensor.id,
          alarmTypes: ['threshold_high_crit', 'threshold_high_warn'],
          resolvedAt: ts,
        });
      }
    }
  }

  // Update heartbeat & resolve any offline alarm
  await db.execute(`UPDATE sites SET last_seen_at = ? WHERE id = ?`, [now, site.id]);
  alarmsResolved += await resolveAlarmsByType({
    siteId: site.id,
    sensorId: null,
    alarmTypes: ['site_offline'],
    resolvedAt: now,
  });

  await recomputeSiteStatus(site.id);

  return {
    siteId: site.id,
    accepted,
    ignoredUnknownSensors: Array.from(ignoredSet),
    spikesFiltered,
    alarmsOpened,
    alarmsResolved,
  };
}
