import { cookies } from 'next/headers';
import { revokeToken } from '@/lib/auth';
import { COOKIE, route } from '@/lib/http';

export const POST = () =>
  route(async () => {
    const jar = await cookies();
    const token = jar.get(COOKIE)?.value;
    if (token) await revokeToken(token);
    jar.delete(COOKIE);
    return { ok: true };
  });
