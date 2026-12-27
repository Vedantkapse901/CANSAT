import { useEffect, useState, type FormEvent } from 'react';
import { Activity, Eye, EyeOff } from 'lucide-react';
import { api, ApiError, setCsrf } from '../lib/api';
import { ErrorBox, Field } from '../components/ui';

export default function Login({ appName, expired, onDone }: { appName: string; expired: boolean; onDone: () => Promise<void> }) {
  const reset = new URLSearchParams(location.search).get('token');
  const [mode, setMode] = useState<'login' | 'forgot' | 'reset'>(reset ? 'reset' : 'login');
  const [form, setForm] = useState({ email: '', password: '', totp: '', remember: false });
  const [show, setShow] = useState(false);
  const [needCode, setNeedCode] = useState(false);
  const [error, setError] = useState<ApiError>();
  const [note, setNote] = useState(expired ? 'Your session expired. Sign in again.' : '');
  const [busy, setBusy] = useState(false);
  const csrf = () => api.get<{ csrf_token: string }>('/auth/csrf').then((r) => setCsrf(r.csrf_token));
  useEffect(() => { void csrf().catch(setError); }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError(undefined); setNote('');
    try {
      await csrf();
      if (mode === 'forgot') {
        await api.post('/auth/forgot', { email: form.email });
        setNote('If that account exists and email is configured on the server, a reset link has been sent.');
      } else if (mode === 'reset') {
        await api.post('/auth/reset', { token: reset, password: form.password });
        history.replaceState(null, '', '/'); setMode('login'); setForm({ ...form, password: '' }); setNote('Password updated. Sign in.');
      } else {
        const r = await api.post<{ csrf_token: string }>('/auth/login', { ...form, totp: form.totp || undefined });
        setCsrf(r.csrf_token);
        await onDone();
      }
    } catch (err) {
      const x = err as ApiError;
      if (x.code === 'totp_required') setNeedCode(true);
      setError(x);
    } finally { setBusy(false); }
  };

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-2xl border border-line bg-panel p-7">
        <div className="text-center"><Activity className="mx-auto text-accent" size={36} aria-hidden /><h1 className="mt-2 text-lg font-semibold">{appName}</h1>
          <p className="text-sm text-muted">{mode === 'login' ? 'Sign in to continue' : mode === 'forgot' ? 'Reset your password' : 'Choose a new password'}</p></div>
        {note && <p role="status" className="text-sm text-accent">{note}</p>}
        <ErrorBox error={error} />
        {mode !== 'reset' && <Field label="Email"><input type="email" required autoFocus autoComplete="username" className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>}
        {mode !== 'forgot' && (
          <Field label={mode === 'reset' ? 'New password (10+ characters)' : 'Password'}>
            <span className="relative block">
              <input type={show ? 'text' : 'password'} required autoComplete={mode === 'reset' ? 'new-password' : 'current-password'} className="input pr-10" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
              <button type="button" className="absolute inset-y-0 right-0 px-3 text-muted" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)}>{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>
            </span>
          </Field>
        )}
        {mode === 'login' && needCode && <Field label="Authentication code"><input inputMode="numeric" autoComplete="one-time-code" className="input" value={form.totp} onChange={(e) => setForm({ ...form, totp: e.target.value })} /></Field>}
        {mode === 'login' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.remember} onChange={(e) => setForm({ ...form, remember: e.target.checked })} />Remember me for 30 days</label>}
        <button className="btn btn-primary w-full" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : mode === 'forgot' ? 'Send reset link' : 'Save password'}</button>
        {mode !== 'reset' && <button type="button" className="w-full text-sm text-muted hover:text-accent" onClick={() => { setMode(mode === 'login' ? 'forgot' : 'login'); setError(undefined); }}>{mode === 'login' ? 'Forgot password?' : 'Back to sign in'}</button>}
      </form>
    </main>
  );
}
