import { loadEnvFiles } from './env-loader.mjs';

loadEnvFiles();

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(`--${name}`);
  if (idx !== -1 && args[idx + 1]) return args[idx + 1];
  return fallback;
}
function hasFlag(name) {
  return args.includes(`--${name}`);
}

const BASE_URL = getArg('url', 'http://127.0.0.1:3000').replace(/\/$/, '');
const API_KEY = getArg('key', 'wp_dev_site01_demo_key_2026');
const ONCE = hasFlag('once');
const TRIGGER_FLOOD = hasFlag('trigger-flood');
const TRIGGER_SIREN = hasFlag('trigger-siren');
const SPIKE = hasFlag('spike');
const INTERVAL_SEC = Number(getArg('interval', '15'));

let tick = 0;
let energyKwh = 1438.2;

async function sendBatch() {
  tick += 1;
  const now = Date.now();
  const pumpOn = tick % 3 !== 0;
  const tank1 = SPIKE ? 2.5 : Number((68 + Math.sin(tick / 2) * 8).toFixed(1));
  const tank2 = Number((73 + Math.cos(tick / 2) * 6).toFixed(1));
  const powerW = pumpOn ? Number((1520 + Math.sin(tick) * 140).toFixed(0)) : 7;
  const voltageV = Number((231.5 + Math.cos(tick) * 2.1).toFixed(1));
  const currentA = pumpOn ? Number((powerW / voltageV).toFixed(2)) : 0.04;
  energyKwh = Number((energyKwh + (powerW / 1000) * (INTERVAL_SEC / 3600)).toFixed(4));

  const payload = {
    sent_at: now,
    readings: [
      { sensor_key: 'tank_1_level', value: tank1, recorded_at: now },
      { sensor_key: 'tank_2_level', value: tank2, recorded_at: now },
      { sensor_key: 'pump_state', value: pumpOn, recorded_at: now },
      { sensor_key: 'pump_power_w', value: powerW, recorded_at: now },
      { sensor_key: 'pump_energy_kwh', value: energyKwh, recorded_at: now },
      { sensor_key: 'pump_voltage_v', value: voltageV, recorded_at: now },
      { sensor_key: 'pump_current_a', value: currentA, recorded_at: now },
      { sensor_key: 'solenoid_inlet', value: tank1 < 75, recorded_at: now },
      { sensor_key: 'solenoid_outlet', value: pumpOn, recorded_at: now },
      { sensor_key: 'flood_sensor', value: TRIGGER_FLOOD, recorded_at: now },
      { sensor_key: 'siren_state', value: TRIGGER_SIREN || TRIGGER_FLOOD, recorded_at: now },
    ],
  };

  const res = await fetch(`${BASE_URL}/api/v1/ingest`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${API_KEY}`,
    },
    body: JSON.stringify(payload),
  });

  const text = await res.text();
  if (!res.ok) {
    console.error(`[simulate:ha] Error ${res.status}: ${text}`);
  } else {
    console.log(`[simulate:ha] Pushed ${payload.readings.length} readings -> ${text}`);
  }
}

async function main() {
  console.log(`[simulate:ha] Target: ${BASE_URL}/api/v1/ingest`);
  await sendBatch();
  if (ONCE) return;
  setInterval(() => {
    sendBatch().catch((err) => console.error('[simulate:ha] Network error:', err.message));
  }, INTERVAL_SEC * 1000);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
