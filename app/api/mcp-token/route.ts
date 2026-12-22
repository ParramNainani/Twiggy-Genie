import { issueToken } from '@/lib/auth';
import { requireUser, route } from '@/lib/http';

/** A token for Claude, Cursor or any MCP client. Shown once; only its hash is stored. */
export const POST = (req: Request) =>
  route(async () => ({ token: await issueToken((await requireUser(req)).id, 'mcp') }));
