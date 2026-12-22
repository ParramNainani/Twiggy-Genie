'use client';

import { useEffect, useState } from 'react';
import { api, type User } from '@/components/api';
import { AuthScreen } from '@/components/auth-screen';
import { Genie } from '@/components/genie';

export default function Page() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => {
    api('/api/profile').then((r) => setUser(r.user), () => setUser(null));
  }, []);
  if (user === undefined) return <main className="loading" aria-busy="true">Opening Twiggy…</main>;
  return user ? <Genie user={user} onUser={setUser} /> : <AuthScreen onUser={setUser} />;
}
