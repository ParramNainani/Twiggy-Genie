import { requireUser, route } from '@/lib/http';
import { weatherIn } from '@/lib/weather';

export const GET = (req: Request) => route(async () => ({ weather: await weatherIn((await requireUser(req)).city) }));
