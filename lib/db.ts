import { DEMO_USERS, SCHEMA } from './schema';

export type Query = <T = Record<string, any>>(sql: string, params?: unknown[]) => Promise<T[]>;
export interface Db {
  query: Query;
  tx: <T>(fn: (q: Query) => Promise<T>) => Promise<T>;
}

async function connect(): Promise<Db> {
  if (process.env.DATABASE_URL) {
    const { Pool } = (await import('pg')).default;
    // Always check the server's certificate. pg already treats "require" that way, but warns that a later version will not.
    const connectionString = process.env.DATABASE_URL.replace(/\bsslmode=(prefer|require|verify-ca)\b/, 'sslmode=verify-full');
    const pool = new Pool({ connectionString, max: 5, connectionTimeoutMillis: 10_000, query_timeout: 15_000 }); // fail, never hang
    // The database may close a connection. Unhandled, that stops the process and every request in it.
    const closed = (e: Error) => console.warn('Database connection closed:', e.message);
    pool.on('error', closed);
    pool.on('connect', (client) => client.on('error', closed)); // the same for a connection in use
    return {
      query: async (sql, params) => (await pool.query(sql, params)).rows as any,
      tx: async (fn) => {
        const client = await pool.connect();
        try {
          await client.query('begin');
          const out = await fn(async (sql, params) => (await client.query(sql, params)).rows as any);
          await client.query('commit');
          client.release();
          return out;
        } catch (e) {
          // If the connection itself broke, rollback fails too. Report the first error and drop the connection.
          await client.query('rollback').then(() => client.release(), (broken) => client.release(broken));
          throw e;
        }
      },
    };
  }
  if (process.env.VERCEL) throw new Error('DATABASE_URL is not set');
  // Local dev and tests: the same Postgres SQL, running in-process.
  const { PGlite } = await import('@electric-sql/pglite');
  const lite = await PGlite.create(process.env.PGLITE_DIR ?? '.pglite');
  return {
    query: async (sql, params) => (await lite.query(sql, params as any[])).rows as any,
    tx: (fn) =>
      lite.transaction((t) => fn(async (sql, params) => (await t.query(sql, params as any[])).rows as any)) as any,
  };
}

/** Creates missing tables and loads the dataset once. Safe to run on every cold start. */
async function prepare(db: Db) {
  const [{ ready }] = await db.query(`select to_regclass('chat_days') is not null and exists (
    select 1 from information_schema.columns where table_schema = current_schema() and table_name = 'carts' and column_name = 'touched_at') as ready`);
  if (ready && (await db.query('select 1 from users where email = $1 and exists (select 1 from dishes)', [DEMO_USERS.at(-1)!.email])).length) return;
  const restaurants = (await import('../data/restaurants.json')).default;
  const dishes = (await import('../data/dishes.json')).default;
  await db.tx(async (q) => {
    await q('select pg_advisory_xact_lock(7201)'); // two cold starts must not seed twice
    for (const statement of SCHEMA.replace(/--.*$/gm, '').split(';')) if (statement.trim()) await q(statement);
    for (const [table, rows] of [['restaurants', restaurants], ['dishes', dishes]] as const) {
      await q(
        `insert into ${table} select * from jsonb_populate_recordset(null::${table}, $1::jsonb) on conflict do nothing`,
        [JSON.stringify(rows)],
      );
    }
    await q(
      `insert into users (email, name, city, address, lat, lng, diet, allergens, password_hash)
       select email, name, city, address, lat, lng, diet, allergens, password_hash from jsonb_populate_recordset(null::users, $1::jsonb)
       on conflict (email) do nothing`,
      [JSON.stringify(DEMO_USERS)],
    );
  });
}

const store = globalThis as unknown as { twiggyDb?: Promise<Db> };

export function db(): Promise<Db> {
  store.twiggyDb ??= connect()
    .then(async (d) => (await prepare(d), d))
    .catch((e) => {
      store.twiggyDb = undefined; // let the next request retry
      throw e;
    });
  return store.twiggyDb;
}
