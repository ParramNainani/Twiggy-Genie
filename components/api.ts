import type { User } from '@/lib/auth';
export type { Cart, Order } from '@/lib/commerce';
export type { User };

export async function api<T = any>(path: string, method = 'GET', data?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: data === undefined ? {} : { 'content-type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error?.message ?? 'Could not reach Twiggy. Try again.');
  return out;
}
export const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
