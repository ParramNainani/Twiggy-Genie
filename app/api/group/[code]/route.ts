import { z } from 'zod';
import { getUser } from '@/lib/auth';
import { addToCart, getMenu, viewCart } from '@/lib/commerce';
import { db } from '@/lib/db';
import { TwiggyError } from '@/lib/errors';
import { body, route } from '@/lib/http';

type Ctx = { params: Promise<{ code: string }> };

/** The code only lets a friend see the restaurant's menu and add to the cart. Never the address, never ordering. */
async function hostOf(params: Ctx['params']) {
  const { query } = await db();
  const [row] = await query('select user_id from group_links where code = $1 and expires_at > now()', [(await params).code]);
  if (!row) throw new TwiggyError('LINK_EXPIRED', 'This group link has expired. Ask your friend for a new one.', {}, 404);
  return row.user_id as string;
}
async function view(hostId: string) {
  const cart = await viewCart(hostId);
  const menu = cart.restaurant ? await getMenu(hostId, cart.restaurant.restaurant_id) : null;
  return {
    host: (await getUser(hostId))?.name || 'Your friend',
    restaurant: cart.restaurant,
    items: cart.items.map(({ dish_id, name, quantity, line_total, added_by }) => ({ dish_id, name, quantity, line_total, added_by })),
    total: cart.total,
    // Blocked dishes are left out without a reason, so the link does not reveal the host's allergies.
    dishes: menu?.dishes.filter((d) => d.orderable).map(({ dish_id, name, price, spice_level, veg_type }) => ({ dish_id, name, price, spice_level, veg_type })) ?? [],
  };
}

export const GET = (_: Request, { params }: Ctx) => route(async () => view(await hostOf(params)));
export const POST = (req: Request, { params }: Ctx) =>
  route(async () => {
    const hostId = await hostOf(params);
    const { dish_id, name } = await body(req, z.object({ dish_id: z.string().max(20), name: z.string().trim().min(1).max(30) }));
    const { dishes } = await view(hostId);
    if (!dishes.some((d) => d.dish_id === dish_id))
      throw new TwiggyError('NOT_AVAILABLE', 'That dish cannot be added to this group order.');
    await addToCart(hostId, { dish_id, added_by: name }).catch((e) => {
      // The host's spending limit is private too.
      throw e.code === 'OVER_LIMIT' ? new TwiggyError('NOT_AVAILABLE', 'That dish would make this group order too expensive.') : e;
    });
    return view(hostId);
  });
