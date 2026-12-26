import { getOrder } from '@/lib/commerce';
import { requireUser, route } from '@/lib/http';

export const maxDuration = 300;
type Ctx = { params: Promise<{ id: string }> };

/** Live tracking over SSE: one event per status change. The browser reconnects by itself if this ends early. */
export const GET = (req: Request, { params }: Ctx) =>
  route(async () => {
    const user = await requireUser(req);
    const { id } = await params;
    await getOrder(user.id, id); // 404 before the stream opens
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        let last = '';
        const stopAt = Date.now() + 280_000;
        // If the browser goes away or the database fails, the stream ends. An open page then reconnects by itself.
        try {
          while (!req.signal.aborted && Date.now() < stopAt) {
            const order = await getOrder(user.id, id);
            if (order.status !== last) {
              last = order.status;
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(order)}\n\n`));
            } else controller.enqueue(encoder.encode(': still here\n\n'));
            if (last === 'DELIVERED' || last === 'CANCELLED') break;
            await new Promise((r) => setTimeout(r, 3000));
          }
        } finally {
          controller.close();
        }
      },
    });
    return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform' } });
  });
