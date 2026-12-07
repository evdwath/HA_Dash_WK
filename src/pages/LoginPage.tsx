import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Droplets, Lock, Mail, Rocket, User } from 'lucide-react';
import type { BrandingInfo } from '@/types/dashboard';

export default function LoginPage() {
  const navigate = useNavigate();
  const [branding, setBranding] = useState<BrandingInfo | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);

  // Login state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // First-time setup state
  const [companyName, setCompanyName] = useState('Water Plant Telemetry');
  const [fullName, setFullName] = useState('System Administrator');
  const [siteName, setSiteName] = useState('Backup Water Plant — Main Site');
  const [siteCode, setSiteCode] = useState('SITE-01');
  const [setupApiKey, setSetupApiKey] = useState<string | null>(null);

  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch('/api/auth/me', { cache: 'no-store' })
      .then((r) => r.json())
      .then((data) => {
        if (data.branding) setBranding(data.branding);
        if (data.needs_setup) setNeedsSetup(true);
        if (data.user) navigate('/', { replace: true });
      })
      .catch(() => {});
  }, [navigate]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Login failed');
        setLoading(false);
        return;
      }
      navigate('/', { replace: true });
    } catch {
      setError('Network error. Please try again.');
      setLoading(false);
    }
  }

  async function handleSetup(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_name: companyName,
          full_name: fullName,
          email,
          password,
          site_name: siteName,
          site_code: siteCode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Initial setup failed');
        setLoading(false);
        return;
      }
      setSetupApiKey(data.api_key || null);
      setLoading(false);
    } catch {
      setError('Network error during setup.');
      setLoading(false);
    }
  }

  const accent = branding?.accent_color || '#0284c7';

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-900 px-4 py-12">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl overflow-hidden border border-slate-200">
        <div className="px-8 py-7 text-white" style={{ backgroundColor: accent }}>
          <div className="flex items-center gap-3.5">
            {branding?.logo_data_url ? (
              <img
                src={branding.logo_data_url}
                alt={branding.company_name}
                className="w-12 h-12 rounded-xl object-contain bg-white p-1"
              />
            ) : (
              <div className="w-12 h-12 rounded-xl bg-white/20 flex items-center justify-center">
                <Droplets className="w-7 h-7 text-white" />
              </div>
            )}
            <div>
              <h1 className="text-xl font-bold tracking-tight">
                {branding?.company_name || 'Water Plant Monitor'}
              </h1>
              <p className="text-xs text-white/85 mt-0.5">
                {branding?.tagline || 'Backup Water Plant Telemetry Portal'}
              </p>
            </div>
          </div>
        </div>

        {setupApiKey ? (
          <div className="p-8 space-y-4">
            <h2 className="text-lg font-bold text-slate-900">Setup Complete!</h2>
            <p className="text-xs text-slate-600">
              Your Admin account and Site #1 (<strong>{siteCode.toUpperCase()}</strong>) have been created. Copy this
              Home Assistant API Key now:
            </p>
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-300">
              <code className="block text-xs font-mono break-all text-slate-900 mb-2">{setupApiKey}</code>
              <button
                type="button"
                onClick={() => navigator.clipboard.writeText(setupApiKey)}
                className="px-3 py-1 rounded bg-amber-900 text-white text-xs font-semibold"
              >
                Copy API Key
              </button>
            </div>
            <button
              type="button"
              onClick={() => navigate('/', { replace: true })}
              className="w-full py-2.5 px-4 rounded-lg text-sm font-semibold text-white"
              style={{ backgroundColor: accent }}
            >
              Open Dashboard
            </button>
          </div>
        ) : needsSetup ? (
          <form onSubmit={handleSetup} className="p-8 space-y-4">
            <div className="flex items-center gap-2 text-sky-700">
              <Rocket className="w-5 h-5" />
              <h2 className="text-lg font-semibold text-slate-900">First-Time System Setup</h2>
            </div>
            <p className="text-xs text-slate-500">
              Create your Admin login, company branding, and first water plant site.
            </p>

            {error && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700">
                {error}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Company Name</label>
              <input
                required
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Admin Full Name</label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Admin Email</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@yourdomain.com"
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Admin Password (min 6 chars)</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1">
              <div className="col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Site #1 Name</label>
                <input
                  required
                  value={siteName}
                  onChange={(e) => setSiteName(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Code</label>
                <input
                  required
                  value={siteCode}
                  onChange={(e) => setSiteCode(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg uppercase"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-lg text-sm font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-60"
              style={{ backgroundColor: accent }}
            >
              {loading ? 'Creating System...' : 'Complete Initial Setup'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleLogin} className="p-8 space-y-5">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Sign in to your dashboard</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Authorized operators and site clients only
              </p>
            </div>

            {error && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700">
                {error}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Email Address</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="operator@company.com"
                  className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Password</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-lg text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-95 disabled:opacity-60"
              style={{ backgroundColor: accent }}
            >
              {loading ? 'Signing in...' : 'Sign In'}
            </button>

            {(branding?.phone || branding?.email) && (
              <div className="pt-4 border-t border-slate-100 text-center text-[11px] text-slate-400">
                Support: {[branding.phone, branding.email].filter(Boolean).join(' · ')}
              </div>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
