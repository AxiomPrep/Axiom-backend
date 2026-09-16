-- Axiom MVP schema
create extension if not exists "pgcrypto";

create type public.user_role as enum ('student', 'teacher', 'admin');
create type public.exam_track as enum ('jee', 'neet', 'both');
create type public.plan_type as enum ('trial', 'one_time', 'subscription');
create type public.subscription_status as enum ('trial', 'active', 'expired', 'cancelled');
create type public.resource_type as enum ('batch', 'subject', 'content', 'feature');
create type public.entitlement_source as enum ('trial', 'purchase', 'admin_grant');
create type public.content_type as enum ('video', 'note_pdf', 'original');
create type public.question_type as enum ('mcq', 'numerical');
create type public.difficulty as enum ('easy', 'medium', 'hard');
create type public.exam_kind as enum ('jee_main', 'jee_adv', 'neet', 'practice');
create type public.test_type as enum ('practice', 'pyq', 'mock');
create type public.attempt_status as enum ('in_progress', 'submitted');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role public.user_role not null default 'student',
  full_name text,
  email text,
  phone text,
  exam_track public.exam_track not null default 'jee',
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.plans (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  type public.plan_type not null,
  price_paise integer not null default 0 check (price_paise >= 0),
  duration_days integer not null check (duration_days > 0),
  razorpay_plan_id text,
  features jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  plan_id uuid not null references public.plans (id),
  status public.subscription_status not null,
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  razorpay_payment_id text,
  razorpay_subscription_id text,
  razorpay_order_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  slug text not null unique,
  created_at timestamptz not null default now()
);

create table public.chapters (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects (id) on delete cascade,
  title text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.teachers (
  id uuid primary key references public.profiles (id) on delete cascade,
  bio text,
  subjects text[] not null default '{}',
  badge text,
  is_featured boolean not null default false,
  image_url text,
  created_at timestamptz not null default now()
);

create table public.batches (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  exam_track public.exam_track not null default 'jee',
  description text,
  price_paise integer not null default 0 check (price_paise >= 0),
  is_published boolean not null default false,
  cover_url text,
  teacher_id uuid references public.teachers (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  resource_type public.resource_type not null,
  resource_id uuid,
  feature_key text,
  source public.entitlement_source not null,
  valid_until timestamptz not null,
  created_at timestamptz not null default now(),
  check (
    (resource_type = 'feature' and feature_key is not null)
    or (resource_type <> 'feature' and resource_id is not null)
  )
);

create table public.contents (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid references public.batches (id) on delete set null,
  chapter_id uuid references public.chapters (id) on delete set null,
  teacher_id uuid references public.teachers (id) on delete set null,
  type public.content_type not null,
  title text not null,
  description text,
  storage_path text,
  external_url text,
  duration_sec integer,
  is_free_preview boolean not null default false,
  is_published boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.questions (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects (id) on delete cascade,
  chapter_id uuid references public.chapters (id) on delete set null,
  type public.question_type not null default 'mcq',
  stem text not null,
  options jsonb,
  correct_answer text not null,
  difficulty public.difficulty not null default 'medium',
  year integer,
  exam public.exam_kind not null default 'practice',
  explanation text,
  is_premium boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.tests (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  type public.test_type not null,
  subject_id uuid references public.subjects (id) on delete set null,
  duration_sec integer not null check (duration_sec > 0),
  negative_marking numeric(4, 2) not null default 0,
  marks_per_correct numeric(4, 2) not null default 4,
  question_ids uuid[] not null default '{}',
  is_published boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.attempts (
  id uuid primary key default gen_random_uuid(),
  test_id uuid not null references public.tests (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  status public.attempt_status not null default 'in_progress',
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  server_deadline timestamptz not null,
  score numeric(8, 2),
  max_score numeric(8, 2),
  accuracy numeric(5, 2),
  created_at timestamptz not null default now()
);

create table public.attempt_answers (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.attempts (id) on delete cascade,
  question_id uuid not null references public.questions (id) on delete cascade,
  selected_answer text,
  is_correct boolean,
  answered_at timestamptz not null default now(),
  unique (attempt_id, question_id)
);

create table public.progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  chapter_id uuid not null references public.chapters (id) on delete cascade,
  videos_watched integer not null default 0,
  notes_opened integer not null default 0,
  questions_attempted integer not null default 0,
  last_activity_at timestamptz not null default now(),
  unique (user_id, chapter_id)
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  body text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.payment_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  plan_id uuid references public.plans (id),
  batch_id uuid references public.batches (id),
  razorpay_order_id text not null unique,
  amount_paise integer not null,
  currency text not null default 'INR',
  status text not null default 'created',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_subscriptions_user on public.subscriptions (user_id);
create index idx_entitlements_user on public.entitlements (user_id);
create index idx_entitlements_valid on public.entitlements (valid_until);
create index idx_contents_batch on public.contents (batch_id);
create index idx_contents_teacher on public.contents (teacher_id);
create index idx_questions_subject on public.questions (subject_id);
create index idx_questions_year_exam on public.questions (year, exam);
create index idx_attempts_user on public.attempts (user_id);
create index idx_attempt_answers_attempt on public.attempt_answers (attempt_id);
create index idx_progress_user on public.progress (user_id);
create index idx_chapters_subject on public.chapters (subject_id);
