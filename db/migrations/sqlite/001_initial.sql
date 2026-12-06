-- Water Plant Monitor - SQLite Initial Schema (Local Dev & Testing)

CREATE TABLE IF NOT EXISTS branding_settings (
  id TEXT NOT NULL PRIMARY KEY,
  company_name TEXT NOT NULL DEFAULT 'AquaGuard Telemetry',
  tagline TEXT NOT NULL DEFAULT 'Backup Water Plant Monitoring & Reporting',
  logo_data_url TEXT NULL,
  accent_color TEXT NOT NULL DEFAULT '#0284c7',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  report_footer TEXT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS clients (
  id TEXT NOT NULL PRIMARY KEY,
  name TEXT NOT NULL,
  contact_name TEXT NOT NULL DEFAULT '',
  contact_email TEXT NOT NULL DEFAULT '',
  contact_phone TEXT NOT NULL DEFAULT '',
  notes TEXT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT NOT NULL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'client',
  client_id TEXT NULL REFERENCES clients(id) ON DELETE SET NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  last_login_at INTEGER NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_client ON users(client_id);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT NOT NULL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS sites (
  id TEXT NOT NULL PRIMARY KEY,
  client_id TEXT NULL REFERENCES clients(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  location TEXT NOT NULL DEFAULT '',
  timezone TEXT NOT NULL DEFAULT 'Africa/Johannesburg',
  api_key_hash TEXT NOT NULL UNIQUE,
  api_key_prefix TEXT NOT NULL,
  heartbeat_timeout_sec INTEGER NOT NULL DEFAULT 180,
  status TEXT NOT NULL DEFAULT 'offline',
  last_seen_at INTEGER NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sites_client ON sites(client_id);

CREATE TABLE IF NOT EXISTS sensors (
  id TEXT NOT NULL PRIMARY KEY,
  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  sensor_key TEXT NOT NULL,
  label TEXT NOT NULL,
  category TEXT NOT NULL,
  data_type TEXT NOT NULL DEFAULT 'number',
  unit TEXT NOT NULL DEFAULT '',
  tank_capacity_l REAL NULL,
  min_warn REAL NULL,
  min_crit REAL NULL,
  max_warn REAL NULL,
  max_crit REAL NULL,
  spike_filter_enabled INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_enabled INTEGER NOT NULL DEFAULT 1,
  latest_num REAL NULL,
  latest_bool INTEGER NULL,
  latest_at INTEGER NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(site_id, sensor_key)
);

CREATE INDEX IF NOT EXISTS idx_sensors_site_sort ON sensors(site_id, sort_order);

CREATE TABLE IF NOT EXISTS sensor_readings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  sensor_id TEXT NOT NULL REFERENCES sensors(id) ON DELETE CASCADE,
  recorded_at INTEGER NOT NULL,
  value_num REAL NULL,
  value_bool INTEGER NULL,
  raw_value_num REAL NULL
);

CREATE INDEX IF NOT EXISTS idx_readings_site_sensor_time ON sensor_readings(site_id, sensor_id, recorded_at);
CREATE INDEX IF NOT EXISTS idx_readings_recorded_at ON sensor_readings(recorded_at);

CREATE TABLE IF NOT EXISTS sensor_rollups_hourly (
  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  sensor_id TEXT NOT NULL REFERENCES sensors(id) ON DELETE CASCADE,
  bucket_ms INTEGER NOT NULL,
  min_val REAL NULL,
  max_val REAL NULL,
  avg_val REAL NULL,
  sum_val REAL NOT NULL DEFAULT 0,
  sample_count INTEGER NOT NULL DEFAULT 0,
  active_seconds INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (site_id, sensor_id, bucket_ms)
);

CREATE INDEX IF NOT EXISTS idx_rollups_bucket ON sensor_rollups_hourly(bucket_ms);

CREATE TABLE IF NOT EXISTS user_site_access (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  hidden_sensor_ids_json TEXT NOT NULL,
  PRIMARY KEY (user_id, site_id)
);

CREATE TABLE IF NOT EXISTS user_view_presets (
  id TEXT NOT NULL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  config_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_presets_user ON user_view_presets(user_id);

CREATE TABLE IF NOT EXISTS alarm_events (
  id TEXT NOT NULL PRIMARY KEY,
  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  sensor_id TEXT NULL REFERENCES sensors(id) ON DELETE SET NULL,
  alarm_type TEXT NOT NULL,
  severity TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  message TEXT NOT NULL,
  trigger_value TEXT NULL,
  triggered_at INTEGER NOT NULL,
  acknowledged_by TEXT NULL,
  acknowledged_at INTEGER NULL,
  ack_note TEXT NULL,
  resolved_at INTEGER NULL
);

CREATE INDEX IF NOT EXISTS idx_alarms_site_status_time ON alarm_events(site_id, status, triggered_at);
CREATE INDEX IF NOT EXISTS idx_alarms_triggered ON alarm_events(triggered_at);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT NOT NULL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_push_user ON push_subscriptions(user_id);

CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id TEXT NOT NULL PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  push_enabled INTEGER NOT NULL DEFAULT 1,
  min_severity TEXT NOT NULL DEFAULT 'warning',
  cooldown_sec INTEGER NOT NULL DEFAULT 300,
  last_notified_json TEXT NOT NULL
);
