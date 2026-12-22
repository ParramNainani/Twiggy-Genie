import { randomBytes } from 'node:crypto';
import { db } from '@/lib/db';
import { requireUser, route } from '@/lib/http';

/** Creates a link friends can use to add dishes to this user's cart for the next 3 hours. */
export const POST = (req: Request) =>
  route(async () => {
    const user = await requireUser(req);
    const code = randomBytes(9).toString('base64url');
    const { query } = await db();
    await query('delete from group_links where user_id = $1', [user.id]); // one live link at a time
    await query(`insert into group_links (code, user_id, expires_at) values ($1, $2, now() + interval '3 hours')`, [code, user.id]);
    return { code };
  });
