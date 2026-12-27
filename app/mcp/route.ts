import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { bearer, userForToken } from '@/lib/auth';
import { createTwiggyServer, tidyArgs } from '@/lib/mcp';

export const maxDuration = 60;

// Browser-based clients such as MCP Inspector need CORS. Auth is a bearer header, never a cookie,
// so an open origin gives a website nothing it does not already have.
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, accept, mcp-protocol-version, mcp-session-id, mcp-method, mcp-name',
};
const rpcError = (status: number, code: number, message: string, headers = {}) =>
  Response.json({ jsonrpc: '2.0', error: { code, message }, id: null }, { status, headers: { ...CORS, ...headers } });

export async function POST(req: Request) {
  const user = await userForToken(bearer(req));
  if (!user) return rpcError(401, -32001, 'Send a valid Twiggy bearer token.', { 'www-authenticate': 'Bearer' });
  // Stateless: all state is in Postgres, so any instance can serve any request.
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await createTwiggyServer(user.id).connect(transport);
  const text = await req.text();
  let json: any;
  try { json = JSON.parse(text); } catch { /* the transport reports bad JSON itself */ }
  const tidy = (m: any) => (m?.method === 'tools/call' && m.params ? { ...m, params: { ...m.params, arguments: tidyArgs(m.params.arguments) } } : m);
  const parsedBody = Array.isArray(json) ? json.map(tidy) : tidy(json);
  // Every reply here is JSON, so a plain HTTP client that does not also accept an event stream is served, not refused.
  const headers = new Headers(req.headers);
  headers.set('accept', 'application/json, text/event-stream');
  const res = await transport.handleRequest(new Request(req.url, { method: 'POST', headers, body: text }), { parsedBody });
  for (const [k, v] of Object.entries(CORS)) res.headers.set(k, v);
  return res;
}

const notAllowed = () => rpcError(405, -32000, 'This server is stateless. Use POST.', { allow: 'POST, OPTIONS' });
export { notAllowed as GET, notAllowed as DELETE };
export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
