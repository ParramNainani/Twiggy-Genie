'use client';

import { useEffect, useState } from 'react';
import { api, type User } from '@/components/api';
import { AuthScreen } from '@/components/auth-screen';
import { Genie } from '@/components/genie';

export default function Page() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    api('/api/profile').then((r) => setUser(r.user), (e) => (e.status === 401 ? setUser(null) : setProblem(e.message))); // offline is not logged out
  }, []);
  if (problem) return <main className="loading"><p role="alert">{problem} <button onClick={() => location.reload()}>Reload</button></p></main>;
  if (user === undefined) return <main className="loading" aria-busy="true">Opening Twiggy…</main>;
  return user ? <Genie user={user} onUser={setUser} /> : <AuthScreen onUser={setUser} />;
}
