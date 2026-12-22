import { profileInput, updateProfile } from '@/lib/auth';
import { body, requireUser, route } from '@/lib/http';

export const GET = (req: Request) => route(async () => ({ user: await requireUser(req) }));
export const PUT = (req: Request) =>
  route(async () => {
    const user = await requireUser(req);
    return { user: await updateProfile(user.id, await body(req, profileInput)) };
  });
