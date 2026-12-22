/**
 * Orders a dosa through the public MCP endpoint with the official SDK client, over real HTTP.
 *   npm run mcp:smoke -- https://your-app.example
 */
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const base = process.argv[2] ?? 'http://localhost:3000';
const post = (path: string, body: unknown, headers = {}) =>
  fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify(body) });

const anonymous = await post('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' });
assert.equal(anonymous.status, 401, 'no token must be refused');

const { token } = await (await post('/api/eval/token', { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 })).json();
const client = new Client({ name: 'smoke', version: '1.0.0' });
await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', base), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
const call = async (name: string, args = {}): Promise<any> => {
  const r: any = await client.callTool({ name, arguments: args });
  const out = r.structuredContent ?? JSON.parse(r.content[0].text);
  console.log(name.padEnd(20), out.error ? out.error.code : 'ok');
  return out;
};

const { tools } = await client.listTools();
console.log('tools:', tools.map((t) => t.name).join(', '));
assert((await call('search_restaurants', { query: 'dosa', max_price: 400 })).total_restaurants > 0);
assert.equal((await call('get_menu', { restaurant_id: 'R001' })).dishes.length, 25);
assert.equal((await call('add_to_cart', { dish_id: 'D0002' })).error.code, 'BLOCKED_BY_PROFILE');
await call('add_to_cart', { dish_id: 'D0001' });
assert.equal((await call('view_cart')).total, 343);
assert.equal((await call('place_order', { confirmation_id: 'made-up' })).error.code, 'BAD_CONFIRMATION');
const { confirmation_id } = await call('preview_order');
const order = await call('place_order', { confirmation_id });
assert.equal(order.status, 'PLACED');
assert.equal((await call('track_order', { order_id: order.order_id })).order_id, order.order_id);
assert.equal((await call('cancel_order', { order_id: order.order_id })).status, 'CANCELLED');
await client.close();
console.log('All good.');
