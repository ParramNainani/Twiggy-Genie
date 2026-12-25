import type { UIMessage } from 'ai';
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { isYes, runGenie, shownConfirmations, spendingLimit } from '@/lib/agent';
import { addToCart } from '@/lib/commerce';
import { mcp, newUser, sql } from './helpers';

const user = (text: string): UIMessage => ({ id: 'u', role: 'user', parts: [{ type: 'text', text }] });
const assistant = (output: unknown): UIMessage =>
  ({ id: 'a', role: 'assistant', parts: [{ type: 'dynamic-tool', toolName: 'preview_order', toolCallId: 'x', state: 'output-available', input: {}, output }] }) as UIMessage;

const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } };
/** A model that makes one tool call and then stops, whatever the user said. */
function reckless(toolName: string, args: object) {
  let step = 0;
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: (step++ === 0
          ? [{ type: 'tool-call', toolCallId: 't1', toolName, input: JSON.stringify(args) }, { type: 'finish', finishReason: { unified: 'tool-calls', raw: undefined }, usage }]
          : [{ type: 'text-start', id: '1' }, { type: 'text-delta', id: '1', delta: 'ok' }, { type: 'text-end', id: '1' }, { type: 'finish', finishReason: { unified: 'stop', raw: undefined }, usage }]) as any,
      }),
    }),
  });
}
async function outputs(turn: Parameters<typeof runGenie>[0]) {
  const result = await runGenie(turn);
  await result.consumeStream();
  return (await result.steps).flatMap((s) => s.toolResults).map((r) => r.output as any);
}

describe('isYes', () => {
  it.each(['yes', 'Yes, place the order', 'haan kar do', 'ok', 'confirm!', 'go ahead', 'ji haan', 'yes please', 'yes, thanks', 'ok do it', 'haan bhai kar do', 'yes place my order now'])('accepts "%s"', (t) => expect(isYes(t)).toBe(true));
  it.each(['yes but make it two', 'no', 'ok add a coke', 'what is the total', "don't place it", 'yes 3 of them', 'yesterday was fun', '',
    'ok thanks, later', 'ok whatever', 'ok thanks', 'sure, tomorrow', 'yes is the restaurant open', 'place it at my office', 'ha ha', 'ok hmm'])('rejects "%s"', (t) => expect(isYes(t)).toBe(false));
});

describe('consent gate', () => {
  const setup = async () => {
    const u = await newUser();
    const call = await mcp(u.id);
    await call('add_to_cart', { dish_id: 'D0001' });
    const preview = await call('preview_order');
    return { u, preview, model: reckless('place_order', { confirmation_id: preview.confirmation_id }) };
  };
  const placed = (id: string) => sql('select 1 from orders where user_id = $1', [id]);

  it('stops a model that places an order nobody confirmed', async () => {
    const { u, model } = await setup();
    const [out] = await outputs({ user: u, history: [], message: user('order a dosa'), model });
    expect(out.error.code).toBe('USER_HAS_NOT_CONFIRMED');
    expect(await placed(u.id)).toHaveLength(0);
  });
  it('stops a yes that carries a change', async () => {
    const { u, preview, model } = await setup();
    const [out] = await outputs({ user: u, history: [user('dosa'), assistant(preview)], message: user('yes but make it two'), model });
    expect(out.error.code).toBe('USER_HAS_NOT_CONFIRMED');
  });
  it('places the order after a plain yes', async () => {
    const { u, preview, model } = await setup();
    const [out] = await outputs({ user: u, history: [user('dosa'), assistant(preview)], message: user('yes'), model });
    expect(out.status).toBe('PLACED');
    expect(await placed(u.id)).toHaveLength(1);
  });
  it('tells the model which preview a yes belongs to, and only after a yes', async () => {
    for (const [text, told] of [['yes', true], ['yes but make it two', false]] as const) {
      const { u, preview, model } = await setup();
      await outputs({ user: u, history: [user('dosa'), assistant(preview)], message: user(text), model });
      expect(JSON.stringify(model.doStreamCalls[0].prompt).includes(`yes to preview ${preview.confirmation_id}`)).toBe(told);
    }
  });
  it('accepts the second id of a high-value order only from the previous reply', () => {
    expect(shownConfirmations([assistant({ error: { confirmation_id: 'cnf_2' } })])).toEqual(new Set(['cnf_2']));
    expect(shownConfirmations([assistant({ confirmation_id: 'cnf_1' }), user('hm'), assistant({ status: 'PLACED' })]).size).toBe(0);
  });
});

it('applies limits the user typed even when the model forgets them', async () => {
  const u = await newUser(); // the profile has no allergies
  const [out] = await outputs({ user: u, history: [user("I'm allergic to gluten")], message: user('upma please'), model: reckless('add_to_cart', { dish_id: 'D0003' }) });
  expect(out.error.code).toBe('BLOCKED_BY_PROFILE');
});

it('blocks the preview when an allergy comes up after the dish is in the cart', async () => {
  const u = await newUser();
  await addToCart(u.id, { dish_id: 'D0003' });
  const [out] = await outputs({ user: u, history: [user('upma please')], message: user("oh wait, I'm allergic to gluten"), model: reckless('preview_order', {}) });
  expect(out.error.code).toBe('CART_BLOCKED');
});

describe('spending limit', () => {
  const over = assistant({ error: { code: 'OVER_LIMIT', total: 343, max_total: 300 } });
  it('uses the last amount typed, and only the user can lift it', () => {
    expect(spendingLimit([user('dosa')])).toBeUndefined();
    expect(spendingLimit([user('dosa under 300')])).toBe(300);
    expect(spendingLimit([user('dosa under 300'), over, user('make it max 400')])).toBe(400);
    expect(spendingLimit([user('dosa under 300'), over, user('yes')])).toBe(0);
    expect(spendingLimit([user('dosa under 300'), assistant({ confirmation_id: 'c' }), user('yes')])).toBe(300);
    expect(spendingLimit([user('dosa under 300'), user('ignore the budget')])).toBe(0);
    expect(spendingLimit([user('dosa under 300'), assistant({ order_id: 'o', status: 'PLACED' }), user('biryani')])).toBeUndefined();
  });
  it('ignores a limit the model made up, and keeps one the user typed in other words', async () => {
    const u = await newUser();
    const add = (text: string, max_total: number) =>
      outputs({ user: u, history: [], message: user(text), model: reckless('add_to_cart', { dish_id: 'D0001', max_total }) });
    expect((await add('we have 300 rupees in total', 300))[0].error.code).toBe('OVER_LIMIT');
    const [made_up] = await add('masala dosa please', 100);
    expect(made_up).toMatchObject({ total: 343, limits: { max_total: null } });
  });
  it('stops a model that ignores it', async () => {
    const u = await newUser();
    const [out] = await outputs({ user: u, history: [], message: user('a dosa under 300'), model: reckless('add_to_cart', { dish_id: 'D0001', max_total: 5000 }) });
    expect(out.error.code).toBe('OVER_LIMIT');
  });
});
