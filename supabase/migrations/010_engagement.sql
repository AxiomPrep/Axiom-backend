-- Plans v2, mentorship, coins, timer hub, daily todos, NCERT annotate library

alter table public.plans
  add column if not exists slug text,
  add column if not exists tagline text,
  add column if not exists sort_order integer not null default 0,
  add column if not exists includes_platform boolean not null default true,
  add column if not exists mentorship_tier text
    check (mentorship_tier is null or mentorship_tier in ('none', 'a', 'b'));

create unique index if not exists plans_slug_unique on public.plans (slug);

-- ---------- Coins (Silver = lecture hours, Gold = questions) ----------
create table if not exists public.coin_wallets (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  silver_coins integer not null default 0 check (silver_coins >= 0),
  gold_coins integer not null default 0 check (gold_coins >= 0),
  lecture_seconds_banked integer not null default 0 check (lecture_seconds_banked >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.coin_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  coin_type text not null check (coin_type in ('silver', 'gold')),
  amount integer not null check (amount > 0),
  reason text not null,
  source text,
  source_id uuid,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_coin_events_user on public.coin_events (user_id, created_at desc);
create index if not exists idx_coin_events_type on public.coin_events (coin_type, created_at desc);

-- ---------- Timer & Focus Hub ----------
create table if not exists public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  subject_id uuid references public.subjects (id) on delete set null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  duration_sec integer not null default 0,
  focus_lock boolean not null default false,
  status text not null default 'running' check (status in ('running', 'stopped', 'cancelled')),
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.study_session_activities (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.study_sessions (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  subject_id uuid references public.subjects (id) on delete set null,
  activity_type text not null check (activity_type in (
    'lecture', 'practice', 'pyq', 'quiz', 'test', 'originals', 'ncert', 'other'
  )),
  label text not null,
  duration_sec integer not null default 0,
  questions_solved integer not null default 0,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_study_sessions_user_day on public.study_sessions (user_id, started_at desc);
create index if not exists idx_study_activities_user on public.study_session_activities (user_id, created_at desc);

-- ---------- Daily To-Do & Reflection ----------
create table if not exists public.daily_todos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  title text not null,
  is_done boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table if not exists public.daily_reflections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  incomplete_reason text,
  created_at timestamptz not null default now(),
  unique (user_id, day)
);

create index if not exists idx_daily_todos_user_day on public.daily_todos (user_id, day);

-- ---------- NCERT Library + annotations (also used by Interactive Book) ----------
create table if not exists public.ncert_books (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects (id) on delete cascade,
  class_level public.class_level,
  title text not null,
  cover_url text,
  storage_path text,
  external_url text,
  page_count integer,
  is_published boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.ncert_prehighlights (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.ncert_books (id) on delete cascade,
  page_number integer not null check (page_number > 0),
  color text not null default '#FDE68A',
  note text,
  rects jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.book_annotations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  source_type text not null check (source_type in ('ncert', 'practice', 'pyq', 'quiz', 'test', 'originals')),
  source_id uuid,
  book_id uuid references public.ncert_books (id) on delete cascade,
  page_number integer not null default 1,
  annotation_type text not null check (annotation_type in ('highlight', 'draw', 'note')),
  color text not null default '#FDE68A',
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_book_annotations_user on public.book_annotations (user_id, source_type, source_id);
create index if not exists idx_ncert_books_subject on public.ncert_books (subject_id, class_level);

-- Mentorship enrollments (ops tracking; access also via entitlements feature keys)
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

-- Platform settings for coin rates
insert into public.platform_settings (key, value) values
  ('silver_coins_per_lecture_hour', '10'::jsonb),
  ('gold_coins_per_question', '1'::jsonb)
on conflict (key) do nothing;

-- RLS
alter table public.coin_wallets enable row level security;
alter table public.coin_events enable row level security;
alter table public.study_sessions enable row level security;
alter table public.study_session_activities enable row level security;
alter table public.daily_todos enable row level security;
alter table public.daily_reflections enable row level security;
alter table public.ncert_books enable row level security;
alter table public.ncert_prehighlights enable row level security;
alter table public.book_annotations enable row level security;
alter table public.mentorship_enrollments enable row level security;

create policy coin_wallets_own on public.coin_wallets
  for select using (user_id = auth.uid() or public.is_admin());
create policy coin_events_own on public.coin_events
  for select using (user_id = auth.uid() or public.is_admin());

create policy study_sessions_own on public.study_sessions
  for all using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());
create policy study_activities_own on public.study_session_activities
  for all using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

create policy daily_todos_own on public.daily_todos
  for all using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());
create policy daily_reflections_own on public.daily_reflections
  for all using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

create policy ncert_books_read on public.ncert_books
  for select using (is_published or public.is_admin());
create policy ncert_books_admin on public.ncert_books
  for all using (public.is_admin()) with check (public.is_admin());
create policy ncert_prehighlights_read on public.ncert_prehighlights
  for select using (true);
create policy ncert_prehighlights_admin on public.ncert_prehighlights
  for all using (public.is_admin()) with check (public.is_admin());

create policy book_annotations_own on public.book_annotations
  for all using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

create policy mentorship_own on public.mentorship_enrollments
  for select using (user_id = auth.uid() or public.is_admin());
create policy mentorship_admin on public.mentorship_enrollments
  for all using (public.is_admin()) with check (public.is_admin());

grant select, insert, update, delete on all tables in schema public to anon, authenticated;
grant all on all tables in schema public to service_role;

-- Expand trial entitlements for new engagement features (safe re-run)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  trial_plan_id uuid;
  trial_days integer := coalesce((current_setting('app.trial_days', true))::integer, 7);
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    coalesce((new.raw_user_meta_data->>'role')::public.user_role, 'student')
  );

  select id into trial_plan_id from public.plans where type = 'trial' and is_active order by created_at limit 1;

  if trial_plan_id is not null then
    insert into public.subscriptions (user_id, plan_id, status, starts_at, ends_at)
    values (new.id, trial_plan_id, 'trial', now(), now() + make_interval(days => trial_days));

    insert into public.entitlements (user_id, resource_type, feature_key, source, valid_until)
    values
      (new.id, 'feature', 'practice', 'trial', now() + make_interval(days => trial_days)),
      (new.id, 'feature', 'pyq', 'trial', now() + make_interval(days => trial_days)),
      (new.id, 'feature', 'premium', 'trial', now() + make_interval(days => trial_days)),
      (new.id, 'feature', 'ai_tutor', 'trial', now() + make_interval(days => trial_days)),
      (new.id, 'feature', 'timer', 'trial', now() + make_interval(days => trial_days)),
      (new.id, 'feature', 'coins', 'trial', now() + make_interval(days => trial_days)),
      (new.id, 'feature', 'todo', 'trial', now() + make_interval(days => trial_days)),
      (new.id, 'feature', 'ncert', 'trial', now() + make_interval(days => trial_days));

    insert into public.coin_wallets (user_id) values (new.id)
    on conflict (user_id) do nothing;
  end if;

  return new;
end;
$$;
