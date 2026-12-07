import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  Bell,
  Droplets,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  X,
} from 'lucide-react';
import type { AuthUserInfo, BrandingInfo } from '@/types/dashboard';

interface AppShellProps {
  user: AuthUserInfo;
  branding: BrandingInfo;
  activeAlarmsCount?: number;
  lastUpdatedAt?: number | null;
  children: React.ReactNode;
}

export default function AppShell({
  user,
  branding,
  activeAlarmsCount = 0,
  lastUpdatedAt,
  children,
}: AppShellProps) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const accent = /^#[0-9a-f]{6}$/i.test(branding.accent_color || '') ? branding.accent_color : '#0284c7';

  useEffect(() => {
    document.documentElement.style.setProperty('--brand-accent', accent);
    document.title = `${branding.company_name} — Water Plant Telemetry`;
  }, [accent, branding.company_name]);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }, []);

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    navigate('/login', { replace: true });
  }

  const navItems = [
    { to: '/', label: 'Fleet Overview', icon: LayoutDashboard },
    { to: '/alarms', label: 'Alarms & Push', icon: Bell, badge: activeAlarmsCount },
    { to: '/reports', label: 'Reports & Export', icon: FileSpreadsheet },
    ...(user.role === 'admin' ? [{ to: '/admin', label: 'Admin Console', icon: Settings }] : []),
  ];

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-50">
      {/* Mobile Header */}
      <header className="lg:hidden flex items-center justify-between px-4 py-3 bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="flex items-center gap-2.5 min-w-0">
          {branding.logo_data_url ? (
            <img
              src={branding.logo_data_url}
              alt={branding.company_name}
              className="w-8 h-8 rounded object-contain bg-slate-50 border border-slate-200"
            />
          ) : (
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center text-white shrink-0"
              style={{ backgroundColor: accent }}
            >
              <Droplets className="w-5 h-5" />
            </div>
          )}
          <span className="font-semibold text-slate-900 truncate">{branding.company_name}</span>
        </div>
        <button
          onClick={() => setMobileOpen(!mobileOpen)}
          className="p-2 rounded-lg text-slate-600 hover:bg-slate-100"
          aria-label="Toggle Menu"
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </header>

      {/* Sidebar */}
      <aside
        className={`${
          mobileOpen ? 'fixed inset-0 z-40 flex' : 'hidden'
        } lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-slate-900 text-slate-100`}
      >
        <div className="flex flex-col flex-1 min-h-0 w-64 bg-slate-900">
          {/* Brand */}
          <div className="flex items-center justify-between px-5 py-5 border-b border-slate-800">
            <Link to="/" className="flex items-center gap-3 min-w-0" onClick={() => setMobileOpen(false)}>
              {branding.logo_data_url ? (
                <img
                  src={branding.logo_data_url}
                  alt={branding.company_name}
                  className="w-9 h-9 rounded-lg object-contain bg-white p-0.5 shrink-0"
                />
              ) : (
                <div
                  className="w-9 h-9 rounded-lg flex items-center justify-center text-white shrink-0 shadow-sm"
                  style={{ backgroundColor: accent }}
                >
                  <Droplets className="w-5 h-5" />
                </div>
              )}
              <div className="min-w-0">
                <p className="font-semibold text-sm text-white truncate">{branding.company_name}</p>
                <p className="text-[11px] text-slate-400 truncate">Water Plant Telemetry</p>
              </div>
            </Link>
            <button
              onClick={() => setMobileOpen(false)}
              className="lg:hidden p-1 text-slate-400 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Navigation */}
          <nav className="flex-1 px-3 py-4 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive =
                item.to === '/'
                  ? pathname === '/' || pathname.startsWith('/sites/')
                  : pathname.startsWith(item.to);

              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                    isActive
                      ? 'text-white bg-slate-800 shadow-inner'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
                  }`}
                  style={isActive ? { borderLeft: `3px solid ${accent}` } : undefined}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="w-4 h-4 shrink-0" />
                    {item.label}
                  </span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-red-600 text-white tabular-nums">
                      {item.badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          {/* Live Polling Status */}
          <div className="px-4 py-3 mx-3 mb-3 rounded-lg bg-slate-800/70 border border-slate-700/60 text-xs">
            <div className="flex items-center gap-2 text-emerald-400 font-medium">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
              <Activity className="w-3.5 h-3.5" />
              <span>Monitor Only (Live)</span>
            </div>
            {lastUpdatedAt && (
              <p className="text-slate-400 mt-1 tabular-nums">
                Synced {new Date(lastUpdatedAt).toLocaleTimeString()}
              </p>
            )}
          </div>

          {/* User Profile */}
          <div className="p-4 border-t border-slate-800 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-medium text-white truncate">{user.full_name}</p>
              <p className="text-xs text-slate-400 capitalize">{user.role} Account</p>
            </div>
            <button
              onClick={handleLogout}
              title="Sign Out"
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
        {mobileOpen && (
          <div className="flex-1 bg-black/50 lg:hidden" onClick={() => setMobileOpen(false)} />
        )}
      </aside>

      {/* Main Content */}
      <main className="flex-1 lg:pl-64 min-w-0">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">{children}</div>
      </main>
    </div>
  );
}
