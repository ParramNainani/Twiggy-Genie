import { z } from 'zod';
import { issueToken, login } from '@/lib/auth';
import { body, route, setSession } from '@/lib/http';

export const POST = (req: Request) =>
  route(async () => {
    const { email, password } = await body(req, z.object({ email: z.string().max(200), password: z.string().max(200) }));
    const user = await login(email, password);
    await setSession(await issueToken(user.id, 'session'));
    return { user };
  });
