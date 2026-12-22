import { previewOrder } from '@/lib/commerce';
import { requireUser, route } from '@/lib/http';

export const POST = (req: Request) => route(async () => previewOrder((await requireUser(req)).id));
