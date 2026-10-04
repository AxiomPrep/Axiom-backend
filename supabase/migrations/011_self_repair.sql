-- Idempotent schema repair. Safe to re-run. Call: select public.axiom_self_repair();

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

  update public.plans
  set slug = coalesce(nullif(slug, ''), regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g'))
  where slug is null or slug = '';

  return jsonb_build_object('ok', true, 'notes', notes);
end;
$$;

revoke all on function public.axiom_self_repair() from public;
grant execute on function public.axiom_self_repair() to service_role;
grant execute on function public.axiom_self_repair() to postgres;
