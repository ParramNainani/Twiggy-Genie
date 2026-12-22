import { z } from 'zod';
import { searchRestaurants } from '@/lib/commerce';
import { DIETS } from '@/lib/guard';
import { requireUser, route } from '@/lib/http';

const num = z.coerce.number().optional();
const params = z.object({
  query: z.string().max(100).optional(), cuisine: z.string().max(40).optional(), diet: z.enum(DIETS).optional(),
  max_price: num, min_rating: num, max_eta_minutes: num, min_spice: num, max_spice: num,
  sort: z.enum(['rating', 'price', 'eta']).optional(), limit: z.coerce.number().int().min(1).max(20).optional(),
});

export const GET = (req: Request) =>
  route(async () => {
    const user = await requireUser(req);
    return searchRestaurants(user.id, params.parse(Object.fromEntries(new URL(req.url).searchParams)));
  });
