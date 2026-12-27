import { consumeStream, createUIMessageStreamResponse, toUIMessageStream, type UIMessage } from 'ai';
import { z } from 'zod';
import { hasModelKey, runGenie, trim, MODEL_ID } from '@/lib/agent';
import { db } from '@/lib/db';
import { TwiggyError } from '@/lib/errors';
import { body, requireUser, route } from '@/lib/http';

export const maxDuration = 120;

// History lives on the server. If the browser sent it, a page could invent a preview the user never saw.
async function load(userId: string): Promise<{ messages: UIMessage[]; answering: boolean }> {
  const [row] = await (await db()).query(
    `select messages, updated_at > now() - make_interval(secs => $2) as recent from chats where user_id = $1`, [userId, maxDuration]);
  const messages: UIMessage[] = row?.messages ?? [];
  // A message with no reply yet: Genie is still on it, unless its time is up.
  return { messages, answering: messages.at(-1)?.role === 'user' && row.recent };
}
/** Adds messages to what is stored now, not to what this request loaded, so two messages at once keep each other. */
async function append(userId: string, added: UIMessage[]) {
  await (await db()).tx(async (q) => {
    await q('insert into chats (user_id) values ($1) on conflict do nothing', [userId]);
    const [{ messages }] = await q('select messages from chats where user_id = $1 for update', [userId]);
    await q('update chats set messages = $2::jsonb, updated_at = now() where user_id = $1', [userId, JSON.stringify(trim([...messages, ...added]))]);
  });
}

/** Anyone can sign up, so the model key needs a ceiling. MCP and the REST API are not affected. */
async function countTurn() {
  const [{ turns }] = await (await db()).query(
    `insert into chat_days values (current_date, 1) on conflict (day) do update set turns = chat_days.turns + 1 returning turns`,
  );
  if (turns > (Number(process.env.GENIE_DAILY_TURNS) || 400))
    throw new TwiggyError('DAILY_LIMIT', 'Genie has reached its limit for today. Try again tomorrow.', {}, 429);
}

export const GET = (req: Request) => route(async () => load((await requireUser(req)).id));
export const DELETE = (req: Request) =>
  route(async () => {
    await (await db()).query('delete from chats where user_id = $1', [(await requireUser(req)).id]);
    return { ok: true };
  });

export const POST = (req: Request) =>
  route(async () => {
    const user = await requireUser(req);
    const { id, text } = await body(req, z.object({
      id: z.string().regex(/^[\w-]{1,40}$/).optional(), // lets the page check later that this message arrived
      text: z.string().trim().min(1).max(1000),
    }));
    if (!hasModelKey())
      throw new TwiggyError('NO_MODEL_KEY', 'Genie has no model key. Set ANTHROPIC_API_KEY or GOOGLE_GENERATIVE_AI_API_KEY.', {}, 503);
    await countTurn();
    const { messages: history } = await load(user.id);
    const message: UIMessage = { id: id ?? crypto.randomUUID(), role: 'user', parts: [{ type: 'text', text }] };
    // Saved before the reply, so a page that is reloaded or loses its connection still finds its message.
    const [result] = await Promise.all([runGenie({ user, history, message }), append(user.id, [message])]);
    return createUIMessageStreamResponse({
      consumeSseStream: consumeStream, // finish and save the turn even if the browser disconnects
      stream: toUIMessageStream({
        stream: result.stream,
        originalMessages: [...history, message],
        generateMessageId: () => crypto.randomUUID(),
        sendReasoning: false,
        messageMetadata: ({ part }) =>
          part.type === 'finish' ? { model: MODEL_ID, usage: part.totalUsage } : undefined,
        onError: (e) =>
          /quota|rate|429/i.test(String(e)) ? 'Genie is getting too many requests. Try again in a minute.' : 'Genie could not answer. Try again.',
        onEnd: ({ messages }) => append(user.id, messages.slice(history.length + 1)),
      }),
    });
  });
