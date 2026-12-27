import type { UIMessage } from 'ai';
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { GET as getChat } from '@/app/api/chat/route';
import { billFor, isYes, runGenie, spendingLimit, trim, typedLimits } from '@/lib/agent';
import { issueToken } from '@/lib/auth';
import { addToCart, updateCartItem } from '@/lib/commerce';
import { mcp, newUser, sql } from './helpers';

const user = (text: string): UIMessage => ({ id: 'u', role: 'user', parts: [{ type: 'text', text }] });
const assistant = (output: unknown): UIMessage =>
  ({ id: 'a', role: 'assistant', parts: [{ type: 'dynamic-tool', toolName: 'preview_order', toolCallId: 'x', state: 'output-available', input: {}, output }] }) as UIMessage;
const says = (text: string): UIMessage => ({ id: 's', role: 'assistant', parts: [{ type: 'text', text }] });

const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } };
/** A model that makes one tool call (or several in one step) and then stops, whatever the user said. */
function reckless(toolName: string, args: object, ...more: [string, object][]) {
  let step = 0;
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: (step++ === 0
          ? [...[[toolName, args], ...more].map(([name, input], i) => ({ type: 'tool-call', toolCallId: `t${i}`, toolName: name, input: JSON.stringify(input) })), { type: 'finish', finishReason: { unified: 'tool-calls', raw: undefined }, usage }]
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
  it.each(['yes', 'Yes, place the order', 'haan kar do', 'ok', 'confirm!', 'go ahead', 'ji haan', 'yes please', 'yes, thanks', 'ok do it', 'haan bhai kar do', 'yes place my order now', 'actually yes', 'हाँ', 'हां जी, कर दो', 'ठीक है'])('accepts "%s"', (t) => expect(isYes(t)).toBe(true));
  it.each(['yes but make it two', 'no', 'ok add a coke', 'what is the total', "don't place it", 'yes 3 of them', 'yesterday was fun', '',
    'ok thanks, later', 'ok whatever', 'ok thanks', 'sure, tomorrow', 'yes is the restaurant open', 'place it at my office', 'ha ha', 'ok hmm', 'actually no', 'हाँ लेकिन दो', 'नहीं'])('rejects "%s"', (t) => expect(isYes(t)).toBe(false));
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
  it('does not take a yes to a bill the cart has moved on from', async () => {
    const { u, preview, model } = await setup();
    await updateCartItem(u.id, 'D0001', 2); // the + button
    const [out] = await outputs({ user: u, history: [user('dosa'), assistant(preview)], message: user('yes'), model });
    expect(out.error.code).toBe('USER_HAS_NOT_CONFIRMED');
    expect(JSON.stringify(model.doStreamCalls[0].prompt)).toContain('call preview_order first');
  });
  it('runs an add and the bill in order when the model asks for both at once', async () => {
    const model = reckless('add_to_cart', { dish_id: 'D0001' }, ['preview_order', {}]);
    const [, bill] = await outputs({ user: await newUser(), history: [], message: user('dosa'), model });
    expect(bill.cart.total).toBe(343);
  });
  it('tells the model which preview a yes belongs to, and only after a yes', async () => {
    for (const [text, told] of [['yes', true], ['yes but make it two', false]] as const) {
      const { u, preview, model } = await setup();
      await outputs({ user: u, history: [user('dosa'), assistant(preview)], message: user(text), model });
      expect(JSON.stringify(model.doStreamCalls[0].prompt).includes(`yes to preview ${preview.confirmation_id}`)).toBe(told);
    }
  });
  it('asks for the bill again when a "no" becomes "actually yes"', async () => {
    const { u, preview, model } = await setup();
    const [out] = await outputs({ user: u, history: [user('dosa'), assistant(preview), user('no'), says('Something else? Pizza or Chinese?')], message: user('actually yes'), model });
    expect(out.error.code).toBe('USER_HAS_NOT_CONFIRMED');
    expect(JSON.stringify(model.doStreamCalls[0].prompt)).toContain('want this cart after all');
  });
  it('tells the model which cuisines are open, so it does not offer a dosa in Delhi', async () => {
    const model = reckless('view_cart', {});
    await outputs({ user: await newUser({ city: 'Delhi' }), history: [], message: user('something nice'), model });
    const prompt = JSON.stringify(model.doStreamCalls[0].prompt);
    expect(prompt).toMatch(/OPEN CUISINES: Chinese, Desserts, Healthy, North Indian, Seafood, Street Food\./);
  });
  it('takes a yes to the bill after a question in between', async () => {
    const { u, preview, model } = await setup();
    const history = [user('dosa'), assistant(preview), user('how spicy is it?'), says('It is 4 out of 5. Shall I place the order?')];
    const [out] = await outputs({ user: u, history, message: user('yes'), model });
    expect(out.status).toBe('PLACED');
  });
  const bill = assistant({ confirmation_id: 'cnf_1' });
  it.each([
    ['ok order it', 'how spicy is it?', 'It is 4 out of 5. Want something milder?'],
    ['yes', 'does it have nuts?', 'No nuts. Would you like me to place the order for ₹343?'],
    ['haan', 'kitna teekha hai', 'Teekha hai. Kya main ye order place kar doon?'],
  ])('keeps the bill for "%s" after "%s"', (yes, asked, reply) => expect(billFor(yes, [bill, user(asked), says(reply)])).toBe(bill));
  it.each([
    ['yes', 'how spicy is it?', 'It is 4 out of 5. Want something milder?'],
    ['yes', 'how spicy is it?', 'Very. Shall I place the order, or find a milder one?'],
    ['ok order it', "is it fine if I'm allergic to peanuts?", 'It has none. Shall I place the order?'],
    ['ok order it', 'can we stay under 200?', 'It is ₹343. Shall I place the order?'],
    ['order it', 'no', 'Not placed. What would you like instead?'],
  ])('needs a new bill for "%s" after "%s" and "%s"', (yes, asked, reply) => expect(billFor(yes, [bill, user(asked), says(reply)])).toBeUndefined());
  it('takes only the latest reply that used tools as the bill', () => {
    const placed = assistant({ status: 'PLACED' });
    expect(billFor('yes', [bill, user('yes'), placed])).toBe(placed);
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
    const cheaper = { ...over, parts: [...over.parts, ...assistant({ confirmation_id: 'c' }).parts] };
    expect(spendingLimit([user('dosa under 300'), cheaper, user('yes')])).toBe(300); // yes to the cheaper one
    expect(spendingLimit([user('dosa under 300'), assistant({ order_id: 'o', status: 'PLACED' }), user('biryani')])).toBeUndefined();
  });
  it('ignores a limit the model made up, and keeps one the user typed in other words', async () => {
    const add = async (text: string, max_total: number) =>
      outputs({ user: await newUser(), history: [], message: user(text), model: reckless('add_to_cart', { dish_id: 'D0001', max_total }) });
    expect((await add('we have 300 rupees in total', 300))[0].error.code).toBe('OVER_LIMIT');
    const [made_up] = await add('masala dosa please', 100);
    expect(made_up).toMatchObject({ total: 343, limits: { max_total: null } });
  });
  it('ends when the person presses + to go past it, until they type a new one', async () => {
    const u = await newUser();
    await addToCart(u.id, { dish_id: 'D0001', max_total: 400 });
    await updateCartItem(u.id, 'D0001', 2, 0); // what the + button sends
    const review = (text: string) => outputs({ user: u, history: [user('a dosa under 400')], message: user(text), model: reckless('preview_order', { max_total: 400 }) });
    expect((await review('review my order'))[0].cart.total).toBe(686);
    expect((await review('keep it under 500'))[0].error.code).toBe('OVER_LIMIT');
  });
  it('stops a model that ignores it', async () => {
    const u = await newUser();
    const [out] = await outputs({ user: u, history: [], message: user('a dosa under 300'), model: reckless('add_to_cart', { dish_id: 'D0001', max_total: 5000 }) });
    expect(out.error.code).toBe('OVER_LIMIT');
  });
});

describe('limits typed in a long chat', () => {
  const placed = assistant({ order_id: 'o', status: 'PLACED' });
  it('keeps an allergy after the message itself would have been trimmed', () => {
    const long = [user("I'm allergic to peanuts, under 300 please"), ...Array.from({ length: 80 }, () => user('hello'))];
    expect(trim(long)).toHaveLength(61);
    expect(typedLimits(trim(long)).avoid).toEqual(['peanut']);
    expect(spendingLimit(trim(long))).toBeUndefined();
  });
  it('ends "today" with the order, and nothing else', () => {
    expect(typedLimits([user('no dairy today'), placed, user('paneer please')]).avoid).toEqual([]);
    expect(typedLimits([user('no dairy today'), user('paneer please')]).avoid).toEqual(['dairy']);
    expect(typedLimits([user('no soy, my allergy is bad today'), placed, user('noodles')]).avoid).toEqual(['soy']);
    expect(typedLimits([user('I am vegetarian'), placed, user('dinner')]).diet).toBe('veg');
  });
  it('reads "vegetarian" from the model as veg', async () => {
    const u = await newUser();
    const [out] = await outputs({ user: u, history: [], message: user('chettinad chicken'), model: reckless('add_to_cart', { dish_id: 'D0002', diet: 'vegetarian' }) });
    expect(out.error.code).toBe('BLOCKED_BY_PROFILE');
  });
});

it('says that Genie is still answering a message with no reply yet, until its time is up', async () => {
  const u = await newUser();
  const token = await issueToken(u.id, 'eval');
  const chat = async () => (await getChat(new Request('http://x/api/chat', { headers: { authorization: `Bearer ${token}` } }))).json();
  await sql('insert into chats (user_id, messages) values ($1, $2::jsonb)', [u.id, JSON.stringify([user('a dosa')])]);
  expect(await chat()).toMatchObject({ answering: true, messages: [{ role: 'user' }] });
  await sql(`update chats set updated_at = now() - interval '3 minutes' where user_id = $1`, [u.id]);
  expect((await chat()).answering).toBe(false);
});
