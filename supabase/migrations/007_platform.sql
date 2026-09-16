-- Platform extras: live classes, notes-index job queue, proctoring helpers

create type public.live_class_status as enum ('scheduled', 'live', 'ended', 'cancelled');

create table public.live_classes (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  teacher_id uuid not null references public.teachers (id) on delete cascade,
  batch_id uuid references public.batches (id) on delete set null,
  subject_id uuid references public.subjects (id) on delete set null,
  chapter_id uuid references public.chapters (id) on delete set null,
  meeting_url text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status public.live_class_status not null default 'scheduled',
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create table public.live_class_attendance (
  id uuid primary key default gen_random_uuid(),
  live_class_id uuid not null references public.live_classes (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  unique (live_class_id, user_id)
);

create table public.rag_jobs (
  id uuid primary key default gen_random_uuid(),
  job_type text not null check (job_type in ('index_content', 'index_question', 'index_text', 'index_pdf')),
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  attempts integer not null default 0,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);

create index idx_live_classes_starts on public.live_classes (starts_at);
create index idx_live_classes_teacher on public.live_classes (teacher_id);
create index idx_live_class_attendance_user on public.live_class_attendance (user_id);
create index idx_rag_jobs_status on public.rag_jobs (status, created_at);
create index idx_rag_queries_user_day on public.rag_queries (user_id, created_at);

create trigger live_classes_updated before update on public.live_classes
  for each row execute function public.set_updated_at();
create trigger rag_jobs_updated before update on public.rag_jobs
  for each row execute function public.set_updated_at();

-- Expire subscriptions + entitlements past valid_until / ends_at
create or replace function public.expire_access()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  sub_count integer;
  ent_count integer;
begin
  update public.subscriptions
  set status = 'expired', updated_at = now()
  where status in ('trial', 'active')
    and ends_at < now();
  get diagnostics sub_count = row_count;

  delete from public.entitlements
  where valid_until < now();
  get diagnostics ent_count = row_count;

  return jsonb_build_object(
    'subscriptions_expired', sub_count,
    'entitlements_removed', ent_count
  );
end;
$$;

alter table public.live_classes enable row level security;
alter table public.live_class_attendance enable row level security;
alter table public.rag_jobs enable row level security;

create policy live_classes_read on public.live_classes
  for select using (
    public.is_admin()
    or teacher_id = auth.uid()
    or (is_published = true)
  );

create policy live_classes_teacher_write on public.live_classes
  for all using (public.is_admin() or teacher_id = auth.uid())
  with check (public.is_admin() or teacher_id = auth.uid());

create policy live_attendance_own on public.live_class_attendance
  for select using (user_id = auth.uid() or public.is_admin());

create policy live_attendance_insert_own on public.live_class_attendance
  for insert with check (user_id = auth.uid());

create policy rag_jobs_admin on public.rag_jobs
  for all using (public.is_admin()) with check (public.is_admin());
