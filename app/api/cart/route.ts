import { z } from 'zod';
import { addToCart, updateCartItem, viewCart } from '@/lib/commerce';
import { body, requireUser, route } from '@/lib/http';

const add = z.object({ dish_id: z.string().max(20), quantity: z.number().int().min(1).max(50).default(1), replace_cart: z.boolean().default(false) });
const set = z.object({ dish_id: z.string().max(20), quantity: z.number().int().min(0).max(50) });

export const GET = (req: Request) => route(async () => viewCart((await requireUser(req)).id));
export const POST = (req: Request) => route(async () => addToCart((await requireUser(req)).id, await body(req, add)));
export const PATCH = (req: Request) =>
  route(async () => {
    const user = await requireUser(req);
    const { dish_id, quantity } = await body(req, set);
    // The person pressed the button themselves, so a limit they typed earlier no longer applies.
    return updateCartItem(user.id, dish_id, quantity, 0);
  });
