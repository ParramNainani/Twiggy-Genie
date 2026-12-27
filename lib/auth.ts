import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { z } from 'zod';
import { db } from './db';
import { TwiggyError } from './errors';
import { CITIES, distanceKm, resolveCity } from './geo';
import { normalizeAllergens, normalizeDiet, type Diet } from './guard';
import { DEMO_USERS } from './schema';

const scrypt = promisify(scryptCb) as (pw: string, salt: string, len: number) => Promise<Buffer>;
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export interface User {
  id: string;
  email: string | null;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string[];
  budget: number;
}
const USER_COLUMNS = 'id, email, name, city, address, lat, lng, diet, allergens, budget';

export const profileInput = z.object({
  name: z.string().trim().max(60).default(''),
  city: z.string().min(1).max(40),
  address: z.string().trim().max(200).optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
  diet: z.string(),
  allergens: z.array(z.string().max(40)).max(20).default([]),
  budget: z.number().int().min(1).max(100_000).default(500),
});
export const signupInput = profileInput.extend({
  email: z.email().max(200).transform((e) => e.toLowerCase()),
  password: z.string().min(8, 'Use at least 8 characters').max(200),
});

function cleanProfile(p: z.infer<typeof profileInput>) {
  const vegan = /^vegan$/i.test(p.diet.trim()); // not a dataset diet: vegetarian without dairy
  const diet = vegan ? 'veg' : normalizeDiet(p.diet);
  if (!diet) throw new TwiggyError('BAD_DIET', 'diet must be veg, jain, eggetarian or nonveg.');
  const city = resolveCity(p.city);
  const centre = CITIES[city];
  // Without a pin the user is placed at the city centre. A pin far outside the city is ignored.
  const pin = p.lat != null && p.lng != null ? { lat: p.lat, lng: p.lng } : centre;
  const at = distanceKm(pin, centre) <= 40 ? pin : centre;
  const address = p.address?.replace(/^city centre, [a-z]+$/i, ''); // the default of the city they lived in before
  return [
    p.name, city, address || `City centre, ${city}`, at.lat, at.lng, diet, normalizeAllergens(vegan ? [...p.allergens, 'dairy'] : p.allergens), p.budget,
  ];
}

const hashPassword = async (pw: string) => {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await scrypt(pw, salt, 64)).toString('hex')}`;
};
async function passwordMatches(pw: string, stored: string) {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(await scrypt(pw, salt, 64), Buffer.from(hash, 'hex'));
}

export async function createUser(p: z.infer<typeof profileInput>, login?: { email: string; password: string }) {
  const values = cleanProfile(p);
  const hash = login ? await hashPassword(login.password) : null;
  const { query } = await db();
  const rows = await query<User>(
    `insert into users (name, city, address, lat, lng, diet, allergens, budget, email, password_hash)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict (email) do nothing returning ${USER_COLUMNS}`,
    [...values, login?.email ?? null, hash],
  );
  if (!rows[0]) throw new TwiggyError('EMAIL_TAKEN', 'That email already has an account. Log in instead.', {}, 409);
  return rows[0];
}

export async function updateProfile(userId: string, p: z.infer<typeof profileInput>) {
  const { query } = await db();
  const [user] = await query<User>(
    `update users set name=$1, city=$2, address=$3, lat=$4, lng=$5, diet=$6, allergens=$7, budget=$8
     where id=$9 returning ${USER_COLUMNS}`,
    [...cleanProfile(p), userId],
  );
  return user;
}

const DUMMY_HASH = `${'0'.repeat(32)}:${'0'.repeat(128)}`;

export async function login(email: string, password: string): Promise<User> {
  const { query } = await db();
  const [row] = await query(`select id, password_hash, locked_until from users where email = $1`, [email.toLowerCase()]);
  if (row?.locked_until && new Date(row.locked_until) > new Date())
    throw new TwiggyError('LOCKED', 'Too many attempts. Try again in 15 minutes.', {}, 429);
  // Hash even for unknown emails so response time does not reveal who has an account.
  const ok = await passwordMatches(password, row?.password_hash ?? DUMMY_HASH);
  if (!row || !ok) {
    // The demo passwords are public, so a lock protects nothing there and would shut everyone else out.
    if (row && !DEMO_USERS.some((u) => u.email === email.toLowerCase()))
      await query(
        `update users set failed_logins = (failed_logins + 1) % 8,
         locked_until = case when failed_logins + 1 >= 8 then now() + interval '15 minutes' end where id = $1`,
        [row.id],
      );
    throw new TwiggyError('BAD_LOGIN', 'Email or password is wrong.', {}, 401);
  }
  await query('update users set failed_logins = 0, locked_until = null where id = $1', [row.id]);
  return (await getUser(row.id))!;
}

export async function getUser(id: string): Promise<User | null> {
  const { query } = await db();
  return (await query<User>(`select ${USER_COLUMNS} from users where id = $1`, [id]))[0] ?? null;
}

const LIFETIME_DAYS = { session: 30, mcp: 90, eval: 7 };

export async function issueToken(userId: string, kind: keyof typeof LIFETIME_DAYS): Promise<string> {
  const token = `twg_${randomBytes(32).toString('base64url')}`;
  const { query } = await db();
  await query(
    `insert into tokens (hash, user_id, kind, expires_at) values ($1, $2, $3, now() + make_interval(days => $4))`,
    [sha256(token), userId, kind, LIFETIME_DAYS[kind]],
  );
  return token;
}

/** Signs out every assistant this user connected. */
export async function revokeAssistants(userId: string) {
  await (await db()).query(`delete from tokens where user_id = $1 and kind = 'mcp'`, [userId]);
}

export async function revokeToken(token: string) {
  await (await db()).query('delete from tokens where hash = $1', [sha256(token)]);
}

export async function userForToken(token: string | null | undefined): Promise<User | null> {
  if (!token) return null;
  const { query } = await db();
  const [row] = await query('select user_id from tokens where hash = $1 and expires_at > now()', [sha256(token)]);
  return row ? getUser(row.user_id) : null;
}

export const bearer = (req: Request) => req.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? null;
