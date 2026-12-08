import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  CheckCircle2,
  Droplets,
  Eye,
  EyeOff,
  Gauge,
  LayoutGrid,
  Plus,
  SlidersHorizontal,
  Trash2,
  WifiOff,
  Workflow,
  X,
  Zap,
} from 'lucide-react';
import AppShell from '@/components/AppShell';
import PlantSchematic from '@/components/PlantSchematic';
import {
  formatRelativeTime,
  type AuthUserInfo,
  type BrandingInfo,
  type DashboardSite,
  type ViewPreset,
  type ViewPresetConfig,
} from '@/types/dashboard';

const CATEGORY_OPTIONS = [
  { id: 'water_level', label: 'Ultrasonic Water Levels' },
  { id: 'pump', label: 'VSD Pump & Power' },
  { id: 'valve', label: 'Solenoid Valves' },
  { id: 'flood', label: 'Flood Meter' },
  { id: 'siren', label: 'Alarm Siren' },
  { id: 'water_meter', label: 'Water Meter (Optional)' },
  { id: 'pressure', label: 'Pressure Meter (Optional)' },
];

const EMPTY_CONFIG: ViewPresetConfig = {
  hiddenSiteIds: [],
  hiddenCategories: [],
  hiddenSensorKeys: [],
  hideSummaryStrip: false,
  cardStyle: 'schematic',
};

export default function FleetOverviewPage() {
  const navigate = useNavigate();
  const [user, setUser] = useState<AuthUserInfo | null>(null);
  const [branding, setBranding] = useState<BrandingInfo | null>(null);
  const [sites, setSites] = useState<DashboardSite[]>([]);
  const [fleet, setFleet] = useState({
    total_sites: 0,
    online_sites: 0,
    active_alarms: 0,
    avg_tank_pct: null as number | null,
    total_pump_kw: 0,
  });
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [presets, setPresets] = useState<ViewPreset[]>([]);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [viewConfig, setViewConfig] = useState<ViewPresetConfig>(EMPTY_CONFIG);
  const [newPresetName, setNewPresetName] = useState('');
  const [savingPreset, setSavingPreset] = useState(false);

  const fetchLive = useCallback(async () => {
    try {
      const res = await fetch('/api/dashboard/live', { cache: 'no-store' });
      if (res.status === 401) {
        navigate('/login', { replace: true });
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      setSites(data.sites || []);
      if (data.fleet) setFleet(data.fleet);
      if (data.branding) setBranding(data.branding);
      setLastUpdatedAt(data.server_time || Date.now());
    } finally {
      setLoading(false);
    }
  }, [navigate]);

  useEffect(() => {
    async function init() {
      const meRes = await fetch('/api/auth/me', { cache: 'no-store' });
      const meData = await meRes.json();
      if (!meData.user) {
        navigate('/login', { replace: true });
        return;
      }
      setUser(meData.user);
      setBranding(meData.branding);

      const presetRes = await fetch('/api/presets', { cache: 'no-store' });
      if (presetRes.ok) {
        const pData = await presetRes.json();
        const loaded: ViewPreset[] = pData.presets || [];
        setPresets(loaded);
        const def = loaded.find((p) => p.is_default);
        if (def) {
          setActivePresetId(def.id);
          setViewConfig(def.config);
        }
      }
      await fetchLive();
    }
    init();
  }, [fetchLive, navigate]);

  useEffect(() => {
    const timer = setInterval(() => {
      fetchLive();
    }, 5000);
    return () => clearInterval(timer);
  }, [fetchLive]);

  const hiddenSiteSet = useMemo(() => new Set(viewConfig.hiddenSiteIds), [viewConfig.hiddenSiteIds]);
  const hiddenCatSet = useMemo(() => new Set(viewConfig.hiddenCategories), [viewConfig.hiddenCategories]);
  const visibleSites = useMemo(
    () => sites.filter((s) => !hiddenSiteSet.has(s.id)),
    [sites, hiddenSiteSet]
  );

  function toggleSiteVisibility(siteId: string) {
    setActivePresetId(null);
    setViewConfig((prev) => ({
      ...prev,
      hiddenSiteIds: prev.hiddenSiteIds.includes(siteId)
        ? prev.hiddenSiteIds.filter((id) => id !== siteId)
        : [...prev.hiddenSiteIds, siteId],
    }));
  }

  function toggleCategoryVisibility(catId: string) {
    setActivePresetId(null);
    setViewConfig((prev) => ({
      ...prev,
      hiddenCategories: prev.hiddenCategories.includes(catId)
        ? prev.hiddenCategories.filter((c) => c !== catId)
        : [...prev.hiddenCategories, catId],
    }));
  }

  function applyPreset(preset: ViewPreset) {
    setActivePresetId(preset.id);
    setViewConfig(preset.config);
  }

  async function saveCurrentAsPreset() {
    if (!newPresetName.trim()) return;
    setSavingPreset(true);
    try {
      const res = await fetch('/api/presets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newPresetName.trim(),
          is_default: presets.length === 0,
          config: viewConfig,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setPresets((prev) => [...prev, data.preset]);
        setActivePresetId(data.preset.id);
        setNewPresetName('');
      }
    } finally {
      setSavingPreset(false);
    }
  }

  async function deletePreset(id: string) {
    const res = await fetch(`/api/presets/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setPresets((prev) => prev.filter((p) => p.id !== id));
      if (activePresetId === id) setActivePresetId(null);
    }
  }

  if (loading || !user || !branding) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading plant telemetry...
      </div>
    );
  }

  const statusBadge = (status: DashboardSite['status']) => {
    switch (status) {
      case 'alarm':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-red-100 text-red-700 border border-red-200">
            <AlertTriangle className="w-3.5 h-3.5" /> Critical Alarm
          </span>
        );
      case 'warning':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-200">
            <AlertTriangle className="w-3.5 h-3.5" /> Warning
          </span>
        );
      case 'offline':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-200 text-slate-700">
            <WifiOff className="w-3.5 h-3.5" /> Offline
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3.5 h-3.5" /> Online
          </span>
        );
    }
  };

  const isSchematicView = (viewConfig.cardStyle || 'schematic') === 'schematic';

  function toggleCardStyle() {
    setActivePresetId(null);
    setViewConfig((prev) => ({
      ...prev,
      cardStyle: (prev.cardStyle || 'schematic') === 'schematic' ? 'compact' : 'schematic',
    }));
  }

  return (
    <AppShell
      user={user}
      branding={branding}
      activeAlarmsCount={fleet.active_alarms}
      lastUpdatedAt={lastUpdatedAt}
    >
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Fleet Overview</h1>
          <p className="text-sm text-slate-500">
            Live backup water plant status across {sites.length} permitted {sites.length === 1 ? 'site' : 'sites'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {presets.map((p) => (
            <button
              key={p.id}
              onClick={() => applyPreset(p)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                activePresetId === p.id
                  ? 'bg-sky-50 border-sky-300 text-sky-800'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" />
              {p.name}
            </button>
          ))}

          <button
            type="button"
            onClick={toggleCardStyle}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 shadow-sm"
            title="Switch between Live Schematic and Compact cards"
          >
            {isSchematicView ? <LayoutGrid className="w-4 h-4" /> : <Workflow className="w-4 h-4" />}
            {isSchematicView ? 'Compact View' : 'Schematic View'}
          </button>

          <button
            onClick={() => setDrawerOpen(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 shadow-sm"
          >
            <SlidersHorizontal className="w-4 h-4" />
            Customize View ({hiddenSiteSet.size + hiddenCatSet.size > 0 ? 'Filtered' : 'All'})
          </button>
        </div>
      </div>

      {!viewConfig.hideSummaryStrip && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
            <p className="text-xs font-medium text-slate-500">Sites Online</p>
            <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
              {fleet.online_sites} <span className="text-sm font-normal text-slate-400">/ {fleet.total_sites}</span>
            </p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
            <p className="text-xs font-medium text-slate-500">Active Alarms</p>
            <p
              className={`text-2xl font-bold mt-1 tabular-nums ${
                fleet.active_alarms > 0 ? 'text-red-600' : 'text-emerald-600'
              }`}
            >
              {fleet.active_alarms}
            </p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
            <p className="text-xs font-medium text-slate-500">Avg Tank Reserve</p>
            <p className="text-2xl font-bold text-sky-700 mt-1 tabular-nums">
              {fleet.avg_tank_pct !== null ? `${fleet.avg_tank_pct}%` : '--'}
            </p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
            <p className="text-xs font-medium text-slate-500">Live Pump Load</p>
            <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{fleet.total_pump_kw} kW</p>
          </div>
        </div>
      )}

      {visibleSites.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-12 text-center">
          <p className="text-slate-600 font-medium">No sites match your current view filter.</p>
          <button
            onClick={() => setViewConfig(EMPTY_CONFIG)}
            className="mt-3 text-sm font-semibold text-sky-600 hover:underline"
          >
            Reset Show/Hide Filters
          </button>
        </div>
      ) : (
        <div className={`grid grid-cols-1 ${isSchematicView ? '2xl:grid-cols-2' : 'xl:grid-cols-2'} gap-5`}>
          {visibleSites.map((site) => {
            const visibleSensors = site.sensors.filter((s) => !hiddenCatSet.has(s.category));
            const tanks = visibleSensors.filter((s) => s.category === 'water_level');
            const pumpState = visibleSensors.find((s) => s.sensor_key === 'pump_state');
            const pumpPower = visibleSensors.find((s) => s.sensor_key === 'pump_power_w');
            const valves = visibleSensors.filter((s) => s.category === 'valve');
            const flood = visibleSensors.find((s) => s.category === 'flood');
            const siren = visibleSensors.find((s) => s.category === 'siren');
            const extras = visibleSensors.filter(
              (s) => s.category === 'water_meter' || s.category === 'pressure'
            );

            return (
              <div
                key={site.id}
                className={`bg-white rounded-xl border shadow-sm transition-shadow hover:shadow-md overflow-hidden ${
                  site.status === 'alarm'
                    ? 'border-red-300'
                    : site.status === 'warning'
                    ? 'border-amber-300'
                    : 'border-slate-200'
                }`}
              >
                <div className="p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                          {site.code}
                        </span>
                        <h2 className="text-lg font-bold text-slate-900">{site.name}</h2>
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        {site.location || 'Plant Room'} · Last seen {formatRelativeTime(site.last_seen_at)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {isSchematicView && flood && (
                        <span
                          className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${
                            flood.latest_bool === 1
                              ? 'bg-red-600 border-red-700 text-white animate-pulse'
                              : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                          }`}
                        >
                          Flood: {flood.latest_bool === 1 ? 'DETECTED' : 'Dry'}
                        </span>
                      )}
                      {isSchematicView && siren && (
                        <span
                          className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${
                            siren.latest_bool === 1
                              ? 'bg-red-600 border-red-700 text-white animate-pulse'
                              : 'bg-slate-50 border-slate-200 text-slate-600'
                          }`}
                        >
                          Siren: {siren.latest_bool === 1 ? 'ACTIVE' : 'Clear'}
                        </span>
                      )}
                      {statusBadge(site.status)}
                    </div>
                  </div>

                  {isSchematicView ? (
                    <div className="mb-4">
                      <PlantSchematic sensors={visibleSensors} hiddenSensorKeys={new Set()} embedded />
                    </div>
                  ) : (
                    <>
                      {tanks.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
                          {tanks.map((tank) => {
                            const pct = Math.max(0, Math.min(100, tank.latest_num ?? 0));
                            const isCrit = tank.min_crit !== null && pct <= tank.min_crit;
                            const isWarn = !isCrit && tank.min_warn !== null && pct <= tank.min_warn;
                            const barColor = isCrit ? 'bg-red-500' : isWarn ? 'bg-amber-500' : 'bg-sky-500';
                            const litres =
                              tank.latest_num !== null && tank.tank_capacity_l
                                ? Math.round((pct / 100) * tank.tank_capacity_l)
                                : null;

                            return (
                              <div key={tank.id} className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
                                <div className="flex items-center justify-between text-xs mb-1.5">
                                  <span className="font-semibold text-slate-700 flex items-center gap-1.5">
                                    <Droplets className="w-3.5 h-3.5 text-sky-600" />
                                    {tank.label}
                                  </span>
                                  <span className="font-bold text-slate-900 tabular-nums">
                                    {tank.latest_num !== null ? `${pct.toFixed(1)}%` : '--'}
                                  </span>
                                </div>
                                <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
                                  <div className={`h-full ${barColor} transition-all`} style={{ width: `${pct}%` }} />
                                </div>
                                {litres !== null && (
                                  <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                                    {litres.toLocaleString()} / {tank.tank_capacity_l?.toLocaleString()} L
                                  </p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div className="flex flex-wrap gap-2 mb-4">
                        {(pumpState || pumpPower) && !hiddenCatSet.has('pump') && (
                          <div
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border ${
                              pumpState?.latest_bool === 1
                                ? 'bg-sky-50 border-sky-200 text-sky-800'
                                : 'bg-slate-50 border-slate-200 text-slate-600'
                            }`}
                          >
                            <Zap className="w-3.5 h-3.5" />
                            <span>Pump: {pumpState?.latest_bool === 1 ? 'Running' : 'Idle'}</span>
                            {pumpPower?.latest_num !== null && pumpPower?.latest_num !== undefined && (
                              <span className="font-semibold tabular-nums">· {Math.round(pumpPower.latest_num)} W</span>
                            )}
                          </div>
                        )}

                        {valves.map((v) => (
                          <div
                            key={v.id}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border ${
                              v.latest_bool === 1
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : 'bg-slate-50 border-slate-200 text-slate-600'
                            }`}
                          >
                            <span
                              className={`w-2 h-2 rounded-full ${v.latest_bool === 1 ? 'bg-emerald-500' : 'bg-slate-400'}`}
                            />
                            {v.label.replace(' Solenoid Valve', '')}: {v.latest_bool === 1 ? 'Open' : 'Closed'}
                          </div>
                        ))}

                        {flood && (
                          <div
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border ${
                              flood.latest_bool === 1
                                ? 'bg-red-600 border-red-700 text-white animate-pulse'
                                : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            }`}
                          >
                            Flood: {flood.latest_bool === 1 ? 'DETECTED' : 'Dry'}
                          </div>
                        )}

                        {siren && (
                          <div
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border ${
                              siren.latest_bool === 1
                                ? 'bg-red-600 border-red-700 text-white animate-pulse'
                                : 'bg-slate-50 border-slate-200 text-slate-600'
                            }`}
                          >
                            Siren: {siren.latest_bool === 1 ? 'ACTIVE' : 'Clear'}
                          </div>
                        )}

                        {extras.map((ex) => (
                          <div
                            key={ex.id}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-indigo-50 border border-indigo-200 text-indigo-800 tabular-nums"
                          >
                            <Gauge className="w-3.5 h-3.5" />
                            {ex.label}: {ex.latest_num !== null ? `${ex.latest_num} ${ex.unit}` : '--'}
                          </div>
                        ))}
                      </div>
                    </>
                  )}

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                    <span className="text-xs text-slate-500">
                      {site.active_alarms > 0 ? (
                        <span className="text-red-600 font-semibold">{site.active_alarms} active alarm(s)</span>
                      ) : (
                        'All systems nominal'
                      )}
                    </span>
                    <Link
                      to={`/sites/${site.id}`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-900"
                    >
                      Open Trends & Details
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="fixed inset-0 bg-black/40" onClick={() => setDrawerOpen(false)} />
          <div className="relative w-full max-w-md bg-white h-full shadow-2xl flex flex-col z-10">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">Customize Dashboard View</h2>
                <p className="text-xs text-slate-500">Select what to show or hide and save presets</p>
              </div>
              <button onClick={() => setDrawerOpen(false)} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-6">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">Widgets</h3>
                <label className="flex items-center justify-between p-3 rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-50">
                  <span className="text-sm font-medium text-slate-800">Fleet KPI Summary Strip</span>
                  <input
                    type="checkbox"
                    checked={!viewConfig.hideSummaryStrip}
                    onChange={(e) =>
                      setViewConfig((p) => ({ ...p, hideSummaryStrip: !e.target.checked }))
                    }
                    className="h-4 w-4 accent-sky-600"
                  />
                </label>
              </div>

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">Sites</h3>
                <div className="space-y-2">
                  {sites.map((s) => {
                    const visible = !hiddenSiteSet.has(s.id);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => toggleSiteVisibility(s.id)}
                        className="w-full flex items-center justify-between p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-left"
                      >
                        <div>
                          <p className="text-sm font-medium text-slate-800">{s.name}</p>
                          <p className="text-xs text-slate-500">{s.code}</p>
                        </div>
                        {visible ? (
                          <Eye className="w-4 h-4 text-sky-600" />
                        ) : (
                          <EyeOff className="w-4 h-4 text-slate-400" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                  Sensor Categories
                </h3>
                <div className="space-y-2">
                  {CATEGORY_OPTIONS.map((cat) => {
                    const visible = !hiddenCatSet.has(cat.id);
                    return (
                      <label
                        key={cat.id}
                        className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-50"
                      >
                        <span className="text-sm text-slate-800">{cat.label}</span>
                        <input
                          type="checkbox"
                          checked={visible}
                          onChange={() => toggleCategoryVisibility(cat.id)}
                          className="h-4 w-4 accent-sky-600"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                  Save Current Filter as Preset
                </h3>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newPresetName}
                    onChange={(e) => setNewPresetName(e.target.value)}
                    placeholder="e.g. Tanks Only"
                    className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <button
                    type="button"
                    disabled={savingPreset || !newPresetName.trim()}
                    onClick={saveCurrentAsPreset}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-sm font-semibold bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-50"
                  >
                    <Plus className="w-4 h-4" /> Save
                  </button>
                </div>

                {presets.length > 0 && (
                  <div className="mt-3 space-y-1.5">
                    {presets.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => applyPreset(p)}
                          className="font-medium text-slate-800 hover:text-sky-700"
                        >
                          {p.name}
                        </button>
                        <button
                          type="button"
                          onClick={() => deletePreset(p.id)}
                          className="text-slate-400 hover:text-red-600"
                          title="Delete Preset"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 flex items-center justify-between bg-slate-50">
              <button
                type="button"
                onClick={() => {
                  setActivePresetId(null);
                  setViewConfig(EMPTY_CONFIG);
                }}
                className="text-xs font-semibold text-slate-600 hover:text-slate-900"
              >
                Show Everything
              </button>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="px-4 py-2 rounded-lg text-sm font-semibold bg-slate-900 text-white"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
