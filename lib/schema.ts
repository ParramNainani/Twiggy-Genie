export const SCHEMA = `
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  password_hash text,
  name text not null default '',
  city text not null,
  address text not null,
  lat double precision not null,
  lng double precision not null,
  diet text not null check (diet in ('nonveg','eggetarian','veg','jain')),
  allergens text[] not null default '{}',
  budget integer not null default 500 check (budget > 0),
  failed_logins integer not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);

-- Only the SHA-256 of a token is stored, so a database leak does not leak sessions.
create table if not exists tokens (
  hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  kind text not null check (kind in ('session','mcp','eval')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists restaurants (
  id text primary key,
  name text not null,
  city text not null,
  cuisine text not null,
  description text not null,
  lat double precision not null,
  lng double precision not null,
  rating double precision not null,
  open_hours text not null,
  is_open boolean not null,
  price_band integer not null
);
create index if not exists restaurants_city on restaurants(city);

create table if not exists dishes (
  id text primary key,
  restaurant_id text not null references restaurants(id),
  name text not null,
  veg_type text not null check (veg_type in ('veg','egg','nonveg')),
  jain_friendly boolean not null,
  spice_level integer not null,
  allergens text[] not null,
  price integer not null,
  prep_minutes integer not null,
  rating double precision not null
);
create index if not exists dishes_restaurant on dishes(restaurant_id);

-- One live cart per user, with the limits stated for this order only ("no dairy today", "under 300").
-- They can tighten the profile, never loosen it. max_total 0 means the user lifted their limit.
create table if not exists carts (
  user_id uuid primary key references users(id) on delete cascade,
  diet text,
  avoid text[] not null default '{}',
  max_total integer,
  touched_at timestamptz not null default now()
);
alter table carts add column if not exists touched_at timestamptz not null default now();
create table if not exists cart_items (
  user_id uuid not null references carts(user_id) on delete cascade,
  dish_id text not null references dishes(id),
  quantity integer not null check (quantity between 1 and 50),
  added_by text not null default '',
  added_at timestamptz not null default now(),
  primary key (user_id, dish_id)
);

create table if not exists confirmations (
  id text primary key,
  user_id uuid not null references users(id) on delete cascade,
  fingerprint text not null,
  total integer not null,
  step integer not null default 1,
  expires_at timestamptz not null,
  used_at timestamptz
);

create table if not exists orders (
  id text primary key,
  user_id uuid not null references users(id) on delete cascade,
  restaurant_id text not null references restaurants(id),
  confirmation_id text not null unique references confirmations(id),
  address text not null,
  total integer not null,
  eta_minutes integer not null,
  placed_at timestamptz not null default now(),
  cancelled_at timestamptz
);
create index if not exists orders_user on orders(user_id, placed_at desc);
create table if not exists order_items (
  order_id text not null references orders(id) on delete cascade,
  dish_id text not null references dishes(id),
  name text not null,
  price integer not null,
  quantity integer not null,
  primary key (order_id, dish_id)
);

create table if not exists chats (
  user_id uuid primary key references users(id) on delete cascade,
  messages jsonb not null default '[]',
  updated_at timestamptz not null default now()
);

create table if not exists group_links (
  code text primary key,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null
);

-- Chat turns per day across all users, to cap what the model key can spend.
create table if not exists chat_days (
  day date primary key,
  turns integer not null
);
`;

// Shared logins for trying the app, listed in the README. The password is public on purpose, so nothing private belongs in them.
const DEMO_PASSWORD_HASH =
  'a58acb8310dbbbc0e29106f9a16f7461:d76cc1806a8cd860a4fae53e3757939fdbb22e67ea9911cd85fa25e7fa76d79392e185e852746ee452aadef3cc79272fa1c1dd371513081cae44e1e2f3d46923';
export const DEMO_USERS = [
  { email: 'veg@demo.twiggy.example', name: 'Asha', city: 'Bengaluru', address: 'City centre, Bengaluru', lat: 12.9716, lng: 77.5946, diet: 'veg', allergens: ['peanut'] },
  { email: 'nonveg@demo.twiggy.example', name: 'Kabir', city: 'Delhi', address: 'City centre, Delhi', lat: 28.6139, lng: 77.209, diet: 'nonveg', allergens: [] },
].map((u) => ({ ...u, password_hash: DEMO_PASSWORD_HASH }));
