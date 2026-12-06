import { getDb, type SensorRow } from './db';

export type HistoryInterval = 'raw' | '5m' | '1h' | '1d';

export interface HistorySeriesPoint {
  ts: number;
  val: number;
}

export interface SensorHistorySeries {
  sensor_id: string;
  sensor_key: string;
  label: string;
  category: string;
  data_type: string;
  unit: string;
  points: HistorySeriesPoint[];
}

export async function querySensorHistory(params: {
  siteId: string;
  sensors: SensorRow[];
  from: number;
  to: number;
  interval: HistoryInterval;
}): Promise<SensorHistorySeries[]> {
  const db = getDb();
  const { siteId, sensors, from, to, interval } = params;
  if (sensors.length === 0) return [];

  const sensorIds = sensors.map((s) => s.id);
  const placeholders = sensorIds.map(() => '?').join(',');
  const seriesMap = new Map<string, HistorySeriesPoint[]>();
  for (const s of sensors) seriesMap.set(s.id, []);

  if (interval === '1h' || interval === '1d') {
    const startBucket = Math.floor(from / 3600000) * 3600000;
    const rows = await db.query<{
      sensor_id: string;
      bucket_ms: number;
      avg_val: number | null;
      sum_val: number;
      sample_count: number;
    }>(
      `SELECT sensor_id, bucket_ms, avg_val, sum_val, sample_count
       FROM sensor_rollups_hourly
       WHERE site_id = ? AND sensor_id IN (${placeholders}) AND bucket_ms >= ? AND bucket_ms <= ?
       ORDER BY bucket_ms ASC`,
      [siteId, ...sensorIds, startBucket, to]
    );

    if (interval === '1h') {
      for (const r of rows) {
        const val = r.avg_val !== null ? Number(r.avg_val) : 0;
        seriesMap.get(r.sensor_id)?.push({
          ts: Number(r.bucket_ms),
          val: Number(val.toFixed(3)),
        });
      }
    } else {
      // Aggregate hourly rollups into 1d buckets in JS cleanly for both MariaDB & SQLite
      const dayAgg = new Map<string, { sum: number; count: number; ts: number; sensorId: string }>();
      for (const r of rows) {
        const dayMs = Math.floor(Number(r.bucket_ms) / 86400000) * 86400000;
        const key = `${r.sensor_id}:${dayMs}`;
        const cur = dayAgg.get(key) || { sum: 0, count: 0, ts: dayMs, sensorId: r.sensor_id };
        cur.sum += Number(r.sum_val || 0);
        cur.count += Number(r.sample_count || 0);
        dayAgg.set(key, cur);
      }
      for (const d of dayAgg.values()) {
        if (d.count > 0) {
          seriesMap.get(d.sensorId)?.push({
            ts: d.ts,
            val: Number((d.sum / d.count).toFixed(3)),
          });
        }
      }
    }
  } else {
    const rows = await db.query<{
      sensor_id: string;
      recorded_at: number;
      value_num: number | null;
      value_bool: number | null;
    }>(
      `SELECT sensor_id, recorded_at, value_num, value_bool
       FROM sensor_readings
       WHERE site_id = ? AND sensor_id IN (${placeholders}) AND recorded_at >= ? AND recorded_at <= ?
       ORDER BY recorded_at ASC
       LIMIT 25000`,
      [siteId, ...sensorIds, from, to]
    );

    if (interval === 'raw') {
      for (const r of rows) {
        const val = r.value_num !== null ? Number(r.value_num) : Number(r.value_bool ?? 0);
        seriesMap.get(r.sensor_id)?.push({ ts: Number(r.recorded_at), val: Number(val.toFixed(3)) });
      }
    } else {
      // 5m bucket aggregation
      const bucketMsSize = 5 * 60 * 1000;
      const bucketMap = new Map<string, { sum: number; count: number; ts: number; sensorId: string }>();
      for (const r of rows) {
        const b = Math.floor(Number(r.recorded_at) / bucketMsSize) * bucketMsSize;
        const val = r.value_num !== null ? Number(r.value_num) : Number(r.value_bool ?? 0);
        const key = `${r.sensor_id}:${b}`;
        const cur = bucketMap.get(key) || { sum: 0, count: 0, ts: b, sensorId: r.sensor_id };
        cur.sum += val;
        cur.count += 1;
        bucketMap.set(key, cur);
      }
      for (const b of bucketMap.values()) {
        seriesMap.get(b.sensorId)?.push({
          ts: b.ts,
          val: Number((b.sum / b.count).toFixed(3)),
        });
      }
    }
  }

  return sensors.map((s) => ({
    sensor_id: s.id,
    sensor_key: s.sensor_key,
    label: s.label,
    category: s.category,
    data_type: s.data_type,
    unit: s.unit,
    points: (seriesMap.get(s.id) || []).sort((a, b) => a.ts - b.ts),
  }));
}
