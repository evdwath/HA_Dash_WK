import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  Copy,
  Download,
  History,
  KeyRound,
  Palette,
  Play,
  Plus,
  RefreshCw,
  Server,
  Trash2,
  Users,
} from 'lucide-react';
import AppShell from '@/components/AppShell';
import type { AuthUserInfo, BrandingInfo, SensorItem } from '@/types/dashboard';

interface AdminClient {
  id: string;
  name: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string;
}

interface AdminSite {
  id: string;
  client_id: string | null;
  name: string;
  code: string;
  location: string;
  timezone: string;
  api_key_prefix: string;
  heartbeat_timeout_sec: number;
  status: string;
  sensors: SensorItem[];
}

interface AdminUser {
  id: string;
  email: string;
  full_name: string;
  role: 'admin' | 'technician' | 'client';
  client_id: string | null;
  is_active: boolean;
  last_login_at?: number | null;
  site_access: Array<{ site_id: string; hidden_sensor_ids: string[] }>;
}

interface LoginAuditItem {
  id: string;
  user_id: string | null;
  email: string;
  full_name: string;
  role: string;
  event_type: 'login_success' | 'login_failed' | 'logout';
  ip_address: string;
  user_agent: string;
  reason: string | null;
  logged_at: number;
}

export default function AdminPage() {
  const navigate = useNavigate();
  const [user, setUser] = useState<AuthUserInfo | null>(null);
  const [branding, setBranding] = useState<BrandingInfo | null>(null);
  const [tab, setTab] = useState<'sites' | 'users' | 'logins' | 'branding' | 'system'>('sites');
  const [notice, setNotice] = useState('');

  const [clients, setClients] = useState<AdminClient[]>([]);
  const [sites, setSites] = useState<AdminSite[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loginLogs, setLoginLogs] = useState<LoginAuditItem[]>([]);
  const [logEventFilter, setLogEventFilter] = useState('');
  const [logSearch, setLogSearch] = useState('');
  const [dbDriver, setDbDriver] = useState('php-mariadb');

  const [newSite, setNewSite] = useState({
    name: '',
    code: '',
    location: '',
    client_id: '',
    heartbeat_timeout_sec: 180,
  });
  const [revealedKey, setRevealedKey] = useState<{ siteName: string; key: string } | null>(null);
  const [yamlModalSite, setYamlModalSite] = useState<{ site: AdminSite; apiKey: string } | null>(null);

  const [newClient, setNewClient] = useState({
    name: '',
    contact_name: '',
    contact_email: '',
    contact_phone: '',
  });

  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [userForm, setUserForm] = useState({
    email: '',
    password: '',
    full_name: '',
    role: 'client' as 'admin' | 'technician' | 'client',
    client_id: '',
    is_active: true,
    site_access: [] as Array<{ site_id: string; hidden_sensor_ids: string[] }>,
  });

  const [brandForm, setBrandForm] = useState({
    company_name: '',
    tagline: '',
    logo_data_url: '' as string | null,
    accent_color: '#0284c7',
    phone: '',
    email: '',
    website: '',
    address: '',
    report_footer: '',
  });

  const [watchdogOut, setWatchdogOut] = useState<string>('');

  const loadAll = useCallback(async () => {
    const [sitesRes, clientsRes, usersRes, brandRes, healthRes] = await Promise.all([
      fetch('/api/admin/sites', { cache: 'no-store' }),
      fetch('/api/admin/clients', { cache: 'no-store' }),
      fetch('/api/admin/users', { cache: 'no-store' }),
      fetch('/api/admin/branding', { cache: 'no-store' }),
      fetch('/api/health', { cache: 'no-store' }),
    ]);

    if (sitesRes.ok) setSites((await sitesRes.json()).sites || []);
    if (clientsRes.ok) setClients((await clientsRes.json()).clients || []);
    if (usersRes.ok) setUsers((await usersRes.json()).users || []);
    if (brandRes.ok) {
      const b = (await brandRes.json()).branding as BrandingInfo;
      setBranding(b);
      setBrandForm({
        company_name: b.company_name || '',
        tagline: b.tagline || '',
        logo_data_url: b.logo_data_url || null,
        accent_color: b.accent_color || '#0284c7',
        phone: b.phone || '',
        email: b.email || '',
        website: b.website || '',
        address: b.address || '',
        report_footer: b.report_footer || '',
      });
    }
    if (healthRes.ok) {
      const h = await healthRes.json();
      setDbDriver(h.driver || 'mariadb');
    }
  }, []);

  const loadLoginLogs = useCallback(async () => {
    const qs = new URLSearchParams();
    if (logEventFilter) qs.set('event', logEventFilter);
    if (logSearch.trim()) qs.set('search', logSearch.trim());
    const res = await fetch(`/api/admin/login-logs?${qs.toString()}`, { cache: 'no-store' });
    if (res.ok) {
      setLoginLogs((await res.json()).logs || []);
    }
  }, [logEventFilter, logSearch]);

  useEffect(() => {
    fetch('/api/auth/me', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (!d.user) navigate('/login', { replace: true });
        else if (d.user.role !== 'admin') navigate('/', { replace: true });
        else {
          setUser(d.user);
          setBranding(d.branding);
          loadAll();
        }
      });
  }, [loadAll, navigate]);

  useEffect(() => {
    if (tab === 'logins') {
      loadLoginLogs();
    }
  }, [loadLoginLogs, tab]);

  async function createSite(e: React.FormEvent) {
    e.preventDefault();
    setNotice('');
    const res = await fetch('/api/admin/sites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...newSite,
        client_id: newSite.client_id || null,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice(data.error || 'Failed to create site');
      return;
    }
    setRevealedKey({ siteName: data.site.name, key: data.api_key });
    setNewSite({ name: '', code: '', location: '', client_id: '', heartbeat_timeout_sec: 180 });
    loadAll();
  }

  async function rotateKey(site: AdminSite) {
    const res = await fetch(`/api/admin/sites/${site.id}/rotate-key`, { method: 'POST' });
    const data = await res.json();
    if (res.ok) {
      setRevealedKey({ siteName: site.name, key: data.api_key });
      setYamlModalSite({ site, apiKey: data.api_key });
      loadAll();
    }
  }

  async function toggleSensorEnabled(siteId: string, sensor: SensorItem) {
    await fetch(`/api/admin/sites/${siteId}/sensors/${sensor.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_enabled: Number(sensor.is_enabled) !== 1 }),
    });
    loadAll();
  }

  async function updateSensorField(siteId: string, sensorId: string, patch: Record<string, unknown>) {
    await fetch(`/api/admin/sites/${siteId}/sensors/${sensorId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    setNotice('Sensor settings updated.');
    loadAll();
  }

  async function createClient(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/admin/clients', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newClient),
    });
    if (res.ok) {
      setNewClient({ name: '', contact_name: '', contact_email: '', contact_phone: '' });
      setNotice('Client organization added.');
      loadAll();
    }
  }

  function startEditUser(u: AdminUser) {
    setEditingUserId(u.id);
    setUserForm({
      email: u.email,
      password: '',
      full_name: u.full_name,
      role: u.role,
      client_id: u.client_id || '',
      is_active: u.is_active,
      site_access: u.site_access,
    });
  }

  function toggleUserSiteAssignment(siteId: string) {
    setUserForm((prev) => {
      const exists = prev.site_access.some((a) => a.site_id === siteId);
      return {
        ...prev,
        site_access: exists
          ? prev.site_access.filter((a) => a.site_id !== siteId)
          : [...prev.site_access, { site_id: siteId, hidden_sensor_ids: [] }],
      };
    });
  }

  function toggleUserHiddenSensor(siteId: string, sensorId: string) {
    setUserForm((prev) => ({
      ...prev,
      site_access: prev.site_access.map((a) => {
        if (a.site_id !== siteId) return a;
        const hidden = a.hidden_sensor_ids.includes(sensorId)
          ? a.hidden_sensor_ids.filter((id) => id !== sensorId)
          : [...a.hidden_sensor_ids, sensorId];
        return { ...a, hidden_sensor_ids: hidden };
      }),
    }));
  }

  async function saveUser(e: React.FormEvent) {
    e.preventDefault();
    setNotice('');
    if (editingUserId) {
      const payload: Record<string, unknown> = {
        full_name: userForm.full_name,
        role: userForm.role,
        client_id: userForm.client_id || null,
        is_active: userForm.is_active,
        site_access: userForm.site_access,
      };
      if (userForm.password) payload.password = userForm.password;
      const res = await fetch(`/api/admin/users/${editingUserId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        setNotice('User permissions updated.');
        setEditingUserId(null);
        setUserForm({
          email: '',
          password: '',
          full_name: '',
          role: 'client',
          client_id: '',
          is_active: true,
          site_access: [],
        });
        loadAll();
      }
    } else {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...userForm,
          client_id: userForm.client_id || null,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setNotice(d.error || 'Failed to create user');
        return;
      }
      setNotice('User account created.');
      setUserForm({
        email: '',
        password: '',
        full_name: '',
        role: 'client',
        client_id: '',
        is_active: true,
        site_access: [],
      });
      loadAll();
    }
  }

  async function deleteUser(id: string) {
    const res = await fetch(`/api/admin/users/${id}`, { method: 'DELETE' });
    if (res.ok) loadAll();
  }

  function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 500_000) {
      setNotice('Logo file must be under 500 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setBrandForm((prev) => ({ ...prev, logo_data_url: String(reader.result || '') }));
    };
    reader.readAsDataURL(file);
  }

  async function saveBranding(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/admin/branding', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(brandForm),
    });
    if (res.ok) {
      const data = await res.json();
      setBranding(data.branding);
      setNotice('Company branding saved and applied to dashboard & PDF reports.');
    }
  }

  async function runWatchdogNow() {
    const res = await fetch('/api/cron/tick', { method: 'POST' });
    const data = await res.json();
    setWatchdogOut(JSON.stringify(data, null, 2));
  }

  if (!user || !branding) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading admin console...
      </div>
    );
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://monitor.yourdomain.com';

  return (
    <AppShell user={user} branding={branding}>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Admin Console</h1>
        <p className="text-sm text-slate-500">
          Onboard sites, toggle optional water/pressure meters, manage client visibility, and customize branding
        </p>
      </div>

      {notice && (
        <div className="mb-4 p-3 rounded-lg bg-sky-50 border border-sky-200 text-xs font-medium text-sky-900">
          {notice}
        </div>
      )}

      {revealedKey && (
        <div className="mb-5 p-4 rounded-xl bg-amber-50 border border-amber-300 text-xs">
          <p className="font-bold text-amber-900 mb-1">
            Site API Key for {revealedKey.siteName} (copy now — shown only once):
          </p>
          <div className="flex items-center gap-2">
            <code className="px-3 py-1.5 rounded bg-white border border-amber-200 font-mono text-slate-900">
              {revealedKey.key}
            </code>
            <button
              onClick={() => navigator.clipboard.writeText(revealedKey.key)}
              className="px-2.5 py-1.5 rounded bg-amber-900 text-white font-semibold"
            >
              Copy
            </button>
            <button onClick={() => setRevealedKey(null)} className="text-amber-800 underline ml-2">
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2 mb-6 border-b border-slate-200 pb-3">
        {[
          { id: 'sites', label: 'Sites & Sensors', icon: Building2 },
          { id: 'users', label: 'Clients & Users', icon: Users },
          { id: 'logins', label: 'Login Log', icon: History },
          { id: 'branding', label: 'Company Branding', icon: Palette },
          { id: 'system', label: 'System & cPanel Cron', icon: Server },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id as typeof tab)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${
                tab === t.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'sites' && (
        <div className="space-y-6">
          <form onSubmit={createSite} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <h2 className="text-sm font-bold text-slate-900 mb-3">Onboard New Water Plant Site</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <input
                required
                placeholder="Site Name (e.g. North Wing Plant)"
                value={newSite.name}
                onChange={(e) => setNewSite((p) => ({ ...p, name: e.target.value }))}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                required
                placeholder="Code (e.g. SITE-02)"
                value={newSite.code}
                onChange={(e) => setNewSite((p) => ({ ...p, code: e.target.value }))}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg uppercase"
              />
              <input
                placeholder="Location"
                value={newSite.location}
                onChange={(e) => setNewSite((p) => ({ ...p, location: e.target.value }))}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <select
                value={newSite.client_id}
                onChange={(e) => setNewSite((p) => ({ ...p, client_id: e.target.value }))}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">No Client Assigned</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-sky-600 text-white hover:bg-sky-700"
              >
                <Plus className="w-4 h-4" /> Add Site & Seed Sensors
              </button>
            </div>
          </form>

          {sites.map((site) => (
            <div key={site.id} className="bg-white rounded-xl border border-slate-200 shadow-sm p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-xs font-mono font-bold">
                      {site.code}
                    </span>
                    <h3 className="text-base font-bold text-slate-900">{site.name}</h3>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Key prefix: <code>{site.api_key_prefix}...</code> · Timeout: {site.heartbeat_timeout_sec}s
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => setYamlModalSite({ site, apiKey: '<PASTE_SITE_API_KEY>' })}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 hover:bg-slate-50"
                  >
                    <Copy className="w-3.5 h-3.5" /> HA Green Add-on YAML
                  </button>
                  <button
                    onClick={() => rotateKey(site)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-50 border border-amber-300 text-amber-900 hover:bg-amber-100"
                  >
                    <KeyRound className="w-3.5 h-3.5" /> Rotate API Key
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-y border-slate-200 text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Enabled</th>
                      <th className="px-3 py-2">Key</th>
                      <th className="px-3 py-2">Label</th>
                      <th className="px-3 py-2">Category</th>
                      <th className="px-3 py-2">Capacity (L)</th>
                      <th className="px-3 py-2">Warn Min/Max</th>
                      <th className="px-3 py-2">Spike Filter</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {site.sensors.map((s) => (
                      <tr key={s.id}>
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            checked={Number(s.is_enabled) === 1}
                            onChange={() => toggleSensorEnabled(site.id, s)}
                            className="accent-sky-600"
                          />
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-600">{s.sensor_key}</td>
                        <td className="px-3 py-2 font-medium text-slate-900">{s.label}</td>
                        <td className="px-3 py-2 capitalize text-slate-500">{s.category.replace('_', ' ')}</td>
                        <td className="px-3 py-2">
                          {s.category === 'water_level' ? (
                            <input
                              type="number"
                              defaultValue={s.tank_capacity_l ?? 10000}
                              onBlur={(e) =>
                                updateSensorField(site.id, s.id, {
                                  tank_capacity_l: Number(e.target.value) || null,
                                })
                              }
                              className="w-24 px-2 py-1 border border-slate-200 rounded"
                            />
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-600">
                          {s.min_warn ?? '—'} / {s.max_warn ?? '—'}
                        </td>
                        <td className="px-3 py-2">
                          {s.data_type === 'number' ? (
                            <input
                              type="checkbox"
                              checked={Number(s.spike_filter_enabled) === 1}
                              onChange={(e) =>
                                updateSensorField(site.id, s.id, { spike_filter_enabled: e.target.checked })
                              }
                              className="accent-sky-600"
                            />
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'users' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-4">
            <form onSubmit={createClient} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-3">
              <h2 className="text-sm font-bold text-slate-900">Add Client Organization</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  required
                  placeholder="Client / Company Name"
                  value={newClient.name}
                  onChange={(e) => setNewClient((p) => ({ ...p, name: e.target.value }))}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <input
                  placeholder="Contact Person"
                  value={newClient.contact_name}
                  onChange={(e) => setNewClient((p) => ({ ...p, contact_name: e.target.value }))}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <input
                  placeholder="Contact Email"
                  value={newClient.contact_email}
                  onChange={(e) => setNewClient((p) => ({ ...p, contact_email: e.target.value }))}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <input
                  placeholder="Contact Phone"
                  value={newClient.contact_phone}
                  onChange={(e) => setNewClient((p) => ({ ...p, contact_phone: e.target.value }))}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-slate-900 text-white"
              >
                Create Client
              </button>
            </form>

            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
              <h3 className="text-sm font-bold text-slate-900 mb-3">Clients ({clients.length})</h3>
              <div className="divide-y divide-slate-100 text-xs">
                {clients.map((c) => (
                  <div key={c.id} className="py-2.5 flex items-center justify-between">
                    <div>
                      <p className="font-semibold text-slate-900">{c.name}</p>
                      <p className="text-slate-500">
                        {[c.contact_name, c.contact_email, c.contact_phone].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <form onSubmit={saveUser} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-3">
              <h2 className="text-sm font-bold text-slate-900">
                {editingUserId ? 'Edit User & Site Visibility' : 'Create User Login'}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  required
                  disabled={Boolean(editingUserId)}
                  type="email"
                  placeholder="Email Address"
                  value={userForm.email}
                  onChange={(e) => setUserForm((p) => ({ ...p, email: e.target.value }))}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg disabled:bg-slate-100"
                />
                <input
                  required={!editingUserId}
                  type="password"
                  placeholder={editingUserId ? 'New Password (optional)' : 'Password (min 6 chars)'}
                  value={userForm.password}
                  onChange={(e) => setUserForm((p) => ({ ...p, password: e.target.value }))}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <input
                  required
                  placeholder="Full Name"
                  value={userForm.full_name}
                  onChange={(e) => setUserForm((p) => ({ ...p, full_name: e.target.value }))}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <select
                  value={userForm.role}
                  onChange={(e) =>
                    setUserForm((p) => ({ ...p, role: e.target.value as 'admin' | 'technician' | 'client' }))
                  }
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="client">Client (Read-only, Scoped)</option>
                  <option value="technician">Technician (All Sites + Ack Alarms)</option>
                  <option value="admin">Admin (Full Access)</option>
                </select>
              </div>

              {userForm.role === 'client' && (
                <div className="pt-2 border-t border-slate-100 space-y-3">
                  <p className="text-xs font-semibold text-slate-700">
                    Permitted Sites & Hidden Sensors (check sensors to HIDE from this client):
                  </p>
                  {sites.map((site) => {
                    const access = userForm.site_access.find((a) => a.site_id === site.id);
                    return (
                      <div key={site.id} className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                        <label className="flex items-center gap-2 font-semibold text-slate-900">
                          <input
                            type="checkbox"
                            checked={Boolean(access)}
                            onChange={() => toggleUserSiteAssignment(site.id)}
                            className="accent-sky-600"
                          />
                          {site.code} — {site.name}
                        </label>
                        {access && (
                          <div className="mt-2 pl-5 grid grid-cols-2 gap-1.5">
                            {site.sensors.map((sensor) => (
                              <label key={sensor.id} className="flex items-center gap-1.5 text-slate-600">
                                <input
                                  type="checkbox"
                                  checked={access.hidden_sensor_ids.includes(sensor.id)}
                                  onChange={() => toggleUserHiddenSensor(site.id, sensor.id)}
                                  className="accent-red-600"
                                />
                                Hide: {sensor.label}
                              </label>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex gap-2">
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-sky-600 text-white hover:bg-sky-700"
                >
                  {editingUserId ? 'Update User' : 'Create User'}
                </button>
                {editingUserId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingUserId(null);
                      setUserForm({
                        email: '',
                        password: '',
                        full_name: '',
                        role: 'client',
                        client_id: '',
                        is_active: true,
                        site_access: [],
                      });
                    }}
                    className="px-3 py-2 rounded-lg text-xs text-slate-600 hover:bg-slate-100"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>

            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
              <h3 className="text-sm font-bold text-slate-900 mb-3">Users ({users.length})</h3>
              <div className="divide-y divide-slate-100 text-xs">
                {users.map((u) => (
                  <div key={u.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900">
                        {u.full_name} <span className="text-slate-400 font-normal">({u.email})</span>
                      </p>
                      <p className="text-slate-500 capitalize">
                        Role: {u.role} · {u.role === 'client' ? `${u.site_access.length} site(s)` : 'All sites'}
                      </p>
                      <p className="text-[11px] text-slate-400 tabular-nums">
                        Last login: {u.last_login_at ? new Date(Number(u.last_login_at)).toLocaleString() : 'Never'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => startEditUser(u)}
                        className="px-2.5 py-1 rounded border border-slate-300 font-medium hover:bg-slate-50"
                      >
                        Edit
                      </button>
                      {u.id !== user.id && (
                        <button
                          onClick={() => deleteUser(u.id)}
                          className="p-1.5 text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'logins' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={logEventFilter}
                onChange={(e) => setLogEventFilter(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">All Events</option>
                <option value="login_success">Successful Logins</option>
                <option value="login_failed">Failed Attempts</option>
                <option value="logout">Logouts</option>
              </select>
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Search email, name, or IP..."
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg w-56"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={loadLoginLogs}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
              <a
                href={`/api/admin/login-logs?format=csv${logEventFilter ? `&event=${encodeURIComponent(logEventFilter)}` : ''}${logSearch.trim() ? `&search=${encodeURIComponent(logSearch.trim())}` : ''}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800"
              >
                <Download className="w-3.5 h-3.5" /> Export CSV
              </a>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase tracking-wider">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">User</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Event</th>
                    <th className="px-4 py-3">IP Address</th>
                    <th className="px-4 py-3">Browser / Device</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loginLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        No login events recorded yet.
                      </td>
                    </tr>
                  ) : (
                    loginLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/70">
                        <td
                          className="px-4 py-3 whitespace-nowrap text-slate-700 tabular-nums"
                          title={new Date(Number(log.logged_at)).toISOString()}
                        >
                          {new Date(Number(log.logged_at)).toLocaleString()}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900">{log.full_name || '—'}</p>
                          <p className="text-slate-500">{log.email}</p>
                        </td>
                        <td className="px-4 py-3 capitalize text-slate-600">{log.role || '—'}</td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded font-semibold text-[10px] uppercase ${
                              log.event_type === 'login_success'
                                ? 'bg-emerald-100 text-emerald-700'
                                : log.event_type === 'login_failed'
                                ? 'bg-red-100 text-red-700'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {log.event_type.replace('_', ' ')}
                          </span>
                          {log.reason && <p className="text-[11px] text-red-600 mt-0.5">{log.reason}</p>}
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-600 whitespace-nowrap">{log.ip_address}</td>
                        <td className="px-4 py-3 text-slate-500 max-w-xs truncate" title={log.user_agent}>
                          {log.user_agent || '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'branding' && (
        <form onSubmit={saveBranding} className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm max-w-3xl space-y-4">
          <h2 className="text-base font-bold text-slate-900">Company Branding (Dashboard, Login & PDF Reports)</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Company Name</label>
              <input
                required
                value={brandForm.company_name}
                onChange={(e) => setBrandForm((p) => ({ ...p, company_name: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Accent Color</label>
              <div className="flex gap-2">
                <input
                  type="color"
                  value={brandForm.accent_color}
                  onChange={(e) => setBrandForm((p) => ({ ...p, accent_color: e.target.value }))}
                  className="h-9 w-12 rounded border border-slate-300 cursor-pointer"
                />
                <input
                  value={brandForm.accent_color}
                  onChange={(e) => setBrandForm((p) => ({ ...p, accent_color: e.target.value }))}
                  className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Tagline</label>
              <input
                value={brandForm.tagline}
                onChange={(e) => setBrandForm((p) => ({ ...p, tagline: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Phone</label>
              <input
                value={brandForm.phone}
                onChange={(e) => setBrandForm((p) => ({ ...p, phone: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
              <input
                value={brandForm.email}
                onChange={(e) => setBrandForm((p) => ({ ...p, email: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Website</label>
              <input
                value={brandForm.website}
                onChange={(e) => setBrandForm((p) => ({ ...p, website: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Address</label>
              <input
                value={brandForm.address}
                onChange={(e) => setBrandForm((p) => ({ ...p, address: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Company Logo (PNG or JPG recommended for PDF reports, max 500 KB)
              </label>
              <div className="flex items-center gap-4">
                <input type="file" accept="image/png,image/jpeg" onChange={handleLogoUpload} className="text-xs" />
                {brandForm.logo_data_url && (
                  <>
                    <img
                      src={brandForm.logo_data_url}
                      alt="Logo preview"
                      className="h-12 w-12 object-contain rounded border border-slate-200 p-1"
                    />
                    <button
                      type="button"
                      onClick={() => setBrandForm((p) => ({ ...p, logo_data_url: null }))}
                      className="text-xs text-red-600 hover:underline"
                    >
                      Remove Logo
                    </button>
                  </>
                )}
              </div>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">PDF Report Footer Note</label>
              <textarea
                rows={2}
                value={brandForm.report_footer || ''}
                onChange={(e) => setBrandForm((p) => ({ ...p, report_footer: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <button
            type="submit"
            className="px-5 py-2.5 rounded-lg text-sm font-semibold text-white"
            style={{ backgroundColor: brandForm.accent_color }}
          >
            Save Branding Settings
          </button>
        </form>
      )}

      {tab === 'system' && (
        <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm max-w-3xl space-y-5">
          <div>
            <h2 className="text-base font-bold text-slate-900">System & cPanel Watchdog Cron</h2>
            <p className="text-xs text-slate-500 mt-1">
              Active Backend Driver: <code className="px-2 py-0.5 rounded bg-slate-100 font-bold">{dbDriver}</code>
            </p>
          </div>

          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-2">
            <p className="font-semibold text-slate-800">cPanel 1-Minute Cron Job Command (* * * * *):</p>
            <code className="block p-3 rounded bg-slate-900 text-emerald-300 font-mono overflow-x-auto">
              curl -fsS -H &quot;Authorization: Bearer YOUR_CRON_SECRET&quot; {origin}/api/cron/tick &gt; /dev/null
            </code>
          </div>

          <div>
            <button
              onClick={runWatchdogNow}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800"
            >
              <Play className="w-3.5 h-3.5" /> Run Watchdog Tick Now
            </button>
            {watchdogOut && (
              <pre className="mt-3 p-3 rounded-lg bg-slate-900 text-slate-100 text-xs overflow-x-auto">
                {watchdogOut}
              </pre>
            )}
          </div>
        </div>
      )}

      {yamlModalSite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-xl max-w-xl w-full p-5 shadow-2xl border border-slate-200">
            <h3 className="text-base font-bold text-slate-900 mb-1">
              HA Green Add-on Configuration — {yamlModalSite.site.code}
            </h3>
            <p className="text-xs text-slate-500 mb-3">
              Paste this into your Home Assistant Green Water Plant Telemetry add-on configuration and map your entity IDs:
            </p>
            <pre className="p-3 rounded-lg bg-slate-900 text-emerald-300 text-xs overflow-x-auto max-h-80">
{`server_url: "${origin}"
site_api_key: "${yamlModalSite.apiKey}"
heartbeat_seconds: 60
min_change_pct: 0.5
spike_filter: true
entity_map:
  tank_1_level: "sensor.ultrasonic_tank_1"
  tank_2_level: "sensor.ultrasonic_tank_2"
  pump_state: "switch.vsd_pump"
  pump_power_w: "sensor.vsd_pump_power"
  pump_energy_kwh: "sensor.vsd_pump_energy"
  pump_voltage_v: "sensor.vsd_pump_voltage"
  pump_current_a: "sensor.vsd_pump_current"
  solenoid_inlet: "switch.solenoid_inlet"
  solenoid_outlet: "switch.solenoid_outlet"
  flood_sensor: "binary_sensor.plant_flood"
  siren_state: "switch.plant_siren"
  water_flow_lpm: ""
  water_total_m3: ""
  pressure_bar: ""`}
            </pre>
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setYamlModalSite(null)}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-slate-900 text-white"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
