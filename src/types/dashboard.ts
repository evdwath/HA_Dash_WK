export interface BrandingInfo {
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

export interface AuthUserInfo {
  id: string;
  email: string;
  full_name: string;
  role: 'admin' | 'technician' | 'client';
  client_id: string | null;
}

export interface SensorItem {
  id: string;
  site_id: string;
  sensor_key: string;
  label: string;
  category: 'water_level' | 'pump' | 'valve' | 'flood' | 'siren' | 'water_meter' | 'pressure' | 'system';
  data_type: 'number' | 'boolean';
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
}

export interface DashboardSite {
  id: string;
  client_id: string | null;
  name: string;
  code: string;
  location: string;
  timezone: string;
  heartbeat_timeout_sec: number;
  status: 'online' | 'offline' | 'warning' | 'alarm';
  last_seen_at: number | null;
  active_alarms: number;
  critical_alarms: number;
  sensors: SensorItem[];
}

export interface ViewPresetConfig {
  hiddenSiteIds: string[];
  hiddenCategories: string[];
  hiddenSensorKeys: string[];
  hideSummaryStrip: boolean;
  cardStyle?: 'schematic' | 'compact';
}

export interface ViewPreset {
  id: string;
  name: string;
  is_default: boolean;
  config: ViewPresetConfig;
}

export interface AlarmItem {
  id: string;
  site_id: string;
  site_name?: string;
  site_code?: string;
  sensor_id: string | null;
  alarm_type: string;
  severity: 'info' | 'warning' | 'critical';
  status: 'active' | 'acknowledged' | 'resolved';
  message: string;
  trigger_value: string | null;
  triggered_at: number;
  acknowledged_by: string | null;
  ack_user_name?: string | null;
  acknowledged_at: number | null;
  ack_note: string | null;
  resolved_at: number | null;
}

export function formatRelativeTime(ts: number | null | undefined): string {
  if (!ts) return 'Never';
  const diffSec = Math.max(0, Math.floor((Date.now() - Number(ts)) / 1000));
  if (diffSec < 10) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}
