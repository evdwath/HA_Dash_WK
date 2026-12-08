-- Water Plant Monitor - MariaDB / MySQL Initial Schema
-- Compatible with MariaDB 10.4+ and MySQL 8.0+ (cPanel ready)

CREATE TABLE IF NOT EXISTS branding_settings (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  company_name VARCHAR(160) NOT NULL DEFAULT 'AquaGuard Telemetry',
  tagline VARCHAR(255) NOT NULL DEFAULT 'Backup Water Plant Monitoring & Reporting',
  logo_data_url MEDIUMTEXT NULL,
  accent_color VARCHAR(16) NOT NULL DEFAULT '#0284c7',
  phone VARCHAR(64) NOT NULL DEFAULT '',
  email VARCHAR(160) NOT NULL DEFAULT '',
  website VARCHAR(255) NOT NULL DEFAULT '',
  address VARCHAR(255) NOT NULL DEFAULT '',
  report_footer TEXT NULL,
  updated_at BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS clients (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  contact_name VARCHAR(160) NOT NULL DEFAULT '',
  contact_email VARCHAR(160) NOT NULL DEFAULT '',
  contact_phone VARCHAR(64) NOT NULL DEFAULT '',
  notes TEXT NULL,
  created_at BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  email VARCHAR(190) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  full_name VARCHAR(160) NOT NULL,
  role VARCHAR(32) NOT NULL DEFAULT 'client',
  client_id VARCHAR(36) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  last_login_at BIGINT NULL,
  created_at BIGINT NOT NULL,
  UNIQUE KEY uq_users_email (email),
  KEY idx_users_client (client_id),
  CONSTRAINT fk_users_client FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessions (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  token_hash VARCHAR(64) NOT NULL,
  expires_at BIGINT NOT NULL,
  created_at BIGINT NOT NULL,
  UNIQUE KEY uq_sessions_token_hash (token_hash),
  KEY idx_sessions_user (user_id),
  KEY idx_sessions_expires (expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sites (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  client_id VARCHAR(36) NULL,
  name VARCHAR(160) NOT NULL,
  code VARCHAR(64) NOT NULL,
  location VARCHAR(255) NOT NULL DEFAULT '',
  timezone VARCHAR(64) NOT NULL DEFAULT 'Africa/Johannesburg',
  api_key_hash VARCHAR(64) NOT NULL,
  api_key_prefix VARCHAR(24) NOT NULL,
  heartbeat_timeout_sec INT NOT NULL DEFAULT 180,
  status VARCHAR(24) NOT NULL DEFAULT 'offline',
  last_seen_at BIGINT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at BIGINT NOT NULL,
  UNIQUE KEY uq_sites_code (code),
  UNIQUE KEY uq_sites_api_key_hash (api_key_hash),
  KEY idx_sites_client (client_id),
  CONSTRAINT fk_sites_client FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sensors (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  site_id VARCHAR(36) NOT NULL,
  sensor_key VARCHAR(96) NOT NULL,
  label VARCHAR(160) NOT NULL,
  category VARCHAR(32) NOT NULL,
  data_type VARCHAR(16) NOT NULL DEFAULT 'number',
  unit VARCHAR(32) NOT NULL DEFAULT '',
  tank_capacity_l DOUBLE NULL,
  min_warn DOUBLE NULL,
  min_crit DOUBLE NULL,
  max_warn DOUBLE NULL,
  max_crit DOUBLE NULL,
  spike_filter_enabled TINYINT(1) NOT NULL DEFAULT 0,
  sort_order INT NOT NULL DEFAULT 0,
  is_enabled TINYINT(1) NOT NULL DEFAULT 1,
  latest_num DOUBLE NULL,
  latest_bool TINYINT(1) NULL,
  latest_at BIGINT NULL,
  created_at BIGINT NOT NULL,
  UNIQUE KEY uq_sensors_site_key (site_id, sensor_key),
  KEY idx_sensors_site_sort (site_id, sort_order),
  CONSTRAINT fk_sensors_site FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sensor_readings (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  site_id VARCHAR(36) NOT NULL,
  sensor_id VARCHAR(36) NOT NULL,
  recorded_at BIGINT NOT NULL,
  value_num DOUBLE NULL,
  value_bool TINYINT(1) NULL,
  raw_value_num DOUBLE NULL,
  KEY idx_readings_site_sensor_time (site_id, sensor_id, recorded_at),
  KEY idx_readings_recorded_at (recorded_at),
  CONSTRAINT fk_readings_site FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
  CONSTRAINT fk_readings_sensor FOREIGN KEY (sensor_id) REFERENCES sensors(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sensor_rollups_hourly (
  site_id VARCHAR(36) NOT NULL,
  sensor_id VARCHAR(36) NOT NULL,
  bucket_ms BIGINT NOT NULL,
  min_val DOUBLE NULL,
  max_val DOUBLE NULL,
  avg_val DOUBLE NULL,
  sum_val DOUBLE NOT NULL DEFAULT 0,
  sample_count INT NOT NULL DEFAULT 0,
  active_seconds INT NOT NULL DEFAULT 0,
  PRIMARY KEY (site_id, sensor_id, bucket_ms),
  KEY idx_rollups_bucket (bucket_ms),
  CONSTRAINT fk_rollups_site FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
  CONSTRAINT fk_rollups_sensor FOREIGN KEY (sensor_id) REFERENCES sensors(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_site_access (
  user_id VARCHAR(36) NOT NULL,
  site_id VARCHAR(36) NOT NULL,
  hidden_sensor_ids_json TEXT NOT NULL,
  PRIMARY KEY (user_id, site_id),
  CONSTRAINT fk_access_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_access_site FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_view_presets (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  name VARCHAR(120) NOT NULL,
  is_default TINYINT(1) NOT NULL DEFAULT 0,
  config_json MEDIUMTEXT NOT NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  KEY idx_presets_user (user_id),
  CONSTRAINT fk_presets_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS alarm_events (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  site_id VARCHAR(36) NOT NULL,
  sensor_id VARCHAR(36) NULL,
  alarm_type VARCHAR(64) NOT NULL,
  severity VARCHAR(16) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'active',
  message VARCHAR(500) NOT NULL,
  trigger_value VARCHAR(64) NULL,
  triggered_at BIGINT NOT NULL,
  acknowledged_by VARCHAR(36) NULL,
  acknowledged_at BIGINT NULL,
  ack_note TEXT NULL,
  resolved_at BIGINT NULL,
  KEY idx_alarms_site_status_time (site_id, status, triggered_at),
  KEY idx_alarms_triggered (triggered_at),
  CONSTRAINT fk_alarms_site FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
  CONSTRAINT fk_alarms_sensor FOREIGN KEY (sensor_id) REFERENCES sensors(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  endpoint VARCHAR(512) NOT NULL,
  p256dh VARCHAR(255) NOT NULL,
  auth VARCHAR(255) NOT NULL,
  user_agent VARCHAR(255) NOT NULL DEFAULT '',
  created_at BIGINT NOT NULL,
  UNIQUE KEY uq_push_endpoint (endpoint),
  KEY idx_push_user (user_id),
  CONSTRAINT fk_push_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id VARCHAR(36) NOT NULL PRIMARY KEY,
  push_enabled TINYINT(1) NOT NULL DEFAULT 1,
  min_severity VARCHAR(16) NOT NULL DEFAULT 'warning',
  cooldown_sec INT NOT NULL DEFAULT 300,
  last_notified_json TEXT NOT NULL,
  CONSTRAINT fk_notif_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS login_audit_logs (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  user_id VARCHAR(36) NULL,
  email VARCHAR(190) NOT NULL,
  full_name VARCHAR(160) NOT NULL DEFAULT '',
  role VARCHAR(32) NOT NULL DEFAULT '',
  event_type VARCHAR(32) NOT NULL,
  ip_address VARCHAR(64) NOT NULL DEFAULT '',
  user_agent VARCHAR(255) NOT NULL DEFAULT '',
  reason VARCHAR(255) NULL,
  logged_at BIGINT NOT NULL,
  KEY idx_login_logs_time (logged_at),
  KEY idx_login_logs_user_time (user_id, logged_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
