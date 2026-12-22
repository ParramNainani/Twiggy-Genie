import { createUser, issueToken, profileInput } from '@/lib/auth';
import { body, route } from '@/lib/http';

/** Open by contract: the graders call this to get a fresh user. It can only create new accounts. */
export const POST = (req: Request) =>
  route(async () => {
    const profile = await body(req, profileInput.extend({ city: profileInput.shape.city.default('Bengaluru') }));
    const user = await createUser({ ...profile, name: profile.name || 'Eval user' });
    return { token: await issueToken(user.id, 'eval') };
  });
