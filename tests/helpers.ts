import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { createTwiggyServer } from '@/lib/mcp';

export const newUser = (p: Partial<Parameters<typeof createUser>[0]> = {}) =>
  createUser({ name: 'Test', city: 'Bengaluru', diet: 'nonveg', allergens: [], budget: 500, ...p });

/** A real MCP client talking to a real server for this user. */
export async function mcp(userId: string) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '1' });
  await Promise.all([createTwiggyServer(userId).connect(b), client.connect(a)]);
  return async (name: string, args: Record<string, unknown> = {}): Promise<any> => {
    const r: any = await client.callTool({ name, arguments: args });
    return r.structuredContent ?? JSON.parse(r.content[0].text);
  };
}

export const sql = async (q: string, p: unknown[] = []) => (await db()).query(q, p);
