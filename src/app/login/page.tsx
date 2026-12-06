'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Droplets, Lock, Mail } from 'lucide-react';
import type { BrandingInfo } from '@/types/dashboard';

export default function LoginPage() {
  const router = useRouter();
  const [branding, setBranding] = useState<BrandingInfo | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch('/api/auth/me')
      .then((r) => r.json())
      .then((data) => {
        if (data.branding) setBranding(data.branding);
        if (data.user) router.replace('/');
      })
      .catch(() => {});
  }, [router]);

  async function handleSubmit(e: React.FormEvent) {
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
      router.push('/');
      router.refresh();
    } catch {
      setError('Network error. Please try again.');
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

        <form onSubmit={handleSubmit} className="p-8 space-y-5">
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
      </div>
    </div>
  );
}
