-- WO-AEO-SHOPIFY-001 (Rev B, December 24, 2026): the Shopify embedded app.
--
-- Five tables, written and read only by the server (api/shopify.ts, api/shopify-webhooks.ts,
-- api/llm-generate.ts, api/run-sweep.ts) with the service role. Row level security is on and no
-- policy exists, so the browser roles (anon, authenticated) can read or write nothing here.
--
-- What is stored, and for how long (WO Part F, rule 2):
--   shopify_shops    one row per store: the store's myshopify domain, its name and primary domain,
--                    the plan, trial flag and Shopify subscription id (a cached copy; Shopify's billing is the record), and the store's offline access token,
--                    encrypted (AES-256-GCM, key in SHOPIFY_TOKEN_KEY). The token is erased on
--                    app/uninstalled; the whole row is deleted on shop/redact.
--   shopify_usage    one row per audited page and per citation check, for the monthly caps.
--   shopify_audits   the AEO score and reasons for each audited page (public storefront pages only).
--   shopify_changes  the dated change log: each structured data block the owner approved,
--                    published or removed.
--   shopify_checks   which citation sweep (citation_sweeps.id) belongs to which store.
-- No customer or order data is requested or stored: the app asks for read_products and
-- read_content only. Everything for a store, including its citation_sweeps rows, is deleted when
-- Shopify sends shop/redact (48 hours after uninstall).

create table if not exists public.shopify_shops (
  shop text primary key,
  shop_name text,
  primary_domain text,
  access_token_enc text,
  refresh_token_enc text,
  token_expires_at timestamptz,
  scope text,
  plan text not null default 'none' check (plan in ('starter', 'growth', 'none')),
  in_trial boolean not null default false,
  period_start timestamptz,
  subscription_id text,
  subscription_status text,
  installed_at timestamptz not null default now(),
  uninstalled_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.shopify_usage (
  id uuid primary key default gen_random_uuid(),
  shop text not null references public.shopify_shops(shop) on delete cascade,
  kind text not null check (kind in ('page_audit', 'citation_check')),
  ref text,
  created_at timestamptz not null default now()
);
create index if not exists shopify_usage_shop_kind_created on public.shopify_usage (shop, kind, created_at);

create table if not exists public.shopify_audits (
  id uuid primary key default gen_random_uuid(),
  shop text not null references public.shopify_shops(shop) on delete cascade,
  url text not null,
  page_type text not null,
  score integer,
  result jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists shopify_audits_shop_created on public.shopify_audits (shop, created_at desc);

create table if not exists public.shopify_changes (
  id uuid primary key default gen_random_uuid(),
  shop text not null references public.shopify_shops(shop) on delete cascade,
  kind text not null check (kind in ('organization', 'product', 'faq')),
  target text not null,
  action text not null check (action in ('published', 'removed')),
  jsonld jsonb,
  approved_by text,
  created_at timestamptz not null default now()
);
create index if not exists shopify_changes_shop_created on public.shopify_changes (shop, created_at desc);

create table if not exists public.shopify_checks (
  id uuid primary key default gen_random_uuid(),
  shop text not null references public.shopify_shops(shop) on delete cascade,
  sweep_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists shopify_checks_shop_created on public.shopify_checks (shop, created_at desc);

alter table public.shopify_shops enable row level security;
alter table public.shopify_usage enable row level security;
alter table public.shopify_audits enable row level security;
alter table public.shopify_changes enable row level security;
alter table public.shopify_checks enable row level security;

-- Server only. No policy for anon or authenticated, and no grant to them.
grant select, insert, update, delete on table public.shopify_shops to service_role;
grant select, insert, update, delete on table public.shopify_usage to service_role;
grant select, insert, update, delete on table public.shopify_audits to service_role;
grant select, insert, update, delete on table public.shopify_changes to service_role;
grant select, insert, update, delete on table public.shopify_checks to service_role;
