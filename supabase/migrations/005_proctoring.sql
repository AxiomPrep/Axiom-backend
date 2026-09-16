-- Webcam proctoring for mock exams

create type public.proctoring_event_type as enum (
  'session_start',
  'face_detected',
  'face_missing',
  'tab_switch',
  'multiple_faces',
  'audio_detected',
  'snapshot_uploaded',
  'session_end'
);

create type public.proctoring_session_status as enum ('active', 'flagged', 'cleared', 'ended');

create table public.proctoring_sessions (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null unique references public.attempts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  status public.proctoring_session_status not null default 'active',
  violation_count integer not null default 0 check (violation_count >= 0),
  started_at timestamptz not null default now(),
  ended_at timestamptz
);

create table public.proctoring_events (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.proctoring_sessions (id) on delete cascade,
  event_type public.proctoring_event_type not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.proctoring_snapshots (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.proctoring_sessions (id) on delete cascade,
  storage_path text not null,
  captured_at timestamptz not null default now()
);

alter table public.attempts
  add column proctoring_status text check (proctoring_status in ('clean', 'flagged'));

create index idx_proctoring_sessions_user on public.proctoring_sessions (user_id);
create index idx_proctoring_events_session on public.proctoring_events (session_id);
create index idx_proctoring_snapshots_session on public.proctoring_snapshots (session_id);

-- RLS
alter table public.proctoring_sessions enable row level security;
alter table public.proctoring_events enable row level security;
alter table public.proctoring_snapshots enable row level security;

create policy proctoring_sessions_own on public.proctoring_sessions
  for select using (user_id = auth.uid() or public.is_admin());

create policy proctoring_sessions_insert_own on public.proctoring_sessions
  for insert with check (user_id = auth.uid() or public.is_admin());

create policy proctoring_sessions_update_own on public.proctoring_sessions
  for update using (user_id = auth.uid() or public.is_admin());

create policy proctoring_events_own on public.proctoring_events
  for select using (
    exists (
      select 1 from public.proctoring_sessions s
      where s.id = session_id and (s.user_id = auth.uid() or public.is_admin())
    )
  );

create policy proctoring_events_insert_own on public.proctoring_events
  for insert with check (
    exists (
      select 1 from public.proctoring_sessions s
      where s.id = session_id and s.user_id = auth.uid()
    )
  );

create policy proctoring_snapshots_own on public.proctoring_snapshots
  for select using (
    exists (
      select 1 from public.proctoring_sessions s
      where s.id = session_id and (s.user_id = auth.uid() or public.is_admin())
    )
  );

create policy proctoring_snapshots_insert_own on public.proctoring_snapshots
  for insert with check (
    exists (
      select 1 from public.proctoring_sessions s
      where s.id = session_id and s.user_id = auth.uid()
    )
  );

-- Private bucket for proctoring frame snapshots
insert into storage.buckets (id, name, public)
values ('axiom-proctoring', 'axiom-proctoring', false)
on conflict (id) do nothing;
