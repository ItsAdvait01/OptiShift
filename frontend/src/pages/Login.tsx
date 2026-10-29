import { useState } from 'react';
import type { FormEvent } from 'react';
import { KeyRound, LoaderCircle, Moon, Sun, UserPlus, Zap } from 'lucide-react';
import { bootstrapAccount, friendlyErrorMessage, login, storeAccessToken } from '../api';
import { PrimaryButton } from '../components/ui';
import { useTheme } from '../theme';

export default function Login({ onAuthenticated }: { onAuthenticated: () => Promise<void> }) {
  const { theme, toggleTheme } = useTheme();
  const [mode, setMode] = useState<'login' | 'bootstrap'>('login');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = mode === 'bootstrap'
        ? await bootstrapAccount(email, displayName, password)
        : await login(email, password);
      storeAccessToken(response.access_token);
      await onAuthenticated();
    } catch (submitError: unknown) {
      setError(friendlyErrorMessage(submitError));
    } finally {
      setBusy(false);
    }
  }

  return <main className="flex min-h-screen items-center justify-center px-4 py-8 text-ink">
    <section className="w-full max-w-md rounded-xl border border-line bg-surface p-6 shadow-panel sm:p-8">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-dark text-on-brand-dark shadow-soft"><Zap className="h-5 w-5" /></div><div><h1 className="text-xl font-extrabold tracking-tight text-ink">OptiShift</h1><p className="mt-0.5 text-[10px] font-bold uppercase tracking-widest text-muted">Operations engine</p></div></div>
        <button type="button" className="shell-icon-button" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Use light mode' : 'Use dark mode'} title={theme === 'dark' ? 'Use light mode' : 'Use dark mode'}>{theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}</button>
      </div>
      <div className="mt-8"><p className="text-[10px] font-bold uppercase tracking-wider text-brand">Workspace access</p><h2 className="mt-2 text-2xl font-bold tracking-tight text-ink">{mode === 'bootstrap' ? 'Set up the workspace owner' : 'Welcome back'}</h2><p className="mt-2 text-[13px] leading-relaxed text-muted">{mode === 'bootstrap' ? 'Create the first owner account for this local workspace.' : 'Sign in with your workspace account to continue.'}</p></div>
      {error && <div role="alert" className="mt-5 rounded-lg border border-coral/25 bg-coral-soft p-3 text-[13px] text-on-coral-soft">{error}</div>}
      <form onSubmit={submit} className="mt-6 space-y-4">
        {mode === 'bootstrap' && <label className="block text-[12px] font-semibold text-ink-2">Display name<input required value={displayName} onChange={(event) => setDisplayName(event.target.value)} className="mt-1 block h-10 w-full rounded-lg border border-line-strong bg-surface-muted px-3 text-ink" /></label>}
        <label className="block text-[12px] font-semibold text-ink-2">Email<input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} className="mt-1 block h-10 w-full rounded-lg border border-line-strong bg-surface-muted px-3 text-ink" /></label>
        <label className="block text-[12px] font-semibold text-ink-2">Password<input required minLength={8} type="password" value={password} onChange={(event) => setPassword(event.target.value)} className="mt-1 block h-10 w-full rounded-lg border border-line-strong bg-surface-muted px-3 text-ink" /></label>
        <div className="grid [&>button]:w-full"><PrimaryButton type="submit" disabled={busy}>{busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : mode === 'bootstrap' ? <UserPlus className="h-4 w-4" /> : <KeyRound className="h-4 w-4" />}{busy ? 'Working…' : mode === 'bootstrap' ? 'Create owner account' : 'Sign in'}</PrimaryButton></div>
      </form>
      <button type="button" onClick={() => { setMode(mode === 'login' ? 'bootstrap' : 'login'); setError(null); }} className="mt-5 inline-flex w-full items-center justify-center text-[12px] font-semibold text-brand hover:underline">{mode === 'login' ? 'First run? Set up the owner account' : 'Already have an account? Sign in'}</button>
    </section>
  </main>;
}
