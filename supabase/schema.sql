-- AI Society Dress Rental — Supabase Postgres Schema
-- Run this entire script once in your Supabase Dashboard > SQL Editor.

-- 1. Products catalog
create table if not exists public.products (
  id integer primary key,
  name text not null,
  category text not null,
  price integer not null check (price > 0),
  days integer not null default 3 check (days between 1 and 30),
  img text not null,
  description text not null default '',
  sizes jsonb not null default '["XS","S","M","L","XL"]'::jsonb,
  size_chart jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Per-size stock inventory
create table if not exists public.inventory (
  product_id integer primary key references public.products(id) on delete cascade,
  sizes jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 3. Rental & purchase orders
create table if not exists public.orders (
  order_number text primary key,
  customer jsonb not null,
  items jsonb not null,
  event_date text,
  delivery_date text,
  notes text not null default '',
  payment_method text not null default '',
  subtotal integer not null default 0,
  discount integer not null default 0,
  promo_code text,
  total integer not null default 0,
  deposit integer not null default 0,
  amount_due integer not null default 0,
  deposit_status text not null default 'Awaiting payment',
  deposit_deduction integer not null default 0,
  deposit_note text not null default '',
  returned_date text,
  late_days integer not null default 0,
  late_fee integer not null default 0,
  terms jsonb,
  status text not null default 'Pending confirmation',
  history jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists orders_created_at_idx on public.orders (created_at asc);
create index if not exists orders_status_idx on public.orders (status);
create index if not exists orders_customer_email_idx on public.orders ((lower(customer->>'email')));

-- 4. Promo codes
create table if not exists public.promos (
  code text primary key,
  type text not null check (type in ('percent', 'fixed')),
  value numeric not null check (value >= 0),
  min_spend integer not null default 0,
  new_customers_only boolean not null default false,
  label text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 5. Store rental rules / settings (single row id = 'default')
create table if not exists public.settings (
  id text primary key default 'default',
  deposit_per_item integer not null default 500 check (deposit_per_item >= 0),
  late_fee_per_day integer not null default 200 check (late_fee_per_day >= 0),
  buffer_days integer not null default 1 check (buffer_days between 0 and 14),
  cancel_free_days integer not null default 3 check (cancel_free_days between 0 and 60),
  refund_days integer not null default 5 check (refund_days between 1 and 60),
  terms_version text not null default '2026-11-25',
  updated_at timestamptz not null default now()
);

-- 6. Administrator credentials (salted scrypt hash; never exposed publicly)
create table if not exists public.admin_accounts (
  username text primary key,
  salt text not null,
  hash text not null,
  updated_at timestamptz not null default now()
);

-- 7. Optional customer profiles table (ready if you enable Supabase Auth later)
create table if not exists public.customer_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  username text unique,
  email text unique not null,
  phone text not null default '',
  address text not null default '',
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ===================== Row Level Security (RLS) =====================
-- The Express / Netlify Function backend uses SUPABASE_SERVICE_ROLE_KEY (server-side only),
-- which bypasses RLS safely. Public anon/authenticated access is locked down below.

alter table public.products enable row level security;
alter table public.inventory enable row level security;
alter table public.orders enable row level security;
alter table public.promos enable row level security;
alter table public.settings enable row level security;
alter table public.admin_accounts enable row level security;
alter table public.customer_profiles enable row level security;

-- Public read-only access for non-sensitive catalog and rental rules
drop policy if exists "Public can read products" on public.products;
create policy "Public can read products"
  on public.products for select
  to anon, authenticated
  using (true);

drop policy if exists "Public can read settings" on public.settings;
create policy "Public can read settings"
  on public.settings for select
  to anon, authenticated
  using (true);

-- Strict default-deny on inventory, orders, promos, and admin_accounts for anon/authenticated
-- (No policies defined => inaccessible via the browser publishable key; server-only via service role)

-- Customer profiles: authenticated users can only read/edit their own profile
drop policy if exists "Users can read own profile" on public.customer_profiles;
create policy "Users can read own profile"
  on public.customer_profiles for select
  to authenticated
  using (auth.uid() = id);

drop policy if exists "Users can insert own profile" on public.customer_profiles;
create policy "Users can insert own profile"
  on public.customer_profiles for insert
  to authenticated
  with check (auth.uid() = id);

drop policy if exists "Users can update own profile" on public.customer_profiles;
create policy "Users can update own profile"
  on public.customer_profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);
