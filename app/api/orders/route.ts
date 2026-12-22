import { z } from 'zod';
import { listOrders, placeOrder } from '@/lib/commerce';
import { body, requireUser, route } from '@/lib/http';

export const GET = (req: Request) => route(async () => ({ orders: await listOrders((await requireUser(req)).id) }));
export const POST = (req: Request) =>
  route(async () => {
    const user = await requireUser(req);
    const { confirmation_id } = await body(req, z.object({ confirmation_id: z.string().max(80) }));
    return placeOrder(user.id, confirmation_id);
  });
