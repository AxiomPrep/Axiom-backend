-- Axiom product layer: practice tiers, PYQ funnel, originals, leaderboards, consistency

-- ---------- curriculum enrichment ----------
do $$ begin
  create type public.class_level as enum ('11', '12');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.practice_tier as enum (
    'concept_builder',
    'board_level',
    'boards_to_mains',
    'mains_neet_tough',
    'advanced_olympiad'
  );
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.content_module as enum (
    'lectures',
    'problem_solving',
    'pyqs_solving',
    'one_shots',
    'revision',
    'notes_pdf',
    'important_pdfs'
  );
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.quiz_tier as enum ('s1', 's2', 'd1', 'd2');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.tool_kind as enum (
    'mindmap',
    'short_notes',
    'formula_sheet',
    'full_notes',
    'important_laws',
    'important_methods',
    'important_reactions',
    'roadmap_problems',
    'biology_diagrams'
  );
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.exam_pattern as enum ('jee_mains', 'jee_advanced', 'neet_ug');
exception when duplicate_object then null;
end $$;

alter table public.chapters
  add column if not exists class_level public.class_level,
  add column if not exists unit_name text,
  add column if not exists question_count_estimate integer not null default 0;

alter table public.subjects
  add column if not exists chapter_count_estimate integer not null default 0,
  add column if not exists question_count_estimate integer not null default 0,
  add column if not exists blurb text;

alter table public.questions
  add column if not exists class_level public.class_level,
  add column if not exists practice_tier public.practice_tier,
  add column if not exists format text not null default 'scq'
    check (format in ('scq', 'mcq', 'numerical'));

alter table public.contents
  add column if not exists module public.content_module,
  add column if not exists class_level public.class_level,
  add column if not exists timeline jsonb not null default '[]'::jsonb,
  add column if not exists resource_storage_path text;

alter table public.teachers
  add column if not exists years_experience integer,
  add column if not exists selections_count integer,
  add column if not exists subject_focus text;

alter table public.tests
  add column if not exists chapter_id uuid references public.chapters (id) on delete set null,
  add column if not exists class_level public.class_level,
  add column if not exists quiz_tier public.quiz_tier,
  add column if not exists exam_pattern public.exam_pattern,
  add column if not exists total_marks integer,
  add column if not exists is_fst boolean not null default false,
  add column if not exists is_named_quiz boolean not null default false;

alter table public.progress
  add column if not exists lectures_done integer not null default 0,
  add column if not exists lectures_total integer not null default 0,
  add column if not exists practice_status text not null default 'pending'
    check (practice_status in ('pending', 'in_progress', 'done')),
  add column if not exists pyq_status text not null default 'pending'
    check (pyq_status in ('pending', 'in_progress', 'done')),
  add column if not exists completion_pct numeric(5, 2) not null default 0;

create table if not exists public.chapter_exam_stats (
  chapter_id uuid primary key references public.chapters (id) on delete cascade,
  jee_mains_count integer not null default 0,
  neet_count integer not null default 0,
  jee_adv_count integer not null default 0,
  source_note text default 'coaching-reported 2019-2026 distribution',
  updated_at timestamptz not null default now()
);

create table if not exists public.top_modules (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects (id) on delete cascade,
  chapter_id uuid not null references public.chapters (id) on delete cascade,
  class_level public.class_level,
  title text not null,
  description text,
  content_id uuid references public.contents (id) on delete set null,
  test_id uuid references public.tests (id) on delete set null,
  sort_order integer not null default 0,
  is_published boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.important_tools (
  id uuid primary key default gen_random_uuid(),
  kind public.tool_kind not null,
  title text not null,
  subject_id uuid references public.subjects (id) on delete set null,
  chapter_id uuid references public.chapters (id) on delete set null,
  class_level public.class_level,
  storage_path text,
  external_url text,
  is_published boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.chapter_prerequisites (
  id uuid primary key default gen_random_uuid(),
  chapter_id uuid not null references public.chapters (id) on delete cascade,
  prerequisite_chapter_id uuid not null references public.chapters (id) on delete cascade,
  sort_order integer not null default 0,
  unique (chapter_id, prerequisite_chapter_id),
  check (chapter_id <> prerequisite_chapter_id)
);

create table if not exists public.study_sequences (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  goal_key text not null,
  description text,
  steps jsonb not null default '[]'::jsonb,
  is_published boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

-- Single-question practice / PYQ / quiz / module attempts (for Improvement Book + consistency)
create table if not exists public.question_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  question_id uuid not null references public.questions (id) on delete cascade,
  source text not null check (source in ('practice', 'pyq', 'quiz', 'module', 'test', 'custom')),
  source_id uuid,
  selected_answer text,
  is_correct boolean,
  time_spent_ms integer not null default 0,
  solution_viewed_ms integer not null default 0,
  properly_completed boolean not null default false,
  opened_at timestamptz not null default now(),
  answered_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_question_attempts_user on public.question_attempts (user_id, created_at desc);
create index if not exists idx_question_attempts_wrong on public.question_attempts (user_id) where is_correct = false;

create table if not exists public.xp_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  points integer not null check (points <> 0),
  reason text not null,
  subject_id uuid references public.subjects (id) on delete set null,
  class_level public.class_level,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_xp_events_user_created on public.xp_events (user_id, created_at desc);
create index if not exists idx_xp_events_created on public.xp_events (created_at desc);

create table if not exists public.leaderboard_friends (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  friend_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (owner_id, friend_id),
  check (owner_id <> friend_id)
);

create table if not exists public.consistency_days (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  properly_completed_count integer not null default 0,
  target integer not null default 5,
  target_met boolean not null default false,
  unique (user_id, day)
);

create table if not exists public.consistency_rewards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  month_key text not null,
  complete_days integer not null default 0,
  days_in_month integer not null,
  score numeric(6, 4) not null default 0,
  unlocked boolean not null default false,
  discount_pct integer not null default 40,
  applied boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, month_key)
);

create table if not exists public.platform_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

insert into public.platform_settings (key, value) values
  ('discord_invite_url', '"https://discord.gg/axiom"'::jsonb),
  ('consistency_daily_target', '5'::jsonb),
  ('consistency_min_days_ratio', '0.7'::jsonb),
  ('consistency_discount_pct', '40'::jsonb),
  ('min_time_ms_by_tier', '{"concept_builder":15000,"board_level":20000,"boards_to_mains":30000,"mains_neet_tough":45000,"advanced_olympiad":60000}'::jsonb),
  ('min_solution_view_ms', '8000'::jsonb)
on conflict (key) do nothing;

-- RLS
alter table public.chapter_exam_stats enable row level security;
alter table public.top_modules enable row level security;
alter table public.important_tools enable row level security;
alter table public.chapter_prerequisites enable row level security;
alter table public.study_sequences enable row level security;
alter table public.question_attempts enable row level security;
alter table public.xp_events enable row level security;
alter table public.leaderboard_friends enable row level security;
alter table public.consistency_days enable row level security;
alter table public.consistency_rewards enable row level security;
alter table public.platform_settings enable row level security;

create policy chapter_exam_stats_read on public.chapter_exam_stats for select using (true);
create policy top_modules_read on public.top_modules for select using (is_published or public.is_admin());
create policy important_tools_read on public.important_tools for select using (is_published or public.is_admin());
create policy chapter_prerequisites_read on public.chapter_prerequisites for select using (true);
create policy study_sequences_read on public.study_sequences for select using (is_published or public.is_admin());

create policy question_attempts_own on public.question_attempts
  for all using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

create policy xp_events_own on public.xp_events
  for select using (user_id = auth.uid() or public.is_admin());
create policy xp_events_insert_own on public.xp_events
  for insert with check (user_id = auth.uid() or public.is_admin());

create policy leaderboard_friends_own on public.leaderboard_friends
  for all using (owner_id = auth.uid() or public.is_admin())
  with check (owner_id = auth.uid() or public.is_admin());

create policy consistency_days_own on public.consistency_days
  for select using (user_id = auth.uid() or public.is_admin());
create policy consistency_rewards_own on public.consistency_rewards
  for select using (user_id = auth.uid() or public.is_admin());

create policy platform_settings_read on public.platform_settings for select using (true);
create policy platform_settings_admin on public.platform_settings
  for all using (public.is_admin()) with check (public.is_admin());

-- Admin write policies
create policy chapter_exam_stats_admin on public.chapter_exam_stats
  for all using (public.is_admin()) with check (public.is_admin());
create policy top_modules_admin on public.top_modules
  for all using (public.is_admin()) with check (public.is_admin());
create policy important_tools_admin on public.important_tools
  for all using (public.is_admin()) with check (public.is_admin());
create policy chapter_prerequisites_admin on public.chapter_prerequisites
  for all using (public.is_admin()) with check (public.is_admin());
create policy study_sequences_admin on public.study_sequences
  for all using (public.is_admin()) with check (public.is_admin());

grant select, insert, update, delete on all tables in schema public to anon, authenticated;
grant all on all tables in schema public to service_role;
