-- RLS policies
alter table public.profiles enable row level security;
alter table public.plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.subjects enable row level security;
alter table public.chapters enable row level security;
alter table public.teachers enable row level security;
alter table public.batches enable row level security;
alter table public.entitlements enable row level security;
alter table public.contents enable row level security;
alter table public.questions enable row level security;
alter table public.tests enable row level security;
alter table public.attempts enable row level security;
alter table public.attempt_answers enable row level security;
alter table public.progress enable row level security;
alter table public.notifications enable row level security;
alter table public.payment_orders enable row level security;

create or replace function public.current_role()
returns public.user_role
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select role from public.profiles where id = auth.uid()),
    'student'::public.user_role
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.current_role() = 'admin';
$$;

create or replace function public.is_teacher()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.current_role() in ('teacher', 'admin');
$$;

-- profiles
create policy profiles_select_own_or_admin on public.profiles
  for select using (id = auth.uid() or public.is_admin());
create policy profiles_select_teachers_public on public.profiles
  for select using (
    role in ('teacher', 'admin')
    or exists (select 1 from public.teachers t where t.id = profiles.id)
  );
create policy profiles_update_own on public.profiles
  for update using (id = auth.uid() or public.is_admin());
create policy profiles_admin_insert on public.profiles
  for insert with check (id = auth.uid() or public.is_admin());

-- plans (public read active)
create policy plans_read on public.plans
  for select using (is_active = true or public.is_admin());
create policy plans_admin_write on public.plans
  for all using (public.is_admin()) with check (public.is_admin());

-- subscriptions
create policy subscriptions_own on public.subscriptions
  for select using (user_id = auth.uid() or public.is_admin());
create policy subscriptions_admin_write on public.subscriptions
  for all using (public.is_admin()) with check (public.is_admin());

-- subjects / chapters public read
create policy subjects_read on public.subjects for select using (true);
create policy subjects_admin on public.subjects for all using (public.is_admin()) with check (public.is_admin());
create policy chapters_read on public.chapters for select using (true);
create policy chapters_admin on public.chapters for all using (public.is_admin()) with check (public.is_admin());

-- teachers
create policy teachers_read on public.teachers for select using (true);
create policy teachers_update_own on public.teachers
  for update using (id = auth.uid() or public.is_admin());
create policy teachers_admin_insert on public.teachers
  for insert with check (id = auth.uid() or public.is_admin());

-- batches
create policy batches_read_published on public.batches
  for select using (is_published = true or public.is_admin() or teacher_id = auth.uid());
create policy batches_admin_write on public.batches
  for all using (public.is_admin()) with check (public.is_admin());

-- entitlements
create policy entitlements_own on public.entitlements
  for select using (user_id = auth.uid() or public.is_admin());
create policy entitlements_admin_write on public.entitlements
  for all using (public.is_admin()) with check (public.is_admin());

-- contents: published free/preview readable; premium gated in app layer too
create policy contents_read on public.contents
  for select using (
    public.is_admin()
    or teacher_id = auth.uid()
    or (is_published = true and (
      is_free_preview = true
      or exists (
        select 1 from public.entitlements e
        where e.user_id = auth.uid()
          and e.valid_until >= now()
          and (
            (e.resource_type = 'content' and e.resource_id = contents.id)
            or (e.resource_type = 'batch' and e.resource_id = contents.batch_id)
            or (e.resource_type = 'feature' and e.feature_key in ('all_content', 'premium'))
          )
      )
    ))
  );
create policy contents_teacher_insert on public.contents
  for insert with check (teacher_id = auth.uid() or public.is_admin());
create policy contents_teacher_update on public.contents
  for update using (teacher_id = auth.uid() or public.is_admin());
create policy contents_teacher_delete on public.contents
  for delete using (teacher_id = auth.uid() or public.is_admin());

-- questions
create policy questions_read on public.questions
  for select using (
    public.is_admin()
    or is_premium = false
    or exists (
      select 1 from public.entitlements e
      where e.user_id = auth.uid()
        and e.valid_until >= now()
        and (
          (e.resource_type = 'feature' and e.feature_key in ('premium', 'pyq', 'practice'))
        )
    )
  );
create policy questions_admin on public.questions
  for all using (public.is_admin()) with check (public.is_admin());

-- tests
create policy tests_read on public.tests
  for select using (is_published = true or public.is_admin());
create policy tests_admin on public.tests
  for all using (public.is_admin()) with check (public.is_admin());

-- attempts
create policy attempts_own on public.attempts
  for select using (user_id = auth.uid() or public.is_admin());
create policy attempts_insert_own on public.attempts
  for insert with check (user_id = auth.uid());
create policy attempts_update_own on public.attempts
  for update using (user_id = auth.uid() or public.is_admin());

create policy attempt_answers_own on public.attempt_answers
  for select using (
    exists (select 1 from public.attempts a where a.id = attempt_id and (a.user_id = auth.uid() or public.is_admin()))
  );
create policy attempt_answers_write_own on public.attempt_answers
  for all using (
    exists (
      select 1 from public.attempts a
      where a.id = attempt_id and a.user_id = auth.uid() and a.status = 'in_progress'
    )
  ) with check (
    exists (
      select 1 from public.attempts a
      where a.id = attempt_id and a.user_id = auth.uid() and a.status = 'in_progress'
    )
  );

-- progress
create policy progress_own on public.progress
  for all using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

-- notifications
create policy notifications_own on public.notifications
  for select using (user_id = auth.uid() or public.is_admin());
create policy notifications_update_own on public.notifications
  for update using (user_id = auth.uid() or public.is_admin());

-- payment orders
create policy payment_orders_own on public.payment_orders
  for select using (user_id = auth.uid() or public.is_admin());
create policy payment_orders_insert_own on public.payment_orders
  for insert with check (user_id = auth.uid());
create policy payment_orders_admin_update on public.payment_orders
  for update using (public.is_admin());
