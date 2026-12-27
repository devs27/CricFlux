import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import type { PublicUser } from '@cricflux/shared';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { Logo } from '@/components/brand/Logo';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/primitives';

export default function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const nav = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/app';
  const { token, setAuth } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const signup = mode === 'signup';
  if (token) return <Navigate to={from} replace />;

  const nameBad = signup && name.trim().length < 2;
  const emailBad = !/^\S+@\S+\.\S+$/.test(email);
  const passBad = signup ? password.length < 8 || !/[a-zA-Z]/.test(password) || !/\d/.test(password) : password.length < 1;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (nameBad || emailBad || passBad) return;
    setBusy(true); setErr(null);
    try {
      const r = await api<{ token: string; user: PublicUser }>(`/api/auth/${mode}`, { method: 'POST', auth: false, body: signup ? { name: name.trim(), email, password } : { email, password } });
      setAuth(r.token, r.user);
      nav(from, { replace: true });
    } catch (e2) { setErr(e2 instanceof ApiError ? e2.message : 'Something went wrong'); }
    finally { setBusy(false); }
  }

  return (
    <div className="grid min-h-dvh place-items-center bg-grid px-4 py-10">
      <div className="w-full max-w-md">
        <Link to="/" className="mb-8 flex justify-center" aria-label="CricFlux home"><Logo /></Link>
        <form onSubmit={submit} noValidate className="card-premium space-y-4 rounded-3xl p-7" aria-labelledby="auth-title">
          <div><h1 id="auth-title" className="font-display text-4xl font-extrabold uppercase text-white">{signup ? 'Join the stands' : 'Welcome back'}</h1><p className="text-sm text-slate-400">{signup ? 'Create a fan account to predict, chat and climb the leaderboard.' : 'Log in to continue.'}</p></div>
          {signup && <div><label htmlFor="name" className="mb-1.5 block text-sm font-medium text-slate-300">Display name</label><Input id="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname" invalid={touched && nameBad} aria-describedby={touched && nameBad ? 'name-err' : undefined} />{touched && nameBad && <p id="name-err" className="mt-1 text-xs text-wicket">At least 2 characters.</p>}</div>}
          <div><label htmlFor="email" className="mb-1.5 block text-sm font-medium text-slate-300">Email</label><Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" invalid={touched && emailBad} aria-describedby={touched && emailBad ? 'email-err' : undefined} />{touched && emailBad && <p id="email-err" className="mt-1 text-xs text-wicket">Enter a valid email address.</p>}</div>
          <div>
            <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-slate-300">Password</label>
            <div className="relative"><Input id="password" type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={signup ? 'new-password' : 'current-password'} className="pr-12" invalid={touched && passBad} aria-describedby="pw-hint" />
              <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white" aria-label={show ? 'Hide password' : 'Show password'}>{show ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}</button></div>
            <p id="pw-hint" className={`mt-1 text-xs ${touched && passBad ? 'text-wicket' : 'text-slate-500'}`}>{signup ? 'At least 8 characters, with a letter and a number.' : ''}</p>
          </div>
          {err && <p role="alert" className="rounded-lg bg-wicket/10 px-3 py-2 text-sm text-wicket">{err}</p>}
          <Button type="submit" size="lg" className="w-full" loading={busy}>{signup ? 'Create account' : 'Log in'}</Button>
          <p className="text-center text-sm text-slate-400">{signup ? <>Already a fan? <Link className="font-semibold text-lime hover:underline" to="/login">Log in</Link></> : <>New here? <Link className="font-semibold text-lime hover:underline" to="/signup">Create an account</Link></>}</p>
        </form>
        <p className="mt-4 text-center text-xs text-slate-500">You can also <Link to="/app" className="underline">watch without an account</Link>.</p>
      </div>
    </div>
  );
}
