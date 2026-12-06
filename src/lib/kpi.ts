import { getDb, type SensorRow } from './db';

export interface SiteKpis {
  from: number;
  to: number;
  uptime_pct: number;
  pump_runtime_hours: number;
  pump_starts: number;
  energy_kwh: number;
  water_pumped_m3: number | null;
  avg_pressure_bar: number | null;
  tank_summaries: Array<{
    sensor_id: string;
    sensor_key: string;
    label: string;
    capacity_l: number | null;
    latest_pct: number | null;
    latest_litres: number | null;
    min_pct: number | null;
    avg_pct: number | null;
    max_pct: number | null;
  }>;
  sensor_stats: Array<{
    sensor_id: string;
    sensor_key: string;
    label: string;
    category: string;
    unit: string;
    data_type: string;
    min_val: number | null;
    avg_val: number | null;
    max_val: number | null;
    latest_val: string;
  }>;
}

export async function computeSiteKpis(
  siteId: string,
  sensors: SensorRow[],
  from: number,
  to: number
): Promise<SiteKpis> {
  const db = getDb();
  const enabledSensors = sensors.filter((s) => s.is_enabled === 1);
  const sensorIds = enabledSensors.map((s) => s.id);

  const statsMap = new Map<string, { min: number | null; max: number | null; avg: number | null; activeSec: number }>();

  if (sensorIds.length > 0) {
    const placeholders = sensorIds.map(() => '?').join(',');
    const rollupRows = await db.query<{
      sensor_id: string;
      min_v: number | null;
      max_v: number | null;
      sum_v: number;
      cnt: number;
      active_sec: number;
    }>(
      `SELECT sensor_id,
              MIN(min_val) AS min_v,
              MAX(max_val) AS max_v,
              SUM(sum_val) AS sum_v,
              SUM(sample_count) AS cnt,
              SUM(active_seconds) AS active_sec
       FROM sensor_rollups_hourly
       WHERE site_id = ? AND sensor_id IN (${placeholders}) AND bucket_ms >= ? AND bucket_ms <= ?
       GROUP BY sensor_id`,
      [siteId, ...sensorIds, Math.floor(from / 3600000) * 3600000, to]
    );

    for (const r of rollupRows) {
      const cnt = Number(r.cnt || 0);
      statsMap.set(r.sensor_id, {
        min: r.min_v !== null ? Number(r.min_v) : null,
        max: r.max_v !== null ? Number(r.max_v) : null,
        avg: cnt > 0 ? Number(r.sum_v) / cnt : null,
        activeSec: Number(r.active_sec || 0),
      });
    }
  }

  // Pump starts from pump_state readings in range
  const pumpStateSensor = enabledSensors.find((s) => s.sensor_key === 'pump_state');
  let pumpStarts = 0;
  let pumpRuntimeHours = 0;
  if (pumpStateSensor) {
    const st = statsMap.get(pumpStateSensor.id);
    if (st) pumpRuntimeHours = Number((st.activeSec / 3600).toFixed(2));

    const boolRows = await db.query<{ value_bool: number }>(
      `SELECT value_bool FROM sensor_readings
       WHERE site_id = ? AND sensor_id = ? AND recorded_at >= ? AND recorded_at <= ?
       ORDER BY recorded_at ASC`,
      [siteId, pumpStateSensor.id, from, to]
    );
    let prev = 0;
    for (const row of boolRows) {
      const cur = Number(row.value_bool || 0);
      if (prev === 0 && cur === 1) pumpStarts += 1;
      prev = cur;
    }
  } else {
    const pumpPowerSensor = enabledSensors.find((s) => s.sensor_key === 'pump_power_w');
    if (pumpPowerSensor) {
      const st = statsMap.get(pumpPowerSensor.id);
      if (st) pumpRuntimeHours = Number((st.activeSec / 3600).toFixed(2));
    }
  }

  // Energy kWh delta
  let energyKwh = 0;
  const energySensor = enabledSensors.find((s) => s.sensor_key === 'pump_energy_kwh');
  if (energySensor) {
    const st = statsMap.get(energySensor.id);
    if (st && st.min !== null && st.max !== null) {
      energyKwh = Number(Math.max(0, st.max - st.min).toFixed(2));
    }
  } else {
    const powerSensor = enabledSensors.find((s) => s.sensor_key === 'pump_power_w');
    if (powerSensor) {
      const st = statsMap.get(powerSensor.id);
      if (st?.avg) {
        energyKwh = Number(((st.avg / 1000) * pumpRuntimeHours).toFixed(2));
      }
    }
  }

  // Optional water meter totalizer delta
  let waterPumpedM3: number | null = null;
  const waterTotalSensor = enabledSensors.find((s) => s.sensor_key === 'water_total_m3');
  if (waterTotalSensor) {
    const st = statsMap.get(waterTotalSensor.id);
    if (st && st.min !== null && st.max !== null) {
      waterPumpedM3 = Number(Math.max(0, st.max - st.min).toFixed(2));
    }
  }

  // Optional pressure average
  let avgPressureBar: number | null = null;
  const pressureSensor = enabledSensors.find((s) => s.sensor_key === 'pressure_bar');
  if (pressureSensor) {
    const st = statsMap.get(pressureSensor.id);
    if (st && st.avg !== null) {
      avgPressureBar = Number(st.avg.toFixed(2));
    }
  }

  // Uptime % from site_offline alarms overlapping [from, to]
  const totalWindowMs = Math.max(1, to - from);
  const offlineAlarms = await db.query<{ triggered_at: number; resolved_at: number | null }>(
    `SELECT triggered_at, resolved_at FROM alarm_events
     WHERE site_id = ? AND alarm_type = 'site_offline'
       AND triggered_at <= ? AND (resolved_at IS NULL OR resolved_at >= ?)`,
    [siteId, to, from]
  );
  let offlineMs = 0;
  for (const a of offlineAlarms) {
    const start = Math.max(from, Number(a.triggered_at));
    const end = Math.min(to, a.resolved_at ? Number(a.resolved_at) : to);
    if (end > start) offlineMs += end - start;
  }
  const uptimePct = Number(Math.max(0, Math.min(100, ((totalWindowMs - offlineMs) / totalWindowMs) * 100)).toFixed(2));

  const tankSummaries = enabledSensors
    .filter((s) => s.category === 'water_level')
    .map((s) => {
      const st = statsMap.get(s.id);
      const latestPct = s.latest_num !== null ? Number(s.latest_num.toFixed(1)) : null;
      const latestLitres =
        latestPct !== null && s.tank_capacity_l !== null
          ? Math.round((latestPct / 100) * s.tank_capacity_l)
          : null;
      return {
        sensor_id: s.id,
        sensor_key: s.sensor_key,
        label: s.label,
        capacity_l: s.tank_capacity_l,
        latest_pct: latestPct,
        latest_litres: latestLitres,
        min_pct: st?.min !== null && st?.min !== undefined ? Number(st.min.toFixed(1)) : null,
        avg_pct: st?.avg !== null && st?.avg !== undefined ? Number(st.avg.toFixed(1)) : null,
        max_pct: st?.max !== null && st?.max !== undefined ? Number(st.max.toFixed(1)) : null,
      };
    });

  const sensorStats = enabledSensors.map((s) => {
    const st = statsMap.get(s.id);
    const latestVal =
      s.data_type === 'boolean'
        ? s.latest_bool === 1
          ? 'Active / Open'
          : s.latest_bool === 0
          ? 'Clear / Closed'
          : 'N/A'
        : s.latest_num !== null
        ? `${Number(s.latest_num.toFixed(2))} ${s.unit}`.trim()
        : 'N/A';

    return {
      sensor_id: s.id,
      sensor_key: s.sensor_key,
      label: s.label,
      category: s.category,
      unit: s.unit,
      data_type: s.data_type,
      min_val: st?.min !== null && st?.min !== undefined ? Number(st.min.toFixed(2)) : null,
      avg_val: st?.avg !== null && st?.avg !== undefined ? Number(st.avg.toFixed(2)) : null,
      max_val: st?.max !== null && st?.max !== undefined ? Number(st.max.toFixed(2)) : null,
      latest_val: latestVal,
    };
  });

  return {
    from,
    to,
    uptime_pct: uptimePct,
    pump_runtime_hours: pumpRuntimeHours,
    pump_starts: pumpStarts,
    energy_kwh: energyKwh,
    water_pumped_m3: waterPumpedM3,
    avg_pressure_bar: avgPressureBar,
    tank_summaries: tankSummaries,
    sensor_stats: sensorStats,
  };
}
