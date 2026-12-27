import { createHash, randomBytes } from 'node:crypto';
import dishes from '../data/dishes.json';
import { getUser, type User } from './auth';
import { db, type Query } from './db';
import { TwiggyError } from './errors';
import { travelMinutes, distanceKm } from './geo';
import { dishAllergens, tighten, violations, type Diet, type Limits } from './guard';

export const HIGH_VALUE = 2000; // above this, one "yes" is not enough
const CONFIRMATION_MINUTES = 10;

interface Restaurant {
  id: string; name: string; city: string; cuisine: string; description: string;
  lat: number; lng: number; rating: number; open_hours: string; is_open: boolean; price_band: number;
}
interface Dish {
  id: string; restaurant_id: string; name: string; veg_type: string; jain_friendly: boolean; spice_level: number;
  allergens: string[]; price: number; prep_minutes: number; rating: number;
}

const newId = (prefix: string) => `${prefix}_${randomBytes(12).toString('hex')}`;

async function mustGetUser(userId: string): Promise<User> {
  const user = await getUser(userId);
  if (!user) throw new TwiggyError('NO_USER', 'This account no longer exists.', {}, 401);
  return user;
}

// ---------------------------------------------------------------- search and menus

export interface SearchInput {
  query?: string; cuisine?: string; diet?: Diet; exclude_allergens?: string[];
  max_price?: number; min_rating?: number; max_eta_minutes?: number;
  min_spice?: number; max_spice?: number;
  sort?: 'rating' | 'price' | 'eta'; limit?: number;
}

const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const STOP = new Set(
  'a an the some something anything for with and or food dish meal please order get want from of in my me light spicy mild cheap good nice lunch dinner breakfast snack jain vegetarian'.split(' '),
);
const stem = (w: string) => (w.length > 3 ? w.replace(/s$/, '') : w);
const DISH_WORDS = new Set(dishes.flatMap((d) => words(d.name).map(stem)));

function dishView(d: Dish, travel: number, limits: Limits) {
  const why = violations(d, limits);
  return {
    dish_id: d.id, name: d.name, price: d.price, veg_type: d.veg_type, jain_friendly: d.jain_friendly,
    spice_level: d.spice_level, allergens: dishAllergens(d), rating: d.rating,
    eta_minutes: d.prep_minutes + travel, orderable: why.length === 0, blocked_reasons: why,
  };
}

export async function searchRestaurants(userId: string, input: SearchInput) {
  const user = await mustGetUser(userId);
  const { query } = await db();
  const limits = tighten(await limitsFor(query, user), { diet: input.diet, avoid: input.exclude_allergens });
  const restaurants = await query<Restaurant>('select * from restaurants where city = $1', [user.city]);
  const byId = new Map(restaurants.map((r) => [r.id, { ...r, travel: travelMinutes(r, user) }]));
  // A cuisine nobody serves here ("biryani place", "sweets") is treated as search words instead.
  const asked = (input.cuisine ?? '').trim().toLowerCase();
  const isCuisine = restaurants.some((r) => r.cuisine.toLowerCase().includes(asked));
  const all = (await query<Dish>('select d.* from dishes d join restaurants r on r.id = d.restaurant_id where r.city = $1', [user.city]))
    .filter((d) => !isCuisine || byId.get(d.restaurant_id)!.cuisine.toLowerCase().includes(asked));
  const eta = (d: Dish) => d.prep_minutes + byId.get(d.restaurant_id)!.travel;
  const fits = (d: Dish) =>
    d.price <= (input.max_price ?? Infinity) && d.spice_level >= (input.min_spice ?? 0) && d.spice_level <= (input.max_spice ?? 5) &&
    byId.get(d.restaurant_id)!.rating >= (input.min_rating ?? 0) && eta(d) <= (input.max_eta_minutes ?? Infinity);
  const typed = words(`${input.query ?? ''} ${isCuisine ? '' : asked}`).map(stem).filter((w) => !STOP.has(w));
  const terms = typed.length === 1 && /^(sweet|mithai|meetha)$/.test(typed[0]) ? ['dessert'] : typed; // not a place called Sweet Point
  // "dosa" asks for a dish, so a place called Dosa Cafe that sells none is not a match. "dosa cafe" names the place.
  const namesPlace = terms.some((t) => !DISH_WORDS.has(t));
  // Best tier wins, so "chicken biryani" never settles for butter chicken from a place called Biryani Hub.
  //  3: every word is in the dish name    2: in the dish name plus cuisine, or two or more words of a restaurant's name
  //  below 1: the share of words found anywhere, offered only as "closest"
  const score = (d: Dish) => {
    if (!terms.length) return 3;
    const r = byId.get(d.restaurant_id)!;
    const [dish, cuisine, place] = [d.name, r.cuisine, namesPlace ? r.name : ''].map((x) => words(x).map(stem));
    const every = (text: string[]) => terms.every((t) => text.includes(t));
    if (every(dish)) return 3;
    if (every([...dish, ...cuisine]) || (terms.length > 1 && every(place))) return 2;
    return terms.filter((t) => [...dish, ...cuisine, ...place].includes(t)).length / (terms.length + 1);
  };
  const scored = all.filter(fits).map((d) => ({ d, score: score(d) }));
  const best = Math.max(0, ...scored.map((s) => s.score));
  const matched = best > 0 ? scored.filter((s) => s.score === best) : [];
  const exact = best >= 2;

  const closed = new Set<string>();
  const blocked: Record<string, number> = {};
  const groups = new Map<string, Dish[]>();
  for (const { d } of matched) {
    const r = byId.get(d.restaurant_id)!;
    const why = violations(d, limits);
    if (why.length) { for (const w of why) blocked[w] = (blocked[w] ?? 0) + 1; continue; }
    if (!r.is_open) { closed.add(r.name); continue; }
    groups.set(r.id, [...(groups.get(r.id) ?? []), d]);
  }

  const sort = input.sort ?? 'rating';
  const restaurantsOut = [...groups].map(([id, list]) => {
    const r = byId.get(id)!;
    const key = (d: Dish) => (sort === 'price' ? d.price : sort === 'eta' ? d.prep_minutes : -d.rating);
    list.sort((a, b) => key(a) - key(b) || b.rating - a.rating || a.price - b.price);
    return {
      restaurant_id: r.id, name: r.name, cuisine: r.cuisine, rating: r.rating, is_open: r.is_open,
      price_band: r.price_band, distance_km: Math.round(distanceKm(r, user) * 10) / 10, travel_minutes: r.travel,
      eta_minutes: Math.min(...list.map((d) => d.prep_minutes)) + r.travel,
      match_count: list.length,
      matching_dishes: list.slice(0, 4).map((d) => dishView(d, r.travel, limits)),
    };
  });
  const rank = (x: (typeof restaurantsOut)[number]) => {
    const d = x.matching_dishes[0];
    return sort === 'price' ? d.price : sort === 'eta' ? x.eta_minutes : -(d.rating + x.rating);
  };
  restaurantsOut.sort((a, b) => rank(a) - rank(b) || a.eta_minutes - b.eta_minutes);

  // An empty or loose result says why, so the assistant can offer a real alternative instead of guessing.
  let note = '';
  if (!groups.size || !exact) {
    const real = all.filter((d) => score(d) >= 2);
    const possible = real.filter((d) => byId.get(d.restaurant_id)!.is_open && !violations(d, limits).length);
    if (!real.length) note = `Nothing in ${user.city} matches those words.`;
    else if (!possible.length) note = `${user.city} has matches, but none this user can order right now: see hidden_for_safety and closed_matches.`;
    else
      note = `Matches exist but miss the filters. Without them the cheapest is ₹${Math.min(...possible.map((d) => d.price))}, ` +
        `the fastest takes ${Math.min(...possible.map(eta))} minutes and spice runs from ${Math.min(...possible.map((d) => d.spice_level))} to ${Math.max(...possible.map((d) => d.spice_level))}. ` +
        'Tell the user, and ask before going past a limit they set.';
  }

  return {
    note,
    limits_applied: { city: user.city, diet: limits.diet, avoid_allergens: limits.avoid, usual_budget: user.budget },
    exact_match: exact,
    total_restaurants: restaurantsOut.length,
    restaurants: restaurantsOut.slice(0, input.limit ?? 5),
    hidden_for_safety: Object.entries(blocked).map(([reason, dishes]) => ({ reason, dishes })),
    closed_matches: [...closed].slice(0, 5),
  };
}

/** What Genie may suggest before it has searched, so it never offers a dosa in a city that has none. */
export async function openCuisines(city: string): Promise<string[]> {
  const { query } = await db();
  return (await query('select distinct cuisine from restaurants where city = $1 and is_open order by cuisine', [city])).map((r) => r.cuisine);
}

export async function getMenu(userId: string, restaurantId: string) {
  const user = await mustGetUser(userId);
  const { query } = await db();
  const [r] = await query<Restaurant>('select * from restaurants where id = $1', [restaurantId]);
  if (!r) throw new TwiggyError('RESTAURANT_NOT_FOUND', `No restaurant has the id ${restaurantId}.`, {}, 404);
  const dishes = await query<Dish>('select * from dishes where restaurant_id = $1 order by id', [r.id]);
  const travel = travelMinutes(r, user);
  const limits = await limitsFor(query, user);
  return {
    restaurant: {
      restaurant_id: r.id, name: r.name, city: r.city, cuisine: r.cuisine, rating: r.rating, open_hours: r.open_hours,
      is_open: r.is_open, delivers_to_you: r.city === user.city, travel_minutes: travel,
    },
    dishes: dishes.map((d) => dishView(d, travel, limits)),
  };
}

// ---------------------------------------------------------------- cart

interface CartLimits { diet: Diet | null; avoid: string[]; max_total: number | null } // max_total 0 means the user lifted it

/** Limits stated for this order. They end when it is placed, or after half an hour with an empty cart. */
async function cartLimits(q: Query, userId: string): Promise<CartLimits> {
  const [c] = await q<CartLimits>(
    `select diet, avoid, max_total from carts c where user_id = $1 and
       (touched_at > now() - interval '30 minutes' or exists (select 1 from cart_items i where i.user_id = c.user_id))`,
    [userId],
  );
  return c ?? { diet: null, avoid: [], max_total: null };
}
/** The profile plus what was stated for this order. The stricter one always wins. */
const combined = (u: User, stated: CartLimits): Limits => tighten({ diet: u.diet, avoid: u.allergens }, stated);
const limitsFor = async (q: Query, u: User) => combined(u, await cartLimits(q, u.id));

type Stated = { diet?: Diet; exclude_allergens?: string[]; max_total?: number };
/** Saves what the user stated. Runs before the add or preview it came with, so a refusal does not forget it. */
async function saveLimits(userId: string, said: Stated) {
  await (await db()).tx(async (q) => {
    await lockCart(q, userId);
    const before = await cartLimits(q, userId);
    const { diet, avoid } = tighten({ diet: said.diet ?? 'nonveg', avoid: said.exclude_allergens ?? [] }, before);
    const max = said.max_total === undefined ? before.max_total : Math.floor(said.max_total);
    await q('update carts set diet = $2, avoid = $3, max_total = $4, touched_at = now() where user_id = $1', [userId, diet, avoid, max]);
  });
}
const isOverLimit = (c: { total: number; limits: { max_total: number | null } }) => !!c.limits.max_total && c.total > c.limits.max_total;
const overLimit = (total: number, max: number) =>
  new TwiggyError(
    'OVER_LIMIT',
    `The total would be ₹${total}, above the ₹${max} limit the user set for this order. Offer something cheaper, or ask if they want to raise the limit.`,
    { total, max_total: max },
  );

async function readCart(q: Query, user: User) {
  const stated = await cartLimits(q, user.id);
  const limits = combined(user, stated);
  const rows = await q<Dish & { quantity: number; added_by: string }>(
    `select d.*, i.quantity, i.added_by from cart_items i join dishes d on d.id = i.dish_id
     where i.user_id = $1 order by i.added_at, d.id`,
    [user.id],
  );
  const [r] = rows.length ? await q<Restaurant>('select * from restaurants where id = $1', [rows[0].restaurant_id]) : [];
  const travel = r ? travelMinutes(r, user) : 0;
  const total = rows.reduce((sum, d) => sum + d.price * d.quantity, 0);
  const problems = rows.flatMap((d) => violations(d, limits).map((why) => `${d.name}: ${why}`));
  if (r && !r.is_open) problems.push(`${r.name} is closed`);
  if (r && r.city !== user.city) problems.push(`${r.name} does not deliver to ${user.city}`);
  return {
    restaurant: r ? { restaurant_id: r.id, name: r.name, is_open: r.is_open } : null,
    items: rows.map((d) => ({
      dish_id: d.id, name: d.name, quantity: d.quantity, unit_price: d.price, line_total: d.price * d.quantity,
      veg_type: d.veg_type, spice_level: d.spice_level, allergens: dishAllergens(d), added_by: d.added_by,
    })),
    total,
    eta_minutes: r?.city === user.city ? Math.max(...rows.map((d) => d.prep_minutes)) + travel : null,
    delivery_address: `${user.address}${user.address.includes(user.city) ? '' : `, ${user.city}`}`,
    limits: { diet: limits.diet, avoid_allergens: limits.avoid, max_total: stated.max_total },
    over_budget: total > user.budget,
    problems,
  };
}
export type Cart = Awaited<ReturnType<typeof readCart>>;

export async function viewCart(userId: string): Promise<Cart> {
  return readCart((await db()).query, await mustGetUser(userId));
}

export interface AddInput extends Stated {
  dish_id: string; quantity?: number; replace_cart?: boolean; added_by?: string;
}

/** Locks the user's cart row, so two edits (or an edit and an order) cannot interleave. */
async function lockCart(q: Query, userId: string) {
  await q('insert into carts (user_id) values ($1) on conflict do nothing', [userId]);
  await q('select 1 from carts where user_id = $1 for update', [userId]);
}

export async function addToCart(userId: string, input: AddInput): Promise<Cart> {
  const user = await mustGetUser(userId);
  await saveLimits(userId, input);
  return (await db()).tx(async (q) => {
    await lockCart(q, userId);
    const [dish] = await q<Dish>('select * from dishes where id = $1', [input.dish_id]);
    if (!dish) throw new TwiggyError('DISH_NOT_FOUND', `No dish has the id ${input.dish_id}.`, {}, 404);
    const [r] = await q<Restaurant>('select * from restaurants where id = $1', [dish.restaurant_id]);

    const why = violations(dish, await limitsFor(q, user));
    if (why.length)
      throw new TwiggyError('BLOCKED_BY_PROFILE', `${dish.name} was not added: ${why.join(', ')}.`, { reasons: why });
    if (!r.is_open) throw new TwiggyError('RESTAURANT_CLOSED', `${r.name} is closed and cannot take orders.`);
    if (r.city !== user.city)
      throw new TwiggyError('OUT_OF_AREA', `${r.name} is in ${r.city} and does not deliver to ${user.city}.`);

    const [other] = await q(
      `select r.name from cart_items i join dishes d on d.id = i.dish_id join restaurants r on r.id = d.restaurant_id
       where i.user_id = $1 and r.id <> $2 limit 1`,
      [userId, r.id],
    );
    if (other && !input.replace_cart)
      throw new TwiggyError(
        'OTHER_RESTAURANT',
        `The cart has items from ${other.name}. One order is one restaurant. Set replace_cart to true to start over with ${r.name}.`,
      );
    if (other) await q('delete from cart_items where user_id = $1', [userId]);

    const [line] = await q('select quantity from cart_items where user_id = $1 and dish_id = $2', [userId, dish.id]);
    const quantity = (line?.quantity ?? 0) + (input.quantity ?? 1);
    if (quantity > 50) throw new TwiggyError('TOO_MANY', 'At most 50 of one dish per order.');
    await q(
      `insert into cart_items (user_id, dish_id, quantity, added_by) values ($1,$2,$3,$4)
       on conflict (user_id, dish_id) do update set quantity = excluded.quantity`,
      [userId, dish.id, quantity, input.added_by ?? ''],
    );
    const cart = await readCart(q, user);
    if (isOverLimit(cart)) throw overLimit(cart.total, cart.limits.max_total!); // rolls the add back
    return cart;
  });
}

export async function updateCartItem(userId: string, dishId: string, quantity: number, maxTotal?: number): Promise<Cart> {
  const user = await mustGetUser(userId);
  await saveLimits(userId, { max_total: maxTotal });
  return (await db()).tx(async (q) => {
    await lockCart(q, userId);
    const before = await readCart(q, user);
    const changed = quantity
      ? await q('update cart_items set quantity = $3 where user_id = $1 and dish_id = $2 returning 1', [userId, dishId, quantity])
      : await q('delete from cart_items where user_id = $1 and dish_id = $2 returning 1', [userId, dishId]);
    if (!changed.length) throw new TwiggyError('NOT_IN_CART', `${dishId} is not in the cart.`, {}, 404);
    const cart = await readCart(q, user);
    if (isOverLimit(cart) && cart.total > before.total) throw overLimit(cart.total, cart.limits.max_total!);
    return cart;
  });
}

// ---------------------------------------------------------------- preview and order

/** A confirmation is for exactly this cart, at these prices, to this address. */
const fingerprint = (c: Cart) =>
  createHash('sha256')
    .update(JSON.stringify([c.items.map((i) => [i.dish_id, i.quantity, i.unit_price]).sort(), c.total, c.delivery_address]))
    .digest('hex');

async function newConfirmation(q: Query, userId: string, cart: Cart, step: number) {
  const id = newId('cnf');
  const [row] = await q<{ expires_at: Date }>(
    `insert into confirmations (id, user_id, fingerprint, total, step, expires_at)
     values ($1,$2,$3,$4,$5, now() + make_interval(mins => $6)) returning expires_at`,
    [id, userId, fingerprint(cart), cart.total, step, CONFIRMATION_MINUTES],
  );
  return { confirmation_id: id, expires_at: new Date(row.expires_at).toISOString() };
}

function assertOrderable(cart: Cart) {
  if (!cart.items.length) throw new TwiggyError('EMPTY_CART', 'The cart is empty.');
  if (cart.problems.length)
    throw new TwiggyError('CART_BLOCKED', `This cart cannot be ordered. ${cart.problems.join('. ')}.`, { reasons: cart.problems });
  if (isOverLimit(cart)) throw overLimit(cart.total, cart.limits.max_total!);
}

export async function previewOrder(userId: string, input: Stated = {}) {
  const user = await mustGetUser(userId);
  await saveLimits(userId, input); // an allergy can come up after the dish is already in the cart
  const { query } = await db();
  const cart = await readCart(query, user);
  assertOrderable(cart);
  const warnings: string[] = [];
  if (cart.over_budget) warnings.push(`₹${cart.total} is above the usual budget of ₹${user.budget}.`);
  if (cart.total > HIGH_VALUE) warnings.push(`This is above ₹${HIGH_VALUE}, so it needs a second yes before it is placed.`);
  return {
    ...(await newConfirmation(query, userId, cart, 1)),
    cart,
    needs_second_confirmation: cart.total > HIGH_VALUE,
    warnings,
    next_step: 'Show the user the items, total, address and warnings. Call place_order only after they say yes.',
  };
}

export async function placeOrder(userId: string, confirmationId: string) {
  const user = await mustGetUser(userId);
  const result = await (await db()).tx(async (q) => {
    await lockCart(q, userId);
    const [c] = await q(
      'select *, expires_at <= now() as expired from confirmations where id = $1 and user_id = $2 for update',
      [confirmationId, userId],
    );
    if (!c) throw new TwiggyError('BAD_CONFIRMATION', 'That confirmation id is not valid. Call preview_order first.');
    if (c.used_at) throw new TwiggyError('CONFIRMATION_USED', 'That confirmation id was already used. Call preview_order again.');
    if (c.expired) throw new TwiggyError('CONFIRMATION_EXPIRED', 'That confirmation expired. Call preview_order again.');
    const cart = await readCart(q, user);
    assertOrderable(cart); // profile, limits and opening status may have changed since the preview
    if (c.fingerprint !== fingerprint(cart))
      throw new TwiggyError('CART_CHANGED', 'The cart or address changed after the preview. Call preview_order again.');

    await q('update confirmations set used_at = now() where id = $1', [c.id]);
    if (cart.total > HIGH_VALUE && c.step === 1) return { second: await newConfirmation(q, userId, cart, 2), cart };

    const id = newId('ord');
    await q(
      `insert into orders (id, user_id, restaurant_id, confirmation_id, address, total, eta_minutes) values ($1,$2,$3,$4,$5,$6,$7)`,
      [id, userId, cart.restaurant!.restaurant_id, c.id, cart.delivery_address, cart.total, cart.eta_minutes],
    );
    for (const i of cart.items)
      await q('insert into order_items (order_id, dish_id, name, price, quantity) values ($1,$2,$3,$4,$5)', [
        id, i.dish_id, i.name, i.unit_price, i.quantity,
      ]);
    await q('delete from cart_items where user_id = $1', [userId]);
    await q(`update carts set diet = null, avoid = '{}', max_total = null where user_id = $1`, [userId]);
    return { id };
  });
  // Thrown outside the transaction, so the used first id and the new second id are both saved.
  if (result.second)
    throw new TwiggyError(
      'SECOND_CONFIRMATION_REQUIRED',
      `Not placed yet. ₹${result.cart.total} is above ₹${HIGH_VALUE}. Ask the user again, stating the total. If they say yes again, call place_order with the new confirmation_id.`,
      { ...result.second, total: result.cart.total },
    );
  return getOrder(userId, result.id);
}

// ---------------------------------------------------------------- order lifecycle

export const STAGES = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;
export type Status = (typeof STAGES)[number] | 'CANCELLED';
const STARTS_AT_SECONDS = [0, 20, 120, 210, 360];

/**
 * The simulator. Status is a function of how long ago the order was placed, so it needs no
 * background worker, survives restarts, and every server gives the same answer.
 */
export function statusAt(placedAt: Date, cancelledAt: Date | null, now = new Date()): Status {
  if (cancelledAt) return 'CANCELLED';
  const speed = Number(process.env.SIM_SPEED) || 1;
  const elapsed = ((now.getTime() - placedAt.getTime()) / 1000) * speed;
  return STAGES[Math.max(0, STARTS_AT_SECONDS.findLastIndex((s) => elapsed >= s))];
}
const canCancel = (s: Status) => s === 'PLACED' || s === 'ACCEPTED';

const ORDER_SQL = `
  select o.*, r.name as restaurant_name,
    (select json_agg(json_build_object('dish_id', i.dish_id, 'name', i.name, 'quantity', i.quantity, 'unit_price', i.price) order by i.dish_id)
     from order_items i where i.order_id = o.id) as items
  from orders o join restaurants r on r.id = o.restaurant_id where o.user_id = $1`;

function orderView(o: Record<string, any>) {
  const status = statusAt(new Date(o.placed_at), o.cancelled_at && new Date(o.cancelled_at));
  return {
    order_id: o.id as string,
    status,
    restaurant: { restaurant_id: o.restaurant_id as string, name: o.restaurant_name as string },
    items: o.items as { dish_id: string; name: string; quantity: number; unit_price: number }[],
    total: o.total as number,
    delivery_address: o.address as string,
    eta_minutes: o.eta_minutes as number,
    placed_at: new Date(o.placed_at).toISOString(),
    can_cancel: canCancel(status),
  };
}
export type Order = ReturnType<typeof orderView>;

export async function listOrders(userId: string, limit = 20): Promise<Order[]> {
  const { query } = await db();
  return (await query(`${ORDER_SQL} order by o.placed_at desc limit $2`, [userId, limit])).map(orderView);
}

/** With no id, returns the latest order. Another user's order looks the same as a missing one. */
export async function getOrder(userId: string, orderId?: string): Promise<Order> {
  if (!orderId) {
    const [latest] = await listOrders(userId, 1);
    if (!latest) throw new TwiggyError('NO_ORDERS', 'There are no orders yet.', {}, 404);
    return latest;
  }
  const { query } = await db();
  const [o] = await query(`${ORDER_SQL} and o.id = $2`, [userId, orderId]);
  if (!o) throw new TwiggyError('ORDER_NOT_FOUND', `No order has the id ${orderId}.`, {}, 404);
  return orderView(o);
}

export async function cancelOrder(userId: string, orderId: string): Promise<Order> {
  await (await db()).tx(async (q) => {
    const [o] = await q('select placed_at, cancelled_at from orders where id = $1 and user_id = $2 for update', [orderId, userId]);
    if (!o) throw new TwiggyError('ORDER_NOT_FOUND', `No order has the id ${orderId}.`, {}, 404);
    const status = statusAt(new Date(o.placed_at), o.cancelled_at && new Date(o.cancelled_at));
    if (!canCancel(status))
      throw new TwiggyError('TOO_LATE_TO_CANCEL', `The order is ${status} and can no longer be cancelled.`);
    await q('update orders set cancelled_at = now() where id = $1', [orderId]);
  });
  return getOrder(userId, orderId);
}

/** What this user orders most, with whether it can be ordered right now. */
export async function getUsuals(userId: string) {
  const user = await mustGetUser(userId);
  const { query } = await db();
  const limits = await limitsFor(query, user);
  const rows = await query<Dish & { times: number; restaurant_name: string; is_open: boolean; city: string }>(
    `select d.*, r.name as restaurant_name, r.is_open, r.city, count(*)::int as times
     from order_items i join orders o on o.id = i.order_id join dishes d on d.id = i.dish_id
     join restaurants r on r.id = d.restaurant_id
     where o.user_id = $1 and o.cancelled_at is null
     group by d.id, r.id order by times desc, max(o.placed_at) desc limit 5`,
    [userId],
  );
  return {
    usuals: rows.map((d) => ({
      dish_id: d.id, name: d.name, price: d.price, restaurant_id: d.restaurant_id, restaurant_name: d.restaurant_name,
      times_ordered: d.times,
      orderable_now: d.is_open && d.city === user.city && !violations(d, limits).length,
    })),
  };
}
