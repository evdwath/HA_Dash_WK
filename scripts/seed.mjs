import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { loadEnvFiles } from './env-loader.mjs';

loadEnvFiles();

const driver = (process.env.DB_DRIVER || 'mariadb').toLowerCase() === 'sqlite' ? 'sqlite' : 'mariadb';
const DEV_SITE_API_KEY = 'wp_dev_site01_demo_key_2026';

const SENSOR_TEMPLATES = [
  { key: 'tank_1_level', label: 'Ultrasonic Tank 1', cat: 'water_level', type: 'number', unit: '%', cap: 10000, minW: 30, minC: 15, maxW: null, maxC: null, spike: 1, sort: 10, enabled: 1 },
  { key: 'tank_2_level', label: 'Ultrasonic Tank 2', cat: 'water_level', type: 'number', unit: '%', cap: 10000, minW: 30, minC: 15, maxW: null, maxC: null, spike: 1, sort: 20, enabled: 1 },
  { key: 'pump_state', label: 'VSD Pump Running', cat: 'pump', type: 'boolean', unit: '', cap: null, minW: null, minC: null, maxW: null, maxC: null, spike: 0, sort: 30, enabled: 1 },
  { key: 'pump_power_w', label: 'VSD Pump Power', cat: 'pump', type: 'number', unit: 'W', cap: null, minW: null, minC: null, maxW: 2200, maxC: 2800, spike: 0, sort: 40, enabled: 1 },
  { key: 'pump_energy_kwh', label: 'VSD Pump Energy Total', cat: 'pump', type: 'number', unit: 'kWh', cap: null, minW: null, minC: null, maxW: null, maxC: null, spike: 0, sort: 50, enabled: 1 },
  { key: 'pump_voltage_v', label: 'VSD Supply Voltage', cat: 'pump', type: 'number', unit: 'V', cap: null, minW: 205, minC: null, maxW: 250, maxC: null, spike: 0, sort: 60, enabled: 1 },
  { key: 'pump_current_a', label: 'VSD Pump Current', cat: 'pump', type: 'number', unit: 'A', cap: null, minW: null, minC: null, maxW: 10, maxC: 13, spike: 0, sort: 70, enabled: 1 },
  { key: 'solenoid_inlet', label: 'Inlet Solenoid Valve', cat: 'valve', type: 'boolean', unit: '', cap: null, minW: null, minC: null, maxW: null, maxC: null, spike: 0, sort: 80, enabled: 1 },
  { key: 'solenoid_outlet', label: 'Outlet Solenoid Valve', cat: 'valve', type: 'boolean', unit: '', cap: null, minW: null, minC: null, maxW: null, maxC: null, spike: 0, sort: 90, enabled: 1 },
  { key: 'flood_sensor', label: 'Plant Room Flood Meter', cat: 'flood', type: 'boolean', unit: '', cap: null, minW: null, minC: null, maxW: null, maxC: null, spike: 0, sort: 100, enabled: 1 },
  { key: 'siren_state', label: 'Alarm Siren', cat: 'siren', type: 'boolean', unit: '', cap: null, minW: null, minC: null, maxW: null, maxC: null, spike: 0, sort: 110, enabled: 1 },
  { key: 'water_flow_lpm', label: 'Water Meter Flow Rate', cat: 'water_meter', type: 'number', unit: 'L/min', cap: null, minW: null, minC: null, maxW: 180, maxC: 220, spike: 0, sort: 120, enabled: 0 },
  { key: 'water_total_m3', label: 'Water Meter Totalizer', cat: 'water_meter', type: 'number', unit: 'm³', cap: null, minW: null, minC: null, maxW: null, maxC: null, spike: 0, sort: 130, enabled: 0 },
  { key: 'pressure_bar', label: 'Line Pressure Meter', cat: 'pressure', type: 'number', unit: 'bar', cap: null, minW: 1.5, minC: 0.8, maxW: 5.5, maxC: 6.5, spike: 0, sort: 140, enabled: 0 },
];

function sha256(str) {
  return crypto.createHash('sha256').update(str).digest('hex');
}

async function createAdapter() {
  if (driver === 'sqlite') {
    const dbPath = path.resolve(process.cwd(), process.env.SQLITE_PATH || './data/dev.sqlite');
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(dbPath);
    db.exec('PRAGMA foreign_keys = ON;');
    return {
      driver: 'sqlite',
      async query(sql, params = []) {
        return db.prepare(sql).all(...params);
      },
      async execute(sql, params = []) {
        return db.prepare(sql).run(...params);
      },
      async close() {
        db.close();
      },
    };
  }
  const mysql = await import('mysql2/promise');
  const conn = await mysql.default.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    database: process.env.DB_NAME || 'waterplant_monitor',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
  });
  return {
    driver: 'mariadb',
    async query(sql, params = []) {
      const [rows] = await conn.query(sql, params);
      return rows;
    },
    async execute(sql, params = []) {
      const [res] = await conn.execute(sql, params);
      return res;
    },
    async close() {
      await conn.end();
    },
  };
}

async function run() {
  const db = await createAdapter();
  const now = Date.now();

  // 1. Branding
  const existingBranding = await db.query('SELECT id FROM branding_settings LIMIT 1');
  if (existingBranding.length === 0) {
    await db.execute(
      `INSERT INTO branding_settings (id, company_name, tagline, logo_data_url, accent_color, phone, email, website, address, report_footer, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        'AquaGuard Water Systems',
        'Backup Water Plant Telemetry & Automated Reporting',
        null,
        '#0284c7',
        '+27 11 555 0140',
        'support@aquaguard.example',
        'https://aquaguard.example',
        '14 Industrial Way, Johannesburg',
        'Generated automatically from verified site telemetry. Contact technical support for plant callouts.',
        now,
      ]
    );
  }

  // 2. Demo Client
  let clientRows = await db.query('SELECT id FROM clients WHERE name = ?', ['Site 1 Property Group']);
  let clientId;
  if (clientRows.length === 0) {
    clientId = crypto.randomUUID();
    await db.execute(
      `INSERT INTO clients (id, name, contact_name, contact_email, contact_phone, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [clientId, 'Site 1 Property Group', 'Facility Manager', 'client@waterplant.local', '+27 82 555 0199', 'Initial backup water plant site.', now]
    );
  } else {
    clientId = clientRows[0].id;
  }

  // 3. Users (Admin + Client)
  const adminExisting = await db.query('SELECT id FROM users WHERE email = ?', ['admin@waterplant.local']);
  if (adminExisting.length === 0) {
    const adminHash = await bcrypt.hash('Admin123!', 10);
    await db.execute(
      `INSERT INTO users (id, email, password_hash, full_name, role, client_id, is_active, created_at)
       VALUES (?, ?, ?, ?, 'admin', NULL, 1, ?)`,
      [crypto.randomUUID(), 'admin@waterplant.local', adminHash, 'System Administrator', now]
    );
  }

  let clientUserRows = await db.query('SELECT id FROM users WHERE email = ?', ['client@waterplant.local']);
  let clientUserId;
  if (clientUserRows.length === 0) {
    clientUserId = crypto.randomUUID();
    const clientHash = await bcrypt.hash('Client123!', 10);
    await db.execute(
      `INSERT INTO users (id, email, password_hash, full_name, role, client_id, is_active, created_at)
       VALUES (?, ?, ?, ?, 'client', ?, 1, ?)`,
      [clientUserId, 'client@waterplant.local', clientHash, 'Site 1 Client Viewer', clientId, now]
    );
  } else {
    clientUserId = clientUserRows[0].id;
  }

  // 4. Site #1
  let siteRows = await db.query('SELECT id FROM sites WHERE code = ?', ['SITE-01']);
  let siteId;
  if (siteRows.length === 0) {
    siteId = crypto.randomUUID();
    await db.execute(
      `INSERT INTO sites (id, client_id, name, code, location, timezone, api_key_hash, api_key_prefix, heartbeat_timeout_sec, status, last_seen_at, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'online', ?, 1, ?)`,
      [
        siteId,
        clientId,
        'Backup Water Plant — Main Site',
        'SITE-01',
        'Main Plant Room',
        'Africa/Johannesburg',
        sha256(DEV_SITE_API_KEY),
        DEV_SITE_API_KEY.slice(0, 14),
        180,
        now,
        now,
      ]
    );
  } else {
    siteId = siteRows[0].id;
  }

  // 5. Sensors for Site #1
  const sensorMap = {};
  for (const tmpl of SENSOR_TEMPLATES) {
    const existing = await db.query('SELECT id FROM sensors WHERE site_id = ? AND sensor_key = ?', [siteId, tmpl.key]);
    if (existing.length === 0) {
      const sid = crypto.randomUUID();
      await db.execute(
        `INSERT INTO sensors (id, site_id, sensor_key, label, category, data_type, unit, tank_capacity_l, min_warn, min_crit, max_warn, max_crit, spike_filter_enabled, sort_order, is_enabled, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [sid, siteId, tmpl.key, tmpl.label, tmpl.cat, tmpl.type, tmpl.unit, tmpl.cap, tmpl.minW, tmpl.minC, tmpl.maxW, tmpl.maxC, tmpl.spike, tmpl.sort, tmpl.enabled, now]
      );
      sensorMap[tmpl.key] = sid;
    } else {
      sensorMap[tmpl.key] = existing[0].id;
    }
  }

  // 6. Client site access (hide raw voltage & current from client as demo of admin visibility control)
  const accessExisting = await db.query('SELECT user_id FROM user_site_access WHERE user_id = ? AND site_id = ?', [clientUserId, siteId]);
  if (accessExisting.length === 0) {
    const hiddenIds = [sensorMap['pump_voltage_v'], sensorMap['pump_current_a']].filter(Boolean);
    await db.execute(
      `INSERT INTO user_site_access (user_id, site_id, hidden_sensor_ids_json) VALUES (?, ?, ?)`,
      [clientUserId, siteId, JSON.stringify(hiddenIds)]
    );
  }

  // 7. Seed 48 hours of simulated readings if none exist yet
  const countRows = await db.query('SELECT COUNT(*) AS cnt FROM sensor_readings WHERE site_id = ?', [siteId]);
  const readingCount = Number(countRows[0]?.cnt ?? 0);

  if (readingCount === 0) {
    const intervalMs = 5 * 60 * 1000; // 5 minutes
    const points = 48 * 12; // 48 hours = 576 points
    const startMs = now - points * intervalMs;
    const rollups = new Map();

    let energyKwh = 1420.5;
    let totalM3 = 812.4;
    const latestVals = {};

    if (driver === 'sqlite') await db.execute('BEGIN');

    for (let i = 0; i <= points; i++) {
      const ts = startMs + i * intervalMs;
      const hourOfDay = new Date(ts).getHours();
      const peakDemand = (hourOfDay >= 6 && hourOfDay <= 10) || (hourOfDay >= 17 && hourOfDay <= 21);
      const pumpOn = peakDemand ? (i % 4 !== 0 ? 1 : 0) : (i % 7 === 0 ? 1 : 0);

      const wave = Math.sin(i / 18) * 14;
      const tank1 = Number(Math.max(24, Math.min(96, 74 + wave - (pumpOn ? 3.5 : 0))).toFixed(1));
      const tank2 = Number(Math.max(28, Math.min(95, 78 + Math.cos(i / 20) * 11 - (pumpOn ? 2.8 : 0))).toFixed(1));
      const powerW = pumpOn ? Number((1450 + Math.sin(i / 3) * 180 + (peakDemand ? 190 : 0)).toFixed(0)) : 8;
      const voltageV = Number((231 + Math.sin(i / 9) * 3.5).toFixed(1));
      const currentA = pumpOn ? Number((powerW / voltageV).toFixed(2)) : 0.05;
      energyKwh = Number((energyKwh + (powerW / 1000) * (5 / 60)).toFixed(3));
      const inletOpen = tank1 < 75 ? 1 : 0;
      const outletOpen = pumpOn ? 1 : 0;
      const flowLpm = pumpOn ? Number((68 + Math.sin(i / 4) * 8).toFixed(1)) : 0;
      totalM3 = Number((totalM3 + (flowLpm * 5) / 1000).toFixed(3));
      const pressureBar = pumpOn ? Number((3.6 + Math.sin(i / 5) * 0.25).toFixed(2)) : 0.4;

      const sample = {
        tank_1_level: { num: tank1, bool: null },
        tank_2_level: { num: tank2, bool: null },
        pump_state: { num: pumpOn, bool: pumpOn },
        pump_power_w: { num: powerW, bool: null },
        pump_energy_kwh: { num: energyKwh, bool: null },
        pump_voltage_v: { num: voltageV, bool: null },
        pump_current_a: { num: currentA, bool: null },
        solenoid_inlet: { num: inletOpen, bool: inletOpen },
        solenoid_outlet: { num: outletOpen, bool: outletOpen },
        flood_sensor: { num: 0, bool: 0 },
        siren_state: { num: 0, bool: 0 },
        water_flow_lpm: { num: flowLpm, bool: null },
        water_total_m3: { num: totalM3, bool: null },
        pressure_bar: { num: pressureBar, bool: null },
      };

      const bucketMs = Math.floor(ts / 3600000) * 3600000;

      for (const [key, val] of Object.entries(sample)) {
        const sensorId = sensorMap[key];
        await db.execute(
          `INSERT INTO sensor_readings (site_id, sensor_id, recorded_at, value_num, value_bool, raw_value_num)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [siteId, sensorId, ts, val.num, val.bool, val.num]
        );
        latestVals[key] = { ...val, ts };

        const rKey = `${sensorId}:${bucketMs}`;
        let r = rollups.get(rKey);
        if (!r) {
          r = { siteId, sensorId, bucketMs, min: val.num, max: val.num, sum: 0, count: 0, activeSec: 0 };
          rollups.set(rKey, r);
        }
        r.min = Math.min(r.min, val.num);
        r.max = Math.max(r.max, val.num);
        r.sum += val.num;
        r.count += 1;
        if (val.bool === 1 || (key === 'pump_power_w' && val.num > 50)) {
          r.activeSec += 300;
        }
      }
    }

    for (const r of rollups.values()) {
      await db.execute(
        `INSERT INTO sensor_rollups_hourly (site_id, sensor_id, bucket_ms, min_val, max_val, avg_val, sum_val, sample_count, active_seconds)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [r.siteId, r.sensorId, r.bucketMs, r.min, r.max, r.sum / r.count, r.sum, r.count, r.activeSec]
      );
    }

    for (const [key, val] of Object.entries(latestVals)) {
      await db.execute(
        `UPDATE sensors SET latest_num = ?, latest_bool = ?, latest_at = ? WHERE id = ?`,
        [val.num, val.bool, val.ts, sensorMap[key]]
      );
    }

    // Add 2 historical resolved alarms so the incident log & PDF report look rich
    await db.execute(
      `INSERT INTO alarm_events (id, site_id, sensor_id, alarm_type, severity, status, message, trigger_value, triggered_at, resolved_at, ack_note)
       VALUES (?, ?, ?, 'tank_low', 'warning', 'resolved', 'Ultrasonic Tank 1 dropped below warning threshold (30%)', '27.4%', ?, ?, 'Refilled via municipal inlet valve')`,
      [crypto.randomUUID(), siteId, sensorMap['tank_1_level'], now - 28 * 3600000, now - 26.5 * 3600000]
    );
    await db.execute(
      `INSERT INTO alarm_events (id, site_id, sensor_id, alarm_type, severity, status, message, trigger_value, triggered_at, resolved_at, ack_note)
       VALUES (?, ?, ?, 'site_offline', 'critical', 'resolved', 'Site failed to report within 180s heartbeat window', '4G link drop', ?, ?, 'LTE router reconnected automatically')`,
      [crypto.randomUUID(), siteId, null, now - 16 * 3600000, now - 15.8 * 3600000]
    );

    if (driver === 'sqlite') await db.execute('COMMIT');
    console.log(`[db:seed] Inserted 48h simulated telemetry (${points + 1} intervals) for SITE-01.`);
  }

  await db.close();

  console.log('\n==================================================');
  console.log(' Seed completed successfully!');
  console.log('--------------------------------------------------');
  console.log(' Admin Login  : admin@waterplant.local / Admin123!');
  console.log(' Client Login : client@waterplant.local / Client123!');
  console.log(' Site #1 Code : SITE-01');
  console.log(` Site #1 Key  : ${DEV_SITE_API_KEY}`);
  console.log('==================================================\n');
}

run().catch((err) => {
  console.error('[db:seed] Failed:', err);
  process.exit(1);
});
