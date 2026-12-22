import { cookies } from 'next/headers';
import { z } from 'zod';
import { bearer, userForToken, type User } from './auth';
import { TwiggyError } from './errors';

export const COOKIE = 'twiggy_session';

export async function requireUser(req: Request): Promise<User> {
  const user = await userForToken(bearer(req) ?? (await cookies()).get(COOKIE)?.value);
  if (!user) throw new TwiggyError('UNAUTHENTICATED', 'Log in first.', {}, 401);
  return user;
}

export async function setSession(token: string) {
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 30 * 86400,
  });
}

/** Parses a JSON body. Requiring the JSON content type also blocks cross-site form posts. */
export async function body<S extends z.ZodType>(req: Request, schema: S): Promise<z.infer<S>> {
  if (!req.headers.get('content-type')?.includes('application/json'))
    throw new TwiggyError('BAD_REQUEST', 'Send JSON with content-type application/json.', {}, 415);
  return schema.parse(await req.json().catch(() => ({})));
}

/** Runs a route and turns known errors into JSON. */
export async function route(work: () => Promise<unknown>): Promise<Response> {
  try {
    const out = await work();
    return out instanceof Response ? out : Response.json(out);
  } catch (e) {
    if (e instanceof z.ZodError)
      return Response.json(
        { error: { code: 'BAD_REQUEST', message: e.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ') } },
        { status: 400 },
      );
    if (e instanceof TwiggyError)
      return Response.json({ error: { code: e.code, message: e.message, ...e.details } }, { status: e.status });
    console.error(e);
    return Response.json({ error: { code: 'INTERNAL', message: 'Something went wrong on our side.' } }, { status: 500 });
  }
}
