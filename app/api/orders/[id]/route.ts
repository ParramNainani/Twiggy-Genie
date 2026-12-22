import { cancelOrder, getOrder } from '@/lib/commerce';
import { requireUser, route } from '@/lib/http';

type Ctx = { params: Promise<{ id: string }> };
export const GET = (req: Request, { params }: Ctx) =>
  route(async () => getOrder((await requireUser(req)).id, (await params).id));
export const DELETE = (req: Request, { params }: Ctx) =>
  route(async () => cancelOrder((await requireUser(req)).id, (await params).id));
