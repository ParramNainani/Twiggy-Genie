import { createUser, issueToken, signupInput } from '@/lib/auth';
import { body, route, setSession } from '@/lib/http';

export const POST = (req: Request) =>
  route(async () => {
    const { email, password, ...profile } = await body(req, signupInput);
    const user = await createUser(profile, { email, password });
    await setSession(await issueToken(user.id, 'session'));
    return { user };
  });
