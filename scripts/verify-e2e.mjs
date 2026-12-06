import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { loadEnvFiles } from './env-loader.mjs';

loadEnvFiles();

const TEST_PORT = 3099;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const SITE_API_KEY = 'wp_dev_site01_demo_key_2026';
const CRON_SECRET = process.env.CRON_SECRET || 'dev_cron_secret_token_2026';

async function waitForServer(timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return;
    } catch {
      // waiting
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error('Server failed to start within timeout');
}

async function login(email, password) {
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200, `Expected 200 on login for ${email}, got ${res.status}`);
  const setCookie = res.headers.get('set-cookie');
  assert.ok(setCookie, 'Expected Set-Cookie header on login');
  const cookie = setCookie.split(';')[0];
  return cookie;
}

async function runTests() {
  // 1. Health
  const healthRes = await fetch(`${BASE_URL}/api/health`);
  assert.equal(healthRes.status, 200);
  const healthJson = await healthRes.json();
  assert.equal(healthJson.ok, true);
  console.log('✓ GET /api/health -> ok:true, driver:', healthJson.driver);

  // 2. Login Admin & Client
  const adminCookie = await login('admin@waterplant.local', 'Admin123!');
  const clientCookie = await login('client@waterplant.local', 'Client123!');
  console.log('✓ Admin & Client login succeeded');

  // 3. RBAC check on Admin endpoints
  const clientAdminBrand = await fetch(`${BASE_URL}/api/admin/branding`, {
    headers: { Cookie: clientCookie },
  });
  assert.equal(clientAdminBrand.status, 403, 'Client should get 403 on /api/admin/branding');
  const clientAdminUsers = await fetch(`${BASE_URL}/api/admin/users`, {
    headers: { Cookie: clientCookie },
  });
  assert.equal(clientAdminUsers.status, 403, 'Client should get 403 on /api/admin/users');
  console.log('✓ RBAC blocks client access to admin APIs (403)');

  // 4. Client sensor hiding check
  const clientLive = await fetch(`${BASE_URL}/api/dashboard/live`, {
    headers: { Cookie: clientCookie },
  });
  assert.equal(clientLive.status, 200);
  const clientLiveJson = await clientLive.json();
  assert.equal(clientLiveJson.sites.length, 1);
  const siteId = clientLiveJson.sites[0].id;
  const clientKeys = new Set(clientLiveJson.sites[0].sensors.map((s) => s.sensor_key));
  assert.ok(clientKeys.has('tank_1_level'), 'Client should see tank_1_level');
  assert.ok(!clientKeys.has('pump_voltage_v'), 'Client must NOT see hidden pump_voltage_v');
  assert.ok(!clientKeys.has('pump_current_a'), 'Client must NOT see hidden pump_current_a');
  console.log('✓ Client dashboard filters out admin-hidden sensors');

  // 5. Ingest batch: ultrasonic spike filtering + flood critical alarm
  const now = Date.now();
  const ingestRes = await fetch(`${BASE_URL}/api/v1/ingest`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${SITE_API_KEY}`,
    },
    body: JSON.stringify({
      sent_at: now,
      readings: [
        { sensor_key: 'tank_1_level', value: 1.5, recorded_at: now }, // spike (>25% jump vs ~70%)
        { sensor_key: 'flood_sensor', value: true, recorded_at: now }, // critical flood alarm
      ],
    }),
  });
  assert.equal(ingestRes.status, 200);
  const ingestJson = await ingestRes.json();
  assert.equal(ingestJson.accepted, 2);
  assert.equal(ingestJson.spikesFiltered, 1, 'Expected ultrasonic spike to be filtered');
  assert.ok(ingestJson.alarmsOpened >= 1, 'Expected flood alarm to open');
  console.log('✓ POST /api/v1/ingest filtered ultrasonic spike and opened flood alarm');

  // Verify alarm appears in /api/alarms
  const alarmsRes = await fetch(`${BASE_URL}/api/alarms?status=active`, {
    headers: { Cookie: adminCookie },
  });
  assert.equal(alarmsRes.status, 200);
  const alarmsJson = await alarmsRes.json();
  assert.ok(
    alarmsJson.alarms.some((a) => a.alarm_type === 'flood_detected'),
    'Expected flood_detected in active alarms'
  );
  console.log('✓ GET /api/alarms returned active flood_detected alarm');

  // Clear flood sensor so DB returns to healthy state
  const clearRes = await fetch(`${BASE_URL}/api/v1/ingest`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${SITE_API_KEY}`,
    },
    body: JSON.stringify({
      readings: [{ sensor_key: 'flood_sensor', value: false, recorded_at: now + 1000 }],
    }),
  });
  assert.equal(clearRes.status, 200);

  // 6. Cron tick
  const cronRes = await fetch(`${BASE_URL}/api/cron/tick`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${CRON_SECRET}` },
  });
  assert.equal(cronRes.status, 200);
  const cronJson = await cronRes.json();
  assert.equal(cronJson.ok, true);
  console.log('✓ POST /api/cron/tick succeeded');

  // 7. Branded PDF report
  const reportBody = JSON.stringify({
    siteId,
    from: now - 48 * 3600000,
    to: now + 2000,
    interval: '1h',
    sections: { kpis: true, charts: true, sensorTable: true, alarms: true },
  });

  const pdfRes = await fetch(`${BASE_URL}/api/reports/pdf`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: clientCookie },
    body: reportBody,
  });
  assert.equal(pdfRes.status, 200);
  const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
  assert.equal(pdfBuf.subarray(0, 5).toString('ascii'), '%PDF-', 'Expected valid PDF header');
  console.log(`✓ POST /api/reports/pdf generated valid PDF (${pdfBuf.length} bytes)`);

  // 8. Excel report
  const xlsRes = await fetch(`${BASE_URL}/api/reports/excel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: clientCookie },
    body: reportBody,
  });
  assert.equal(xlsRes.status, 200);
  const xlsBuf = Buffer.from(await xlsRes.arrayBuffer());
  assert.equal(xlsBuf.subarray(0, 2).toString('ascii'), 'PK', 'Expected valid XLSX zip magic bytes');
  console.log(`✓ POST /api/reports/excel generated valid XLSX (${xlsBuf.length} bytes)`);

  // 9. CSV report
  const csvRes = await fetch(`${BASE_URL}/api/reports/csv`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: clientCookie },
    body: reportBody,
  });
  assert.equal(csvRes.status, 200);
  const csvText = await csvRes.text();
  assert.ok(csvText.includes('timestamp_utc'), 'Expected CSV header row');
  assert.ok(!csvText.includes('pump_voltage_v'), 'Client CSV must exclude admin-hidden pump_voltage_v');
  console.log('✓ POST /api/reports/csv generated valid CSV respecting client permissions');
}

async function main() {
  const child = spawn(process.execPath, ['server.js'], {
    env: { ...process.env, NODE_ENV: 'production', PORT: String(TEST_PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  child.stdout.on('data', (d) => process.stdout.write(`[server] ${d}`));
  child.stderr.on('data', (d) => process.stderr.write(`[server:err] ${d}`));

  try {
    await waitForServer();
    await runTests();
    console.log('\nAll E2E verification checks passed!');
  } finally {
    child.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error('\nVerification failed:', err);
  process.exit(1);
});
