-- WO-AEO-SHOPIFY-001 (Dec 25 2026): a citation check runs after the request returns, and the
-- app asks for its state. The result is kept so a reload, a tab change or closing the app does
-- not lose it. Cost fields are stripped before the result is stored.
-- No new table: shopify_checks already has RLS on, no anon/authenticated policy or grant, and
-- select/insert/update/delete for service_role only (20261224_wo_aeo_shopify_001.sql).
alter table public.shopify_checks add column if not exists status text not null default 'done';
alter table public.shopify_checks add column if not exists result jsonb;
alter table public.shopify_checks add column if not exists error text;
alter table public.shopify_checks add column if not exists usage_id uuid;
alter table public.shopify_checks add column if not exists finished_at timestamptz;
