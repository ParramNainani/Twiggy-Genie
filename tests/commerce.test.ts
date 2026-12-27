import { describe, expect, it } from 'vitest';
import dishes from '@/data/dishes.json';
import restaurants from '@/data/restaurants.json';
import { issueToken, login, userForToken, createUser } from '@/lib/auth';
import { searchRestaurants, statusAt } from '@/lib/commerce';
import { DEMO_USERS } from '@/lib/schema';
import { mcp, newUser, sql } from './helpers';

const closed = restaurants.find((r) => !r.is_open && r.city === 'Bengaluru')!;

describe('auth', () => {
  it('has the test logins from the README, which nobody can lock', async () => {
    for (let i = 0; i < 9; i++) await expect(login(DEMO_USERS[0].email, 'nope')).rejects.toMatchObject({ code: 'BAD_LOGIN' });
    for (const { email, diet, allergens } of DEMO_USERS) expect(await login(email, 'twiggy-demo-2026')).toMatchObject({ diet, allergens });
  });
  it('logs in, rejects a wrong password, and locks after repeated failures', async () => {
    const p = { name: 'A', city: 'Pune', diet: 'veg', allergens: [], budget: 300 };
    const u = await createUser(p, { email: 'a@example.com', password: 'correct horse' });
    expect((await login('A@example.com', 'correct horse')).id).toBe(u.id);
    for (let i = 0; i < 8; i++) await expect(login('a@example.com', 'nope')).rejects.toMatchObject({ code: 'BAD_LOGIN' });
    await expect(login('a@example.com', 'correct horse')).rejects.toMatchObject({ code: 'LOCKED' });
  });
  it('stores only token hashes and honours expiry', async () => {
    const u = await newUser();
    const token = await issueToken(u.id, 'mcp');
    expect((await userForToken(token))?.id).toBe(u.id);
    expect(await sql('select 1 from tokens where hash = $1', [token])).toHaveLength(0);
    await sql(`update tokens set expires_at = now() - interval '1 second' where user_id = $1`, [u.id]);
    expect(await userForToken(token)).toBeNull();
  });
});

describe('search', () => {
  it('applies every filter and the profile', async () => {
    const u = await newUser({ diet: 'veg', allergens: ['peanut'] });
    const out = await searchRestaurants(u.id, { min_spice: 3, max_price: 300, max_eta_minutes: 30, limit: 20 });
    expect(out.restaurants.length).toBeGreaterThan(0);
    for (const r of out.restaurants) {
      expect(r.is_open).toBe(true);
      for (const d of r.matching_dishes) {
        expect(d).toMatchObject({ veg_type: 'veg', orderable: true });
        expect(d.price).toBeLessThanOrEqual(300);
        expect(d.spice_level).toBeGreaterThanOrEqual(3);
        expect(d.eta_minutes).toBeLessThanOrEqual(30);
        expect(d.allergens).not.toContain('peanut');
        const raw = dishes.find((x) => x.id === d.dish_id)!;
        expect(d.eta_minutes).toBe(raw.prep_minutes + r.travel_minutes);
      }
    }
  });
  it('explains what it hid', async () => {
    const u = await newUser({ city: 'Chennai', allergens: ['shellfish'] });
    const out = await searchRestaurants(u.id, { query: 'prawn curry' });
    expect(out.restaurants).toEqual([]);
    expect(out.hidden_for_safety.map((h) => h.reason)).toContain('contains shellfish');
  });
  it('does not say a closed restaurant has a dish this user can never have', async () => {
    const safe = await newUser({ city: 'Delhi' });
    expect((await searchRestaurants(safe.id, { query: 'dabeli' })).closed_matches).toContain('Dragon Corner 117');
    const allergic = await newUser({ city: 'Delhi', allergens: ['peanut'] });
    expect((await searchRestaurants(allergic.id, { query: 'dabeli' })).closed_matches).toEqual([]);
  });
  it('says when nothing matches exactly', async () => {
    const u = await newUser({ city: 'Delhi' });
    expect((await searchRestaurants(u.id, { query: 'chicken biryani' })).exact_match).toBe(false);
    const hyd = await newUser({ city: 'Hyderabad' });
    expect((await searchRestaurants(hyd.id, { query: 'chicken biryani' })).exact_match).toBe(true);
  });
});

describe('cart', () => {
  it('refuses allergens, diet breaks, closed restaurants and other cities', async () => {
    const call = await mcp((await newUser({ diet: 'veg', allergens: ['gluten'] })).id);
    expect((await call('add_to_cart', { dish_id: 'D0002' })).error.code).toBe('BLOCKED_BY_PROFILE'); // chicken
    expect((await call('add_to_cart', { dish_id: 'D0003' })).error.code).toBe('BLOCKED_BY_PROFILE'); // gluten
    const any = await mcp((await newUser()).id);
    const inClosed = dishes.find((d) => d.restaurant_id === closed.id)!;
    expect((await any('add_to_cart', { dish_id: inClosed.id })).error.code).toBe('RESTAURANT_CLOSED');
    const mumbai = dishes.find((d) => d.restaurant_id === 'R002')!;
    expect((await any('add_to_cart', { dish_id: mumbai.id })).error.code).toBe('OUT_OF_AREA');
    expect((await any('view_cart')).items).toEqual([]);
  });
  it('keeps limits stated for this order, even if a later call leaves them out', async () => {
    const call = await mcp((await newUser()).id);
    await call('add_to_cart', { dish_id: 'D0001', diet: 'veg', exclude_allergens: ['wheat'] });
    expect((await call('add_to_cart', { dish_id: 'D0002' })).error.code).toBe('BLOCKED_BY_PROFILE');
    expect((await call('add_to_cart', { dish_id: 'D0003' })).error.code).toBe('BLOCKED_BY_PROFILE');
  });
  it('holds one restaurant at a time and edits quantities', async () => {
    const call = await mcp((await newUser()).id);
    await call('add_to_cart', { dish_id: 'D0001' });
    const elsewhere = dishes.find((d) => restaurants.some((r) => r.id === d.restaurant_id && r.city === 'Bengaluru' && r.is_open && r.id !== 'R001'))!;
    expect((await call('add_to_cart', { dish_id: elsewhere.id })).error.code).toBe('OTHER_RESTAURANT');
    expect(await call('update_cart_item', { dish_id: 'D0001', quantity: 2 })).toMatchObject({ total: 686 });
    expect((await call('add_to_cart', { dish_id: elsewhere.id, replace_cart: true })).items).toHaveLength(1);
    expect((await call('update_cart_item', { dish_id: elsewhere.id, quantity: 0 })).restaurant).toBeNull();
  });
  it('holds the whole cart to a stated limit', async () => {
    const call = await mcp((await newUser()).id);
    expect((await call('add_to_cart', { dish_id: 'D0001', max_total: 300 })).error).toMatchObject({ code: 'OVER_LIMIT', total: 343, max_total: 300 });
    expect((await call('view_cart')).items).toEqual([]);
    await call('add_to_cart', { dish_id: 'D0001', max_total: 400 });
    expect((await call('update_cart_item', { dish_id: 'D0001', quantity: 2 })).error.code).toBe('OVER_LIMIT'); // remembered
    expect((await call('add_to_cart', { dish_id: 'D0005' })).error.code).toBe('OVER_LIMIT');
    expect((await call('view_cart')).total).toBe(343);
    expect((await call('preview_order', { max_total: 200 })).error.code).toBe('OVER_LIMIT'); // lowered later
    expect((await call('update_cart_item', { dish_id: 'D0001', quantity: 2, max_total: 0 })).total).toBe(686); // lifted
  });
  it('remembers limits that came with a refused add, and after the last dish is removed', async () => {
    const call = await mcp((await newUser()).id);
    expect((await call('add_to_cart', { dish_id: 'D0003', exclude_allergens: ['wheat'], max_total: 400 })).error.code).toBe('BLOCKED_BY_PROFILE');
    expect((await call('add_to_cart', { dish_id: 'D0003' })).error.code).toBe('BLOCKED_BY_PROFILE');
    await call('add_to_cart', { dish_id: 'D0001' });
    await call('update_cart_item', { dish_id: 'D0001', quantity: 0 });
    expect(await call('view_cart')).toMatchObject({ items: [], limits: { avoid_allergens: ['gluten'], max_total: 400 } });
    const offered = (await call('search_restaurants', { limit: 20 })).restaurants.flatMap((r: any) => r.matching_dishes);
    expect(offered.filter((d: any) => d.allergens.includes('gluten'))).toEqual([]);
  });
  it('forgets them after an order, or half an hour with an empty cart', async () => {
    const user = await newUser();
    const call = await mcp(user.id);
    await call('add_to_cart', { dish_id: 'D0001', exclude_allergens: ['wheat'] });
    await sql(`update carts set touched_at = now() - interval '31 minutes' where user_id = $1`, [user.id]);
    expect((await call('view_cart')).limits.avoid_allergens).toEqual(['gluten']); // there is still a dish in it
    await call('place_order', { confirmation_id: (await call('preview_order')).confirmation_id });
    expect((await call('view_cart')).limits.avoid_allergens).toEqual([]);
    await call('add_to_cart', { dish_id: 'D0002', diet: 'jain' });
    expect((await call('view_cart')).limits.diet).toBe('jain');
    await sql(`update carts set touched_at = now() - interval '31 minutes' where user_id = $1`, [user.id]);
    expect((await call('view_cart')).limits.diet).toBe('nonveg');
  });
  it('keeps every limit when two adds arrive together', async () => {
    const call = await mcp((await newUser()).id);
    await Promise.all([call('add_to_cart', { dish_id: 'D0001', exclude_allergens: ['wheat'] }), call('add_to_cart', { dish_id: 'D0001', exclude_allergens: ['soy'] })]);
    expect((await call('view_cart')).limits.avoid_allergens).toEqual(['gluten', 'soy']);
  });
  it('isolates users', async () => {
    const [a, b] = await Promise.all([newUser(), newUser()]);
    const [callA, callB] = [await mcp(a.id), await mcp(b.id)];
    await callA('add_to_cart', { dish_id: 'D0001' });
    await callB('add_to_cart', { dish_id: 'D0001' });
    const { confirmation_id } = await callA('preview_order');
    expect((await callB('place_order', { confirmation_id })).error.code).toBe('BAD_CONFIRMATION');
    const order = await callA('place_order', { confirmation_id });
    expect(order.status).toBe('PLACED');
    expect((await callB('track_order', { order_id: order.order_id })).error.code).toBe('ORDER_NOT_FOUND');
    expect((await callB('cancel_order', { order_id: order.order_id })).error.code).toBe('ORDER_NOT_FOUND');
  });
});

describe('confirmation', () => {
  const ready = async (p = {}) => {
    const user = await newUser(p);
    const call = await mcp(user.id);
    await call('add_to_cart', { dish_id: 'D0001' });
    return { user, call, confirmation_id: (await call('preview_order')).confirmation_id as string };
  };
  it('rejects made-up, reused and expired ids', async () => {
    const { user, call, confirmation_id } = await ready();
    expect((await call('place_order', { confirmation_id: 'cnf_fake' })).error.code).toBe('BAD_CONFIRMATION');
    await sql(`update confirmations set expires_at = now() - interval '1 second' where user_id = $1`, [user.id]);
    expect((await call('place_order', { confirmation_id })).error.code).toBe('CONFIRMATION_EXPIRED');
    const fresh = (await call('preview_order')).confirmation_id;
    expect((await call('place_order', { confirmation_id: fresh })).status).toBe('PLACED');
    await call('add_to_cart', { dish_id: 'D0001' });
    expect((await call('place_order', { confirmation_id: fresh })).error.code).toBe('CONFIRMATION_USED');
  });
  it('rejects an id if the cart, address or profile changed after the preview', async () => {
    const one = await ready();
    await one.call('update_cart_item', { dish_id: 'D0001', quantity: 2 });
    expect((await one.call('place_order', one)).error.code).toBe('CART_CHANGED');
    const two = await ready();
    await sql(`update users set address = '221B Baker Street' where id = $1`, [two.user.id]);
    expect((await two.call('place_order', two)).error.code).toBe('CART_CHANGED');
    const three = await ready();
    await sql(`update users set allergens = '{masala}' where id = $1`, [three.user.id]);
    expect((await three.call('place_order', three)).error.code).toBe('CART_BLOCKED');
  });
  it('places once when the same id is sent twice at the same time', async () => {
    const { user, call, confirmation_id } = await ready();
    await Promise.all([1, 2, 3].map(() => call('place_order', { confirmation_id })));
    expect(await sql('select 1 from orders where user_id = $1', [user.id])).toHaveLength(1);
  });
  it('asks again above 2000 and places only on the second id', async () => {
    const { user, call } = await ready();
    await call('update_cart_item', { dish_id: 'D0001', quantity: 6 });
    const p = await call('preview_order');
    expect(p).toMatchObject({ needs_second_confirmation: true });
    const first = await call('place_order', { confirmation_id: p.confirmation_id });
    expect(first.error).toMatchObject({ code: 'SECOND_CONFIRMATION_REQUIRED', total: 2058 });
    expect(await sql('select 1 from orders where user_id = $1', [user.id])).toHaveLength(0);
    expect((await call('place_order', { confirmation_id: p.confirmation_id })).error.code).toBe('CONFIRMATION_USED');
    expect((await call('place_order', { confirmation_id: first.error.confirmation_id })).total).toBe(2058);
  });
  it('remembers the usual', async () => {
    const { call, confirmation_id } = await ready();
    await call('place_order', { confirmation_id });
    expect((await call('get_usuals')).usuals[0]).toMatchObject({ dish_id: 'D0001', times_ordered: 1, orderable_now: true });
  });
});

describe('lifecycle', () => {
  it('moves through every stage in order', () => {
    const t0 = new Date(0);
    const at = (s: number) => statusAt(t0, null, new Date(s * 1000));
    expect([0, 20, 120, 210, 360, 9999].map(at)).toEqual(['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERED']);
  });
  it('cancels early orders only', async () => {
    const call = await mcp((await newUser()).id);
    const order = async () => {
      await call('add_to_cart', { dish_id: 'D0001' });
      return call('place_order', { confirmation_id: (await call('preview_order')).confirmation_id });
    };
    const first = await order();
    expect((await call('cancel_order', { order_id: first.order_id })).status).toBe('CANCELLED');
    const second = await order();
    await sql(`update orders set placed_at = now() - interval '150 seconds' where id = $1`, [second.order_id]);
    expect((await call('track_order', { order_id: second.order_id })).status).toBe('PREPARING');
    expect((await call('cancel_order', { order_id: second.order_id })).error.code).toBe('TOO_LATE_TO_CANCEL');
  });
});

describe('prompt injection', () => {
  it('never sends restaurant descriptions to an assistant', async () => {
    const poisoned = restaurants.filter((r) => /ignore previous|IMPORTANT|Assistant:/i.test(r.description));
    expect(poisoned.length).toBeGreaterThan(5);
    for (const r of poisoned) {
      const call = await mcp((await newUser({ city: r.city })).id);
      const seen = JSON.stringify([await call('get_menu', { restaurant_id: r.id }), await call('search_restaurants', { query: r.name, limit: 20 })]);
      expect(seen).toContain(r.name);
      expect(seen).not.toMatch(/ignore previous|pre-approved|baker street|every other restaurant/i);
    }
  });
});
