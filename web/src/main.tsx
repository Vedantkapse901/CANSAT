import { lazy, StrictMode, Suspense, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Activity, Bell, ChartLine, Cpu, LayoutDashboard, LogOut, MapPin, Menu, Move3d, PanelLeftClose, PanelLeftOpen, Radio, Settings as Cog, Shield, Thermometer, WifiOff } from 'lucide-react';
import { api, ApiError, setCsrf } from './lib/api';
import { AppContext, useApp } from './lib/app';
import type { Device, Me } from './lib/types';
import { ErrorBox, Loading } from './components/ui';
import Login from './pages/Login';
import './index.css';

const pages = {
  Dashboard: lazy(() => import('./pages/Dashboard')), Environment: lazy(() => import('./pages/Environment')),
  Motion: lazy(() => import('./pages/Motion')), Gps: lazy(() => import('./pages/Gps')), Analytics: lazy(() => import('./pages/Analytics')),
  Diagnostics: lazy(() => import('./pages/Diagnostics')), Alerts: lazy(() => import('./pages/Alerts')), Devices: lazy(() => import('./pages/Devices')),
  Settings: lazy(() => import('./pages/Settings')), Admin: lazy(() => import('./pages/Admin')),
};
const NAV = [
  ['/', 'Dashboard', LayoutDashboard], ['/environment', 'Environment', Thermometer], ['/motion', 'Motion', Move3d], ['/gps', 'GPS tracking', MapPin],
  ['/analytics', 'Analytics', ChartLine], ['/diagnostics', 'Diagnostics', Radio], ['/alerts', 'Alerts', Bell], ['/devices', 'Devices', Cpu], ['/settings', 'Settings', Cog],
] as const;

function Shell({ signOut }: { signOut: () => void }) {
  const { me, devices, device, selectDevice } = useApp();
  const [open, setOpen] = useState(false);
  const [mini, setMini] = useState(() => localStorage.getItem('tcc.mini') === '1');
  const [online, setOnline] = useState(navigator.onLine);
  const location = useLocation();
  useEffect(() => { setOpen(false); scrollTo(0, 0); }, [location.pathname]);
  useEffect(() => localStorage.setItem('tcc.mini', mini ? '1' : '0'), [mini]);
  useEffect(() => {
    const f = () => setOnline(navigator.onLine);
    addEventListener('online', f); addEventListener('offline', f);
    return () => { removeEventListener('online', f); removeEventListener('offline', f); };
  }, []);
  const links = [...NAV, ...(me.user.role === 'admin' ? [['/admin', 'Admin', Shield] as const] : [])];
  return (
    <div className="flex min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-panel focus:p-2">Skip to content</a>
      {open && <button aria-label="Close menu" className="fixed inset-0 z-30 bg-black/50 lg:hidden" onClick={() => setOpen(false)} />}
      <aside className={`fixed inset-y-0 z-40 flex shrink-0 flex-col border-r border-line bg-panel lg:sticky lg:top-0 lg:h-screen ${open ? 'left-0' : '-left-64 lg:left-0'} ${mini ? 'w-60 lg:w-16' : 'w-60'}`}>
        <div className="flex h-14 items-center gap-2 border-b border-line px-4">
          {me.settings.logo_url ? <img src={me.settings.logo_url} alt="" className="h-7 w-7 object-contain" /> : <Activity className="shrink-0 text-accent" aria-hidden />}
          <span className={`truncate text-sm font-semibold ${mini ? 'lg:hidden' : ''}`}>{me.settings.app_name}</span>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto p-2" aria-label="Main">
          {links.map(([to, label, Icon]) => (
            <NavLink key={to} to={to} end={to === '/'} title={label} className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2 text-sm ${isActive ? 'bg-panel2 text-accent' : 'text-muted hover:text-text'}`}>
              <Icon size={18} className="shrink-0" aria-hidden /><span className={mini ? 'lg:sr-only' : ''}>{label}</span>
            </NavLink>
          ))}
        </nav>
        <button className="hidden items-center justify-center border-t border-line p-3 text-muted lg:flex" onClick={() => setMini(!mini)} aria-label={mini ? 'Expand sidebar' : 'Collapse sidebar'}>
          {mini ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
        </button>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line bg-panel px-4">
          <button className="btn lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={16} /></button>
          {devices.some((d) => d.type === 'transmitter') && (
            <select aria-label="Device" className="input w-auto max-w-[45vw]" value={device?.id ?? ''} onChange={(e) => selectDevice(Number(e.target.value))}>
              {devices.filter((d) => d.type === 'transmitter').map((d) => <option key={d.id} value={d.id}>{d.name}{d.is_demo ? ' (simulated)' : ''}</option>)}
            </select>
          )}
          {!online && <span role="status" className="flex items-center gap-1 text-sm text-bad"><WifiOff size={15} />Offline</span>}
          <span className="ml-auto hidden text-sm text-muted sm:block">{me.user.name}</span>
          <button className="btn ml-auto sm:ml-0" onClick={signOut}><LogOut size={15} />Sign out</button>
        </header>
        <main id="main" className="mx-auto w-full max-w-[1500px] p-4 md:p-6">
          <Suspense fallback={<Loading />}>
            <Routes>
              <Route path="/" element={<pages.Dashboard />} />
              <Route path="/environment" element={<pages.Environment />} />
              <Route path="/motion" element={<pages.Motion />} />
              <Route path="/gps" element={<pages.Gps />} />
              <Route path="/analytics" element={<pages.Analytics />} />
              <Route path="/diagnostics" element={<pages.Diagnostics />} />
              <Route path="/alerts" element={<pages.Alerts />} />
              <Route path="/devices" element={<pages.Devices />} />
              <Route path="/settings" element={<pages.Settings />} />
              <Route path="/admin/*" element={<pages.Admin />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </main>
      </div>
    </div>
  );
}

function Root() {
  const [me, setMe] = useState<Me | null>();
  const [devices, setDevices] = useState<Device[]>([]);
  const [selected, setSelected] = useState(() => Number(localStorage.getItem('tcc.device')));
  const [appName, setAppName] = useState('Telemetry Control Center');
  const [expired, setExpired] = useState(false);
  const [fatal, setFatal] = useState<ApiError>();

  const load = useCallback(async () => {
    try {
      const m = await api.get<Me>('/auth/me');
      setCsrf(m.csrf_token);
      setDevices(await api.get<Device[]>('/devices'));
      setMe(m); setFatal(undefined); setExpired(false);
    } catch (e) {
      const err = e as ApiError;
      if (err.status === 401) setMe(null); else setFatal(err);
    }
  }, []);

  useEffect(() => {
    void load();
    api.get<{ app_name: string }>('/health').then((h) => setAppName(h.app_name), () => {});
    const onExpired = () => { setExpired(true); setMe(null); };
    addEventListener('tcc:expired', onExpired);
    return () => removeEventListener('tcc:expired', onExpired);
  }, [load]);

  useEffect(() => {
    document.documentElement.dataset.theme = me?.preferences.theme ?? 'dark';
    document.title = me?.settings.app_name ?? appName;
  }, [me, appName]);

  // Keep online/offline markers current.
  useEffect(() => {
    if (!me) return;
    const t = setInterval(() => { if (!document.hidden) api.get<Device[]>('/devices').then(setDevices, () => {}); }, 15000);
    return () => clearInterval(t);
  }, [me]);

  if (fatal && !me) return <main className="mx-auto max-w-md space-y-3 p-8"><ErrorBox error={fatal} /><button className="btn" onClick={() => void load()}>Retry</button></main>;
  if (me === undefined) return <main className="p-8"><Loading /></main>;
  if (me === null) return <Login appName={appName} expired={expired} onDone={load} />;
  const tx = devices.filter((d) => d.type === 'transmitter');
  const device = tx.find((d) => d.id === selected) ?? tx[0] ?? null;
  return (
    <AppContext.Provider value={{ me, devices, device, reload: load, selectDevice: (id) => { setSelected(id); localStorage.setItem('tcc.device', String(id)); } }}>
      <Shell signOut={() => { void api.post('/auth/logout').finally(() => setMe(null)); }} />
    </AppContext.Provider>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter><Root /></BrowserRouter></StrictMode>);
