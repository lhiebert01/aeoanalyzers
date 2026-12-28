-- WO-PORTFOLIO-CONTACT-FORMS-001: 5 contact messages per hour per visitor.
-- Key is a salted SHA-256 of the IP (never the IP itself); rows expire after an hour.
-- Only the service role may call the function; the table has RLS on and no policies.
create table if not exists public.contact_rate (
  key text not null,
  at timestamptz not null default now()
);
create index if not exists contact_rate_key_at on public.contact_rate (key, at);
alter table public.contact_rate enable row level security;
revoke all on public.contact_rate from anon, authenticated;
-- Dec 28 2026: the explicit grant the repo rule asks for, matching what is live. Only the server
-- (service_role) reads, adds and expires rows; anon and authenticated get nothing.
grant select, insert, delete on public.contact_rate to service_role;

create or replace function public.contact_rate_hit(p_key text, p_max int, p_window_seconds int)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from contact_rate where at < now() - make_interval(secs => p_window_seconds);
  select count(*) into n from contact_rate where key = p_key and at > now() - make_interval(secs => p_window_seconds);
  if n >= p_max then return false; end if;
  insert into contact_rate(key) values (p_key);
  return true;
end $$;
revoke all on function public.contact_rate_hit(text,int,int) from public, anon, authenticated;
grant execute on function public.contact_rate_hit(text,int,int) to service_role;
