'use client';

import { useState } from 'react';
import { api, type User } from './api';
import { Feast } from './art';
import { ProfileFields, readProfile } from './profile-fields';

export function AuthScreen({ onUser }: { onUser: (u: User) => void }) {
  const [mode, setMode] = useState<'login' | 'signup'>('signup');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const login = { email: f.get('email'), password: f.get('password') };
    setBusy(true);
    setError('');
    try {
      onUser((await api(`/api/auth/${mode}`, 'POST', mode === 'signup' ? { ...readProfile(form), ...login } : login)).user);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <section className="pitch">
        <p className="brand">Twiggy</p>
        <h1>Say it how you’d say it to a friend.</h1>
        <blockquote>“Something spicy under ₹300, here in 30 minutes. No peanuts, I’m vegetarian.”</blockquote>
        <p>Genie finds the dish, checks it against your diet and allergies, and shows you the bill. Nothing is ordered until you say yes.</p>
        <Feast />
      </section>
      <form onSubmit={submit} className="card">
        <h2>{mode === 'signup' ? 'Create your account' : 'Welcome back'}</h2>
        {/* Kept on the page while logging in, so an allergy already ticked is not lost by switching back. */}
        <fieldset disabled={mode === 'login'} style={{ display: mode === 'login' ? 'none' : 'contents' }}><ProfileFields /></fieldset>
        <label>Email<input name="email" type="email" required autoComplete="email" /></label>
        <label>Password
          <input name="password" type="password" required minLength={mode === 'signup' ? 8 : 1} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{mode === 'signup' ? 'Create account' : 'Log in'}</button>
        <button type="button" className="link" onClick={() => { setMode(mode === 'signup' ? 'login' : 'signup'); setError(''); }}>
          {mode === 'signup' ? 'I already have an account' : 'I’m new here'}
        </button>
      </form>
    </main>
  );
}
