-- Terms / refund acceptance records for mentorship checkout.
-- Safe to re-run in the Supabase SQL editor.

create table if not exists public.policy_acceptances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles (id) on delete set null,
  email text not null,
  name text,
  plan_id uuid references public.plans (id) on delete set null,
  plan_name text,
  track text,
  policy_version text not null,
  terms_accepted boolean not null default false,
  refund_accepted boolean not null default false,
  privacy_acknowledged boolean not null default false,
  user_agent text,
  ip text,
  accepted_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_policy_acceptances_user
  on public.policy_acceptances (user_id, accepted_at desc);

create index if not exists idx_policy_acceptances_email
  on public.policy_acceptances (email, accepted_at desc);

alter table public.policy_acceptances enable row level security;

do $$
begin
  create policy policy_acceptances_select_own on public.policy_acceptances
    for select using (user_id = auth.uid() or public.is_admin());
exception when duplicate_object then null;
end $$;

do $$
begin
  create policy policy_acceptances_insert_own on public.policy_acceptances
    for insert with check (user_id = auth.uid() or public.is_admin());
exception when duplicate_object then null;
end $$;

grant select, insert on public.policy_acceptances to authenticated;
grant all on public.policy_acceptances to service_role;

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

  begin
    create table if not exists public.policy_acceptances (
      id uuid primary key default gen_random_uuid(),
      user_id uuid references public.profiles (id) on delete set null,
      email text not null,
      name text,
      plan_id uuid references public.plans (id) on delete set null,
      plan_name text,
      track text,
      policy_version text not null,
      terms_accepted boolean not null default false,
      refund_accepted boolean not null default false,
      privacy_acknowledged boolean not null default false,
      user_agent text,
      ip text,
      accepted_at timestamptz not null default now(),
      created_at timestamptz not null default now()
    );
    create index if not exists idx_policy_acceptances_user
      on public.policy_acceptances (user_id, accepted_at desc);
    create index if not exists idx_policy_acceptances_email
      on public.policy_acceptances (email, accepted_at desc);
    notes := array_append(notes, 'policy_acceptances');
  exception when others then
    notes := array_append(notes, 'policy_acceptances_skip');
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

notify pgrst, 'reload schema';
