import { useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { useApp } from '../lib/app';
import type { Prefs } from '../lib/types';
import { Card, ErrorBox, Field } from '../components/ui';

export default function Settings() {
  const { me, reload } = useApp();
  const [name, setName] = useState(me.user.name);
  const [prefs, setPrefs] = useState<Prefs>(me.preferences);
  const [pw, setPw] = useState({ current_password: '', new_password: '', repeat: '' });
  const [totp, setTotp] = useState<{ secret: string; otpauth_url: string }>();
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState<Error>();
  const zones = Intl.supportedValuesOf('timeZone');
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setErr(undefined); setMsg('');
    try { await fn(); setMsg(done); await reload(); } catch (e) { setErr(e as Error); }
  };
  const save = (e: FormEvent) => { e.preventDefault(); void run(() => api.put('/auth/profile', { name, preferences: prefs }), 'Settings saved.'); };
  const changePassword = (e: FormEvent) => {
    e.preventDefault();
    if (pw.new_password !== pw.repeat) return setErr(new Error('The new passwords do not match.'));
    void run(async () => { await api.post('/auth/password', pw); setPw({ current_password: '', new_password: '', repeat: '' }); }, 'Password changed.');
  };
  const set = <K extends keyof Prefs>(k: K, v: Prefs[K]) => setPrefs({ ...prefs, [k]: v });
  return (
    <div className="max-w-3xl space-y-4">
      <h1 className="text-xl font-semibold">Settings</h1>
      <ErrorBox error={err} />
      {msg && <p role="status" className="rounded-lg border border-ok/40 px-3 py-2 text-sm text-ok">{msg}</p>}
      <Card title="Profile and preferences">
        <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
          <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} required /></Field>
          <Field label="Email"><input className="input" value={me.user.email} disabled /></Field>
          <Field label="Theme"><select className="input" value={prefs.theme} onChange={(e) => set('theme', e.target.value as Prefs['theme'])}><option value="dark">Dark</option><option value="light">Light</option></select></Field>
          <Field label="Timezone"><select className="input" value={prefs.timezone} onChange={(e) => set('timezone', e.target.value)}>{[...new Set(['UTC', 'Asia/Kolkata', prefs.timezone, ...zones])].map((z) => <option key={z}>{z}</option>)}</select></Field>
          <Field label="Units"><select className="input" value={prefs.units} onChange={(e) => set('units', e.target.value as Prefs['units'])}><option value="metric">Metric</option><option value="imperial">Imperial</option></select></Field>
          <Field label="Refresh interval (seconds)"><input type="number" min={2} max={300} className="input" value={prefs.refresh_seconds} onChange={(e) => set('refresh_seconds', Number(e.target.value))} /></Field>
          <Field label="Default date range"><select className="input" value={prefs.default_range} onChange={(e) => set('default_range', e.target.value)}>{['15m', '1h', '24h', '7d', '30d'].map((r) => <option key={r}>{r}</option>)}</select></Field>
          <label className="flex items-center gap-2 self-end text-sm"><input type="checkbox" checked={prefs.email_alerts} onChange={(e) => set('email_alerts', e.target.checked)} />Email me alerts (needs SMTP on the server)</label>
          <div className="sm:col-span-2"><button className="btn btn-primary">Save</button></div>
        </form>
      </Card>
      <Card title="Change password">
        <form onSubmit={changePassword} className="grid gap-3 sm:grid-cols-3">
          {([['current_password', 'Current password'], ['new_password', 'New password (10+)'], ['repeat', 'Repeat new password']] as const).map(([k, label]) => (
            <Field key={k} label={label}><input type="password" required className="input" autoComplete={k === 'current_password' ? 'current-password' : 'new-password'} value={pw[k]} onChange={(e) => setPw({ ...pw, [k]: e.target.value })} /></Field>
          ))}
          <div className="sm:col-span-3"><button className="btn btn-primary">Change password</button></div>
        </form>
      </Card>
      {me.user.role === 'admin' && (
        <Card title="Two-factor authentication">
          {me.user.totp_enabled ? (
            <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void run(() => api.post('/auth/totp/disable', { password: code }), 'Two-factor authentication turned off.').then(() => setCode('')); }}>
              <Field label="It is on. Enter your password to turn it off"><input type="password" className="input" value={code} onChange={(e) => setCode(e.target.value)} required /></Field>
              <button className="btn btn-danger">Turn off</button>
            </form>
          ) : totp ? (
            <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void run(() => api.post('/auth/totp/enable', { code }), 'Two-factor authentication is on.').then(() => { setTotp(undefined); setCode(''); }); }}>
              <p className="text-sm">Add this key to your authenticator app, then enter the 6-digit code.</p>
              <code className="block break-all rounded bg-panel2 p-2 text-sm">{totp.secret}</code>
              <input aria-label="Authentication code" className="input max-w-40" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} required />
              <button className="btn btn-primary">Confirm</button>
            </form>
          ) : <button className="btn" onClick={() => api.post<{ secret: string; otpauth_url: string }>('/auth/totp/setup').then(setTotp, setErr)}>Set up</button>}
        </Card>
      )}
    </div>
  );
}
