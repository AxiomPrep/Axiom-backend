-- One-shot production fix: plans columns + payment history + mentorship catalog
-- Safe to re-run in Supabase SQL Editor.

-- 1) Plans columns used by mentorship checkout
alter table public.plans
  add column if not exists slug text,
  add column if not exists tagline text,
  add column if not exists sort_order integer not null default 0,
  add column if not exists includes_platform boolean not null default true,
  add column if not exists mentorship_tier text;

do $$
begin
  alter table public.plans
    add constraint plans_mentorship_tier_check
    check (mentorship_tier is null or mentorship_tier in ('none', 'a', 'b'));
exception
  when duplicate_object then null;
end $$;

create unique index if not exists plans_slug_unique on public.plans (slug);

update public.plans
set slug = coalesce(nullif(slug, ''), regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g'))
where slug is null or slug = '';

-- 2) Payment history column
alter table public.payment_orders
  add column if not exists razorpay_payment_id text;

create index if not exists idx_payment_orders_user_created
  on public.payment_orders (user_id, created_at desc);

-- 3) Mentorship enrollments (if missing)
create table if not exists public.mentorship_enrollments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  plan_id uuid references public.plans (id) on delete set null,
  tier text not null check (tier in ('a', 'b')),
  status text not null default 'active' check (status in ('active', 'paused', 'ended')),
  whatsapp_group_url text,
  mentor_label text,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_mentorship_user on public.mentorship_enrollments (user_id, status);

alter table public.mentorship_enrollments enable row level security;

do $$
begin
  create policy mentorship_own on public.mentorship_enrollments
    for select using (user_id = auth.uid() or public.is_admin());
exception when duplicate_object then null;
end $$;

do $$
begin
  create policy mentorship_admin on public.mentorship_enrollments
    for all using (public.is_admin()) with check (public.is_admin());
exception when duplicate_object then null;
end $$;

-- 4) Self-repair RPC used by backend boot
create or replace function public.axiom_self_repair()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  notes text[] := '{}';
begin
  begin
    alter table public.plans add column if not exists slug text;
    alter table public.plans add column if not exists tagline text;
    alter table public.plans add column if not exists sort_order integer not null default 0;
    alter table public.plans add column if not exists includes_platform boolean not null default true;
    alter table public.plans add column if not exists mentorship_tier text;
    notes := array_append(notes, 'plans_columns');
  exception when others then
    notes := array_append(notes, 'plans_skip');
  end;

  begin
    alter table public.payment_orders add column if not exists razorpay_payment_id text;
    notes := array_append(notes, 'payment_orders_columns');
  exception when others then
    notes := array_append(notes, 'payment_orders_skip');
  end;

  begin
    create unique index if not exists plans_slug_unique on public.plans (slug);
  exception when others then
    null;
  end;

  update public.plans
  set slug = coalesce(nullif(slug, ''), regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g'))
  where slug is null or slug = '';

  return jsonb_build_object('ok', true, 'notes', notes);
end;
$$;

revoke all on function public.axiom_self_repair() from public;
grant execute on function public.axiom_self_repair() to service_role;
grant execute on function public.axiom_self_repair() to postgres;

-- 5) Mentorship catalog used by frontend checkout
update public.plans
set is_active = false
where slug in ('mentorship-a', 'mentorship-b');

insert into public.plans (
  name, slug, type, price_paise, duration_days, features, tagline,
  includes_platform, mentorship_tier, sort_order, is_active
) values
(
  'IIT-JEE Mentorship Gold',
  'jee-mentorship-gold',
  'one_time',
  39900,
  30,
  '{"platform":false,"mentorship_a":true,"track":"jee"}'::jsonb,
  'IIT-JEE · GMC & NIT student mentors',
  false,
  'a',
  10,
  true
),
(
  'IIT-JEE Mentorship Diamond',
  'jee-mentorship-diamond',
  'one_time',
  79900,
  30,
  '{"platform":false,"mentorship_b":true,"track":"jee"}'::jsonb,
  'IIT-JEE · AIIMS · IIT Delhi · IIT Bombay · ISI Kolkata',
  false,
  'b',
  11,
  true
),
(
  'NEET Mentorship Gold',
  'neet-mentorship-gold',
  'one_time',
  39900,
  30,
  '{"platform":false,"mentorship_a":true,"track":"neet"}'::jsonb,
  'NEET · Brilliancy Mentors · Gold',
  false,
  'a',
  12,
  true
),
(
  'NEET Mentorship Platinum',
  'neet-mentorship-platinum',
  'one_time',
  84900,
  30,
  '{"platform":false,"mentorship_b":true,"track":"neet"}'::jsonb,
  'NEET · Brilliancy Mentors · Platinum',
  false,
  'b',
  13,
  true
)
on conflict (slug) do update set
  name = excluded.name,
  type = excluded.type,
  price_paise = excluded.price_paise,
  duration_days = excluded.duration_days,
  features = excluded.features,
  tagline = excluded.tagline,
  includes_platform = excluded.includes_platform,
  mentorship_tier = excluded.mentorship_tier,
  sort_order = excluded.sort_order,
  is_active = true;

-- Refresh PostgREST schema cache
notify pgrst, 'reload schema';
