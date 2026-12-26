import { profileInput, updateProfile } from '@/lib/auth';
import { body, requireUser, route } from '@/lib/http';

export const GET = (req: Request) => route(async () => ({ user: await requireUser(req) }));
export const PUT = (req: Request) =>
  route(async () => {
    const user = await requireUser(req);
    // Required here: a client that leaves allergens out must not clear the saved ones.
    const input = profileInput.extend({ allergens: profileInput.shape.allergens.unwrap() });
    return { user: await updateProfile(user.id, await body(req, input)) };
  });
