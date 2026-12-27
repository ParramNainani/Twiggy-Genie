import type { User } from '@/lib/auth';
export type { Cart, Order } from '@/lib/commerce';
export type { User };

export async function api<T = any>(path: string, method = 'GET', data?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    signal: AbortSignal.timeout(20_000), // a dropped connection must end in an error, not in silence
    headers: data === undefined ? {} : { 'content-type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data),
  }).catch(() => { throw new Error('Could not reach Twiggy. Check your connection and try again.'); });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.error?.message ?? 'Could not reach Twiggy. Try again.'), { status: res.status });
  return out;
}
export const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
