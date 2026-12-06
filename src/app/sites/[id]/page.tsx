'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, FileSpreadsheet } from 'lucide-react';
import AppShell from '@/components/AppShell';
import HistoryChart, { type ChartSeriesItem } from '@/components/HistoryChart';
import PlantSchematic from '@/components/PlantSchematic';
import {
  formatRelativeTime,
  type AlarmItem,
  type AuthUserInfo,
  type BrandingInfo,
  type DashboardSite,
  type SensorItem,
} from '@/types/dashboard';

interface SiteDetailKpis {
  uptime_pct: number;
  pump_runtime_hours: number;
  pump_starts: number;
  energy_kwh: number;
  water_pumped_m3: number | null;
  avg_pressure_bar: number | null;
}

export default function SiteDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const siteId = params.id;

  const [user, setUser] = useState<AuthUserInfo | null>(null);
  const [branding, setBranding] = useState<BrandingInfo | null>(null);
  const [site, setSite] = useState<DashboardSite | null>(null);
  const [sensors, setSensors] = useState<SensorItem[]>([]);
  const [kpis, setKpis] = useState<SiteDetailKpis | null>(null);
  const [recentAlarms, setRecentAlarms] = useState<AlarmItem[]>([]);
  const [range, setRange] = useState<'24h' | '7d' | '30d'>('24h');
  const [interval, setIntervalOpt] = useState<'raw' | '5m' | '1h' | '1d'>('5m');
  const [historySeries, setHistorySeries] = useState<ChartSeriesItem[]>([]);
  const [hiddenSensorKeys, setHiddenSensorKeys] = useState<Set<string>>(new Set());
  const [chartSelectedIds, setChartSelectedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);

  const loadSite = useCallback(async () => {
    const res = await fetch(`/api/sites/${siteId}?range=${range}`, { cache: 'no-store' });
    if (res.status === 401) {
      router.replace('/login');
      return;
    }
    if (res.status === 403 || res.status === 404) {
      router.replace('/');
      return;
    }
    if (!res.ok) return;
    const data = await res.json();
    setSite(data.site);
    setSensors(data.sensors || []);
    setKpis(data.kpis);
    setRecentAlarms(data.recent_alarms || []);
    setChartSelectedIds((prev) => {
      if (prev.size > 0) return prev;
      const defaults = (data.sensors || [])
        .filter((s: SensorItem) =>
          ['tank_1_level', 'tank_2_level', 'pump_power_w', 'pressure_bar', 'water_flow_lpm'].includes(s.sensor_key)
        )
        .map((s: SensorItem) => s.id);
      return new Set(defaults);
    });
    setLoading(false);
  }, [range, router, siteId]);

  const loadHistory = useCallback(async () => {
    if (chartSelectedIds.size === 0) {
      setHistorySeries([]);
      return;
    }
    const now = Date.now();
    const rangeMs = range === '7d' ? 7 * 86400000 : range === '30d' ? 30 * 86400000 : 86400000;
    const from = now - rangeMs;
    const effectiveInterval = range === '30d' && interval === 'raw' ? '1h' : interval;
    const ids = Array.from(chartSelectedIds).join(',');
    const res = await fetch(
      `/api/sites/${siteId}/history?from=${from}&to=${now}&interval=${effectiveInterval}&sensorIds=${encodeURIComponent(ids)}`,
      { cache: 'no-store' }
    );
    if (res.ok) {
      const data = await res.json();
      setHistorySeries(data.series || []);
    }
  }, [chartSelectedIds, interval, range, siteId]);

  useEffect(() => {
    fetch('/api/auth/me', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (!d.user) router.replace('/login');
        else {
          setUser(d.user);
          setBranding(d.branding);
        }
      });
  }, [router]);

  useEffect(() => {
    loadSite();
    const t = setInterval(loadSite, 5000);
    return () => clearInterval(t);
  }, [loadSite]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const visibleSensors = useMemo(
    () => sensors.filter((s) => !hiddenSensorKeys.has(s.sensor_key)),
    [hiddenSensorKeys, sensors]
  );

  function toggleSensorVisibility(key: string) {
    setHiddenSensorKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleChartSensor(id: string) {
    setChartSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  if (loading || !user || !branding || !site) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading site telemetry...
      </div>
    );
  }

  return (
    <AppShell user={user} branding={branding}>
      {/* Breadcrumb & Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
        <div>
          <Link href="/" className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 hover:underline mb-1">
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Fleet Overview
          </Link>
          <div className="flex items-center gap-2.5">
            <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-800 text-xs font-mono font-bold">
              {site.code}
            </span>
            <h1 className="text-2xl font-bold text-slate-900">{site.name}</h1>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {site.location || 'Plant Room'} · Status: <strong className="uppercase">{site.status}</strong> · Last seen{' '}
            {formatRelativeTime(site.last_seen_at)}
          </p>
        </div>

        <Link
          href={`/reports?siteId=${site.id}`}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-sky-600 text-white hover:bg-sky-700 shadow-sm"
        >
          <FileSpreadsheet className="w-4 h-4" /> Export Site Report
        </Link>
      </div>

      {/* Live Plant Schematic */}
      <div className="mb-6">
        <PlantSchematic sensors={sensors} hiddenSensorKeys={hiddenSensorKeys} />
      </div>

      {/* KPI Strip */}
      {kpis && (
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3 mb-6">
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <p className="text-xs text-slate-500">Uptime ({range})</p>
            <p className="text-xl font-bold text-slate-900 mt-1 tabular-nums">{kpis.uptime_pct}%</p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <p className="text-xs text-slate-500">Pump Runtime</p>
            <p className="text-xl font-bold text-slate-900 mt-1 tabular-nums">{kpis.pump_runtime_hours} hrs</p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <p className="text-xs text-slate-500">Pump Starts</p>
            <p className="text-xl font-bold text-slate-900 mt-1 tabular-nums">{kpis.pump_starts}</p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <p className="text-xs text-slate-500">Pump Energy</p>
            <p className="text-xl font-bold text-slate-900 mt-1 tabular-nums">{kpis.energy_kwh} kWh</p>
          </div>
          {kpis.water_pumped_m3 !== null && (
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs text-slate-500">Water Meter</p>
              <p className="text-xl font-bold text-teal-700 mt-1 tabular-nums">{kpis.water_pumped_m3} m³</p>
            </div>
          )}
          {kpis.avg_pressure_bar !== null && (
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs text-slate-500">Avg Pressure</p>
              <p className="text-xl font-bold text-indigo-700 mt-1 tabular-nums">{kpis.avg_pressure_bar} bar</p>
            </div>
          )}
        </div>
      )}

      {/* Per-Site Sensor Tiles with Show/Hide */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 mb-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Sensor Readouts & Visibility</h2>
            <p className="text-xs text-slate-500">Toggle individual sensors on/off in your view</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {sensors.map((s) => {
              const visible = !hiddenSensorKeys.has(s.sensor_key);
              return (
                <button
                  key={s.id}
                  onClick={() => toggleSensorVisibility(s.sensor_key)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border ${
                    visible
                      ? 'bg-sky-50 border-sky-200 text-sky-800'
                      : 'bg-slate-100 border-slate-200 text-slate-400'
                  }`}
                >
                  {visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                  {s.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {visibleSensors.map((s) => (
            <div key={s.id} className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <p className="text-xs text-slate-500 truncate">{s.label}</p>
              <p className="text-lg font-bold text-slate-900 mt-1 tabular-nums">
                {s.data_type === 'boolean'
                  ? s.latest_bool === 1
                    ? s.category === 'valve'
                      ? 'Open'
                      : 'Active'
                    : s.latest_bool === 0
                    ? s.category === 'valve'
                      ? 'Closed'
                      : 'Clear'
                    : '--'
                  : s.latest_num !== null
                  ? `${Number(s.latest_num.toFixed(2))} ${s.unit}`
                  : '--'}
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">{formatRelativeTime(s.latest_at)}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Interactive Trend Chart */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 mb-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Correlated Telemetry Trends</h2>
            <p className="text-xs text-slate-500">Overlay tank levels, pump power, valves, and flow/pressure</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(['24h', '7d', '30d'] as const).map((r) => (
              <button
                key={r}
                onClick={() => setRange(r)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  range === r ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {r}
              </button>
            ))}
            <select
              value={interval}
              onChange={(e) => setIntervalOpt(e.target.value as 'raw' | '5m' | '1h' | '1d')}
              className="px-2.5 py-1.5 rounded-lg text-xs border border-slate-300 bg-white"
            >
              <option value="raw">Raw</option>
              <option value="5m">5 min avg</option>
              <option value="1h">Hourly avg</option>
              <option value="1d">Daily avg</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 mb-4">
          {visibleSensors.map((s) => (
            <label
              key={s.id}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 text-xs cursor-pointer hover:bg-slate-50"
            >
              <input
                type="checkbox"
                checked={chartSelectedIds.has(s.id)}
                onChange={() => toggleChartSensor(s.id)}
                className="accent-sky-600"
              />
              {s.label}
            </label>
          ))}
        </div>

        <HistoryChart series={historySeries} height={360} />
      </div>

      {/* Recent Site Alarms */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-bold text-slate-900">Recent Site Events & Alarms</h2>
          <Link href="/alarms" className="text-xs font-semibold text-sky-700 hover:underline">
            View Full Alarm Log
          </Link>
        </div>
        {recentAlarms.length === 0 ? (
          <p className="text-xs text-slate-500">No alarms recorded for this site.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {recentAlarms.slice(0, 8).map((a) => (
              <div key={a.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2.5">
                  <span
                    className={`px-2 py-0.5 rounded font-semibold uppercase text-[10px] ${
                      a.severity === 'critical'
                        ? 'bg-red-100 text-red-700'
                        : a.severity === 'warning'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-sky-100 text-sky-700'
                    }`}
                  >
                    {a.severity}
                  </span>
                  <span className="font-medium text-slate-800">{a.message}</span>
                </div>
                <span className="text-slate-400 tabular-nums">
                  {new Date(Number(a.triggered_at)).toLocaleString()} · <strong className="capitalize">{a.status}</strong>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
