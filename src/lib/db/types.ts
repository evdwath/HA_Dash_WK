export type DbDriver = 'mariadb' | 'sqlite';

export type SqlParam = string | number | boolean | null;

export interface ExecuteResult {
  changes: number;
  lastInsertId?: number;
}

export interface DbClient {
  driver: DbDriver;
  query<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]>;
  queryOne<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T | null>;
  execute(sql: string, params?: SqlParam[]): Promise<ExecuteResult>;
  transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T>;
  upsertRollupHour(params: {
    siteId: string;
    sensorId: string;
    bucketMs: number;
    val: number;
    activeSecondsDelta: number;
  }): Promise<void>;
}

export type UserRole = 'admin' | 'technician' | 'client';
export type SiteStatus = 'online' | 'offline' | 'warning' | 'alarm';
export type SensorCategory =
  | 'water_level'
  | 'pump'
  | 'valve'
  | 'flood'
  | 'siren'
  | 'water_meter'
  | 'pressure'
  | 'system';
export type SensorDataType = 'number' | 'boolean';
export type AlarmSeverity = 'info' | 'warning' | 'critical';
export type AlarmStatus = 'active' | 'acknowledged' | 'resolved';

export interface BrandingRow {
  id: string;
  company_name: string;
  tagline: string;
  logo_data_url: string | null;
  accent_color: string;
  phone: string;
  email: string;
  website: string;
  address: string;
  report_footer: string | null;
  updated_at: number;
}

export interface ClientRow {
  id: string;
  name: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string;
  notes: string | null;
  created_at: number;
}

export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  full_name: string;
  role: UserRole;
  client_id: string | null;
  is_active: number;
  last_login_at: number | null;
  created_at: number;
}

export interface SiteRow {
  id: string;
  client_id: string | null;
  name: string;
  code: string;
  location: string;
  timezone: string;
  api_key_hash: string;
  api_key_prefix: string;
  heartbeat_timeout_sec: number;
  status: SiteStatus;
  last_seen_at: number | null;
  is_active: number;
  created_at: number;
}

export interface SensorRow {
  id: string;
  site_id: string;
  sensor_key: string;
  label: string;
  category: SensorCategory;
  data_type: SensorDataType;
  unit: string;
  tank_capacity_l: number | null;
  min_warn: number | null;
  min_crit: number | null;
  max_warn: number | null;
  max_crit: number | null;
  spike_filter_enabled: number;
  sort_order: number;
  is_enabled: number;
  latest_num: number | null;
  latest_bool: number | null;
  latest_at: number | null;
  created_at: number;
}

export interface AlarmEventRow {
  id: string;
  site_id: string;
  sensor_id: string | null;
  alarm_type: string;
  severity: AlarmSeverity;
  status: AlarmStatus;
  message: string;
  trigger_value: string | null;
  triggered_at: number;
  acknowledged_by: string | null;
  acknowledged_at: number | null;
  ack_note: string | null;
  resolved_at: number | null;
}
