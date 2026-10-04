-- Payment history fields + mentorship plan catalog for JEE/NEET checkout

alter table public.payment_orders
  add column if not exists razorpay_payment_id text;

create index if not exists idx_payment_orders_user_created
  on public.payment_orders (user_id, created_at desc);

-- Expire mentorship enrollments alongside subscriptions/entitlements
create or replace function public.expire_access()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  sub_count integer;
  ent_count integer;
  mentorship_count integer;
begin
  update public.subscriptions
  set status = 'expired', updated_at = now()
  where status in ('trial', 'active')
    and ends_at < now();
  get diagnostics sub_count = row_count;

  delete from public.entitlements
  where valid_until < now();
  get diagnostics ent_count = row_count;

  update public.mentorship_enrollments
  set status = 'ended'
  where status = 'active'
    and ends_at is not null
    and ends_at < now();
  get diagnostics mentorship_count = row_count;

  return jsonb_build_object(
    'subscriptions_expired', sub_count,
    'entitlements_removed', ent_count,
    'mentorship_ended', mentorship_count
  );
end;
$$;

-- Keep self-repair aware of payment_orders.payment id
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
    alter table public.subjects add column if not exists chapter_count_estimate integer not null default 0;
    alter table public.subjects add column if not exists question_count_estimate integer not null default 0;
    alter table public.subjects add column if not exists blurb text;
    notes := array_append(notes, 'subjects_columns');
  exception when others then
    notes := array_append(notes, 'subjects_skip');
  end;

  begin
    alter table public.chapters add column if not exists unit_name text;
    alter table public.chapters add column if not exists question_count_estimate integer not null default 0;
    notes := array_append(notes, 'chapters_columns');
  exception when others then
    notes := array_append(notes, 'chapters_skip');
  end;

  begin
    create unique index if not exists plans_slug_unique on public.plans (slug);
  exception when others then
    null;
  end;

  begin
    create index if not exists idx_payment_orders_user_created
      on public.payment_orders (user_id, created_at desc);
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

-- Mentorship catalog aligned with frontend JEE / NEET tiers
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
