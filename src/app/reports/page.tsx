'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import AppShell from '@/components/AppShell';
import type { AuthUserInfo, BrandingInfo, DashboardSite } from '@/types/dashboard';

function ReportsInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const preselectedSiteId = searchParams.get('siteId') || '';

  const [user, setUser] = useState<AuthUserInfo | null>(null);
  const [branding, setBranding] = useState<BrandingInfo | null>(null);
  const [sites, setSites] = useState<DashboardSite[]>([]);
  const [selectedSiteId, setSelectedSiteId] = useState('');
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date(Date.now() - 48 * 3600000);
    return d.toISOString().slice(0, 16);
  });
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 16));
  const [interval, setIntervalOpt] = useState<'raw' | '5m' | '1h' | '1d'>('1h');
  const [selectedSensorIds, setSelectedSensorIds] = useState<Set<string>>(new Set());
  const [sections, setSections] = useState({
    kpis: true,
    charts: true,
    sensorTable: true,
    alarms: true,
  });
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    async function init() {
      const [meRes, liveRes] = await Promise.all([
        fetch('/api/auth/me', { cache: 'no-store' }),
        fetch('/api/dashboard/live', { cache: 'no-store' }),
      ]);
      const meData = await meRes.json();
      if (!meData.user) {
        router.replace('/login');
        return;
      }
      setUser(meData.user);
      setBranding(meData.branding);

      if (liveRes.ok) {
        const liveData = await liveRes.json();
        const loadedSites: DashboardSite[] = liveData.sites || [];
        setSites(loadedSites);
        const initialSite =
          loadedSites.find((s) => s.id === preselectedSiteId) || loadedSites[0] || null;
        if (initialSite) {
          setSelectedSiteId(initialSite.id);
          setSelectedSensorIds(new Set(initialSite.sensors.map((s) => s.id)));
        }
      }
    }
    init();
  }, [preselectedSiteId, router]);

  const currentSite = sites.find((s) => s.id === selectedSiteId) || null;

  function handleSiteChange(id: string) {
    setSelectedSiteId(id);
    const site = sites.find((s) => s.id === id);
    if (site) {
      setSelectedSensorIds(new Set(site.sensors.map((s) => s.id)));
    }
  }

  function toggleSensor(id: string) {
    setSelectedSensorIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function downloadReport(format: 'pdf' | 'excel' | 'csv') {
    if (!currentSite) return;
    setError('');
    setDownloading(format);
    try {
      const fromMs = new Date(fromDate).getTime();
      const toMs = new Date(toDate).getTime();
      if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || fromMs >= toMs) {
        setError('Please select a valid date range (Start must be before End).');
        setDownloading(null);
        return;
      }

      const res = await fetch(`/api/reports/${format}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          siteId: currentSite.id,
          from: fromMs,
          to: toMs,
          interval,
          sensorIds: Array.from(selectedSensorIds),
          sections,
        }),
      });

      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setError(d.error || 'Failed to generate report.');
        setDownloading(null);
        return;
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const ext = format === 'excel' ? 'xlsx' : format;
      a.download = `${currentSite.code.toLowerCase()}-report.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setDownloading(null);
    }
  }

  if (!user || !branding) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading reports...
      </div>
    );
  }

  return (
    <AppShell user={user} branding={branding}>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Branded Reports & Data Exports</h1>
        <p className="text-sm text-slate-500">
          Generate PDF summary reports with {branding.company_name} branding, or export Excel & CSV telemetry
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Configuration Panel */}
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-5">
          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Site</label>
              <select
                value={selectedSiteId}
                onChange={(e) => handleSiteChange(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Aggregation Interval</label>
              <select
                value={interval}
                onChange={(e) => setIntervalOpt(e.target.value as 'raw' | '5m' | '1h' | '1d')}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="raw">Raw Readings</option>
                <option value="5m">5-Minute Averages</option>
                <option value="1h">Hourly Averages</option>
                <option value="1d">Daily Averages</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">From (Local Time)</label>
              <input
                type="datetime-local"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">To (Local Time)</label>
              <input
                type="datetime-local"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          {/* Sensors Selection */}
          {currentSite && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-semibold text-slate-700">Included Sensors</label>
                <div className="flex gap-3 text-xs">
                  <button
                    type="button"
                    onClick={() => setSelectedSensorIds(new Set(currentSite.sensors.map((s) => s.id)))}
                    className="text-sky-700 font-semibold hover:underline"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedSensorIds(new Set())}
                    className="text-slate-500 hover:underline"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {currentSite.sensors.map((s) => (
                  <label
                    key={s.id}
                    className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 text-xs cursor-pointer hover:bg-slate-50"
                  >
                    <input
                      type="checkbox"
                      checked={selectedSensorIds.has(s.id)}
                      onChange={() => toggleSensor(s.id)}
                      className="accent-sky-600"
                    />
                    <span className="font-medium text-slate-800">{s.label}</span>
                    {s.unit && <span className="text-slate-400">({s.unit})</span>}
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* PDF Sections */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-2">PDF Report Sections</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { key: 'kpis', label: 'KPI Summary' },
                { key: 'charts', label: 'Trend Charts' },
                { key: 'sensorTable', label: 'Sensor Table' },
                { key: 'alarms', label: 'Alarm Audit Log' },
              ].map((sec) => (
                <label
                  key={sec.key}
                  className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 text-xs cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={sections[sec.key as keyof typeof sections]}
                    onChange={(e) => setSections((p) => ({ ...p, [sec.key]: e.target.checked }))}
                    className="accent-sky-600"
                  />
                  {sec.label}
                </label>
              ))}
            </div>
          </div>
        </div>

        {/* Export Actions Card */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900 mb-1">Download Exports</h2>
            <p className="text-xs text-slate-500 mb-5">
              Reports automatically respect your permitted sites and visible sensors.
            </p>

            <div className="space-y-3">
              <button
                type="button"
                disabled={!currentSite || downloading !== null}
                onClick={() => downloadReport('pdf')}
                className="w-full flex items-center justify-between px-4 py-3 rounded-xl text-sm font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-50"
                style={{ backgroundColor: branding.accent_color || '#0284c7' }}
              >
                <span className="flex items-center gap-2.5">
                  <FileText className="w-5 h-5" />
                  {downloading === 'pdf' ? 'Generating PDF...' : 'Download Branded PDF'}
                </span>
                <Download className="w-4 h-4" />
              </button>

              <button
                type="button"
                disabled={!currentSite || downloading !== null}
                onClick={() => downloadReport('excel')}
                className="w-full flex items-center justify-between px-4 py-3 rounded-xl text-sm font-semibold bg-emerald-600 text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
              >
                <span className="flex items-center gap-2.5">
                  <FileSpreadsheet className="w-5 h-5" />
                  {downloading === 'excel' ? 'Building Excel...' : 'Download Excel (.xlsx)'}
                </span>
                <Download className="w-4 h-4" />
              </button>

              <button
                type="button"
                disabled={!currentSite || downloading !== null}
                onClick={() => downloadReport('csv')}
                className="w-full flex items-center justify-between px-4 py-3 rounded-xl text-sm font-semibold bg-slate-800 text-white shadow-sm hover:bg-slate-900 disabled:opacity-50"
              >
                <span className="flex items-center gap-2.5">
                  <FileSpreadsheet className="w-5 h-5" />
                  {downloading === 'csv' ? 'Exporting CSV...' : 'Download Raw CSV'}
                </span>
                <Download className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-100 text-xs text-slate-500">
            <p className="font-semibold text-slate-700 mb-1">Report Branding Preview</p>
            <p>{branding.company_name}</p>
            {branding.phone && <p>{branding.phone}</p>}
            {branding.email && <p>{branding.email}</p>}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

export default function ReportsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500">
          Loading reports...
        </div>
      }
    >
      <ReportsInner />
    </Suspense>
  );
}
