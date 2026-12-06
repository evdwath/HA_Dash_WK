'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Bell, BellRing, Check, Send, ShieldAlert } from 'lucide-react';
import AppShell from '@/components/AppShell';
import type { AlarmItem, AuthUserInfo, BrandingInfo } from '@/types/dashboard';

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export default function AlarmsPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUserInfo | null>(null);
  const [branding, setBranding] = useState<BrandingInfo | null>(null);
  const [alarms, setAlarms] = useState<AlarmItem[]>([]);
  const [sites, setSites] = useState<Array<{ id: string; name: string; code: string }>>([]);
  const [siteFilter, setSiteFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [severityFilter, setSeverityFilter] = useState('');

  // Ack modal
  const [ackTarget, setAckTarget] = useState<AlarmItem | null>(null);
  const [ackNote, setAckNote] = useState('');

  // Web Push settings
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [subCount, setSubCount] = useState(0);
  const [pushPref, setPushPref] = useState({
    push_enabled: true,
    min_severity: 'warning' as 'info' | 'warning' | 'critical',
    cooldown_sec: 300,
  });
  const [pushMessage, setPushMessage] = useState('');

  const loadAlarms = useCallback(async () => {
    const qs = new URLSearchParams();
    if (siteFilter) qs.set('siteId', siteFilter);
    if (statusFilter) qs.set('status', statusFilter);
    if (severityFilter) qs.set('severity', severityFilter);

    const res = await fetch(`/api/alarms?${qs.toString()}`, { cache: 'no-store' });
    if (res.status === 401) {
      router.replace('/login');
      return;
    }
    if (res.ok) {
      const data = await res.json();
      setAlarms(data.alarms || []);
      setSites(data.sites || []);
    }
  }, [router, severityFilter, siteFilter, statusFilter]);

  const loadPushState = useCallback(async () => {
    const [keyRes, prefRes] = await Promise.all([
      fetch('/api/push/vapid-key', { cache: 'no-store' }),
      fetch('/api/push/preferences', { cache: 'no-store' }),
    ]);
    if (keyRes.ok) {
      const kd = await keyRes.json();
      setVapidPublicKey(kd.publicKey || null);
    }
    if (prefRes.ok) {
      const pd = await prefRes.json();
      if (pd.preferences) setPushPref(pd.preferences);
      setSubCount(pd.subscription_count || 0);
    }
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window) {
      const reg = await navigator.serviceWorker.ready.catch(() => null);
      const sub = await reg?.pushManager.getSubscription().catch(() => null);
      setPushSubscribed(Boolean(sub));
    }
  }, []);

  useEffect(() => {
    fetch('/api/auth/me', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (!d.user) router.replace('/login');
        else {
          setUser(d.user);
          setBranding(d.branding);
          loadPushState();
        }
      });
  }, [loadPushState, router]);

  useEffect(() => {
    loadAlarms();
    const t = setInterval(loadAlarms, 10000);
    return () => clearInterval(t);
  }, [loadAlarms]);

  async function submitAck() {
    if (!ackTarget) return;
    const res = await fetch(`/api/alarms/${ackTarget.id}/ack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note: ackNote }),
    });
    if (res.ok) {
      setAckTarget(null);
      setAckNote('');
      loadAlarms();
    }
  }

  async function enableBrowserPush() {
    setPushMessage('');
    if (!vapidPublicKey) {
      setPushMessage('VAPID keys are not configured on the server.');
      return;
    }
    if (!('Notification' in window) || !('serviceWorker' in navigator)) {
      setPushMessage('This browser does not support Web Push notifications.');
      return;
    }
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      setPushMessage('Notification permission was denied in browser settings.');
      return;
    }
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
    });
    const res = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sub.toJSON()),
    });
    if (res.ok) {
      setPushSubscribed(true);
      setPushMessage('Browser subscribed for live plant alerts!');
      loadPushState();
    }
  }

  async function disableBrowserPush() {
    const reg = await navigator.serviceWorker.ready.catch(() => null);
    const sub = await reg?.pushManager.getSubscription().catch(() => null);
    if (sub) {
      await fetch('/api/push/subscribe', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint: sub.endpoint }),
      });
      await sub.unsubscribe();
    }
    setPushSubscribed(false);
    setPushMessage('Unsubscribed this browser from push alerts.');
    loadPushState();
  }

  async function savePushPrefs() {
    const res = await fetch('/api/push/preferences', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(pushPref),
    });
    if (res.ok) setPushMessage('Notification preferences saved.');
  }

  async function sendTestPush() {
    const res = await fetch('/api/push/test', { method: 'POST' });
    const data = await res.json();
    if (data.sent > 0) setPushMessage(`Test push delivered to ${data.sent} device(s).`);
    else setPushMessage('No subscribed devices found or push delivery failed.');
  }

  if (!user || !branding) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading alarms...
      </div>
    );
  }

  const activeCount = alarms.filter((a) => a.status !== 'resolved').length;

  return (
    <AppShell user={user} branding={branding} activeAlarmsCount={activeCount}>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Alarms & Push Notifications</h1>
        <p className="text-sm text-slate-500">Incident audit trail and browser/PWA push alert settings</p>
      </div>

      {/* PWA Web Push Card */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 mb-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-sky-50 text-sky-600 flex items-center justify-center">
              <BellRing className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Device Push Notifications (PWA)</h2>
              <p className="text-xs text-slate-500">
                Receive instant alerts for flood, siren, critical tank levels, and offline sites ({subCount} active device{subCount === 1 ? '' : 's'})
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {pushSubscribed ? (
              <button
                onClick={disableBrowserPush}
                className="px-3.5 py-2 rounded-lg text-xs font-semibold border border-slate-300 text-slate-700 hover:bg-slate-50"
              >
                Disable on This Browser
              </button>
            ) : (
              <button
                onClick={enableBrowserPush}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-sky-600 text-white hover:bg-sky-700"
              >
                <Bell className="w-3.5 h-3.5" /> Enable Push Alerts
              </button>
            )}
            <button
              onClick={sendTestPush}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-slate-300 text-slate-700 hover:bg-slate-50"
            >
              <Send className="w-3.5 h-3.5" /> Send Test
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-4 border-t border-slate-100 items-end">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 pb-2">
            <input
              type="checkbox"
              checked={pushPref.push_enabled}
              onChange={(e) => setPushPref((p) => ({ ...p, push_enabled: e.target.checked }))}
              className="accent-sky-600"
            />
            Push Alerts Enabled
          </label>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Minimum Severity</label>
            <select
              value={pushPref.min_severity}
              onChange={(e) =>
                setPushPref((p) => ({ ...p, min_severity: e.target.value as 'info' | 'warning' | 'critical' }))
              }
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            >
              <option value="info">All (Info & above)</option>
              <option value="warning">Warning & Critical</option>
              <option value="critical">Critical Only (Flood/Siren/Offline)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Cooldown (seconds)</label>
            <input
              type="number"
              min={30}
              max={86400}
              value={pushPref.cooldown_sec}
              onChange={(e) => setPushPref((p) => ({ ...p, cooldown_sec: Number(e.target.value || 300) }))}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <button
            onClick={savePushPrefs}
            className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 h-[34px]"
          >
            Save Alert Rules
          </button>
        </div>

        {pushMessage && <p className="text-xs text-sky-700 font-medium mt-3">{pushMessage}</p>}
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 mb-4 flex flex-wrap gap-3 items-center">
        <select
          value={siteFilter}
          onChange={(e) => setSiteFilter(e.target.value)}
          className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
        >
          <option value="">All Sites</option>
          {sites.map((s) => (
            <option key={s.id} value={s.id}>
              {s.code} — {s.name}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
        >
          <option value="">All Statuses</option>
          <option value="active">Active</option>
          <option value="acknowledged">Acknowledged</option>
          <option value="resolved">Resolved</option>
        </select>

        <select
          value={severityFilter}
          onChange={(e) => setSeverityFilter(e.target.value)}
          className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
        >
          <option value="">All Severities</option>
          <option value="critical">Critical</option>
          <option value="warning">Warning</option>
          <option value="info">Info</option>
        </select>
      </div>

      {/* Alarm Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase tracking-wider">
              <tr>
                <th className="px-4 py-3">Triggered</th>
                <th className="px-4 py-3">Site</th>
                <th className="px-4 py-3">Severity</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Message & Notes</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {alarms.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No alarm events match your filters.
                  </td>
                </tr>
              ) : (
                alarms.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 whitespace-nowrap text-slate-600 tabular-nums">
                      {new Date(Number(a.triggered_at)).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">
                      {a.site_code} · {a.site_name}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-semibold uppercase text-[10px] ${
                          a.severity === 'critical'
                            ? 'bg-red-100 text-red-700'
                            : a.severity === 'warning'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-sky-100 text-sky-700'
                        }`}
                      >
                        <ShieldAlert className="w-3 h-3" />
                        {a.severity}
                      </span>
                    </td>
                    <td className="px-4 py-3 capitalize font-medium">
                      <span
                        className={
                          a.status === 'active'
                            ? 'text-red-600 font-semibold'
                            : a.status === 'acknowledged'
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                        }
                      >
                        {a.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-800">
                      <p>{a.message}</p>
                      {a.ack_note && (
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Note: {a.ack_note} {a.ack_user_name ? `(${a.ack_user_name})` : ''}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {a.status === 'active' && (user.role === 'admin' || user.role === 'technician') ? (
                        <button
                          onClick={() => {
                            setAckTarget(a);
                            setAckNote('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-900 text-white font-semibold hover:bg-slate-800"
                        >
                          <Check className="w-3 h-3" /> Acknowledge
                        </button>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Acknowledge Modal */}
      {ackTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-5 shadow-xl border border-slate-200">
            <h3 className="text-base font-bold text-slate-900 mb-1">Acknowledge Alarm</h3>
            <p className="text-xs text-slate-600 mb-4">{ackTarget.message}</p>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Operator Note (optional)</label>
            <textarea
              rows={3}
              value={ackNote}
              onChange={(e) => setAckNote(e.target.value)}
              placeholder="e.g. Dispatched technician to inspect plant room"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg mb-4"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setAckTarget(null)}
                className="px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                onClick={submitAck}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-sky-600 text-white hover:bg-sky-700"
              >
                Confirm Acknowledge
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
