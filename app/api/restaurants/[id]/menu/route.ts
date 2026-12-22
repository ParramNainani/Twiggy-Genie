import { getMenu } from '@/lib/commerce';
import { requireUser, route } from '@/lib/http';

export const GET = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  route(async () => getMenu((await requireUser(req)).id, (await params).id));
