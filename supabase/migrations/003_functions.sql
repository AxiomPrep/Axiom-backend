-- Auth hook: create profile + trial on signup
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
      (new.id, 'feature', 'ai_tutor', 'trial', now() + make_interval(days => trial_days));
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_updated before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger subscriptions_updated before update on public.subscriptions
  for each row execute function public.set_updated_at();
create trigger batches_updated before update on public.batches
  for each row execute function public.set_updated_at();
create trigger contents_updated before update on public.contents
  for each row execute function public.set_updated_at();
create trigger payment_orders_updated before update on public.payment_orders
  for each row execute function public.set_updated_at();

-- Entitlement helper
create or replace function public.has_feature(p_user uuid, p_feature text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.entitlements
    where user_id = p_user
      and resource_type = 'feature'
      and feature_key = p_feature
      and valid_until >= now()
  ) or public.is_admin();
$$;

create or replace function public.has_batch_access(p_user uuid, p_batch uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.entitlements
    where user_id = p_user
      and valid_until >= now()
      and (
        (resource_type = 'batch' and resource_id = p_batch)
        or (resource_type = 'feature' and feature_key in ('premium', 'all_content'))
      )
  ) or public.is_admin();
$$;

-- Score an attempt server-side
create or replace function public.submit_attempt(p_attempt_id uuid)
returns public.attempts
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.attempts;
  t public.tests;
  q record;
  ans text;
  correct_count integer := 0;
  wrong_count integer := 0;
  unanswered integer := 0;
  total integer := 0;
  score numeric(8, 2) := 0;
  max_score numeric(8, 2) := 0;
begin
  select * into a from public.attempts where id = p_attempt_id for update;
  if not found then
    raise exception 'attempt_not_found';
  end if;
  -- service_role has auth.uid() null; authenticated users must own the attempt
  if auth.uid() is not null and a.user_id <> auth.uid() and not public.is_admin() then
    raise exception 'forbidden';
  end if;
  if a.status = 'submitted' then
    return a;
  end if;
  if now() > a.server_deadline + interval '30 seconds' and not public.is_admin() then
    -- allow tiny grace; still close attempt
    null;
  end if;

  select * into t from public.tests where id = a.test_id;

  for q in
    select qq.* from public.questions qq
    where qq.id = any (t.question_ids)
  loop
    total := total + 1;
    max_score := max_score + t.marks_per_correct;
    select selected_answer into ans
      from public.attempt_answers
      where attempt_id = p_attempt_id and question_id = q.id;

    if ans is null or btrim(ans) = '' then
      unanswered := unanswered + 1;
      update public.attempt_answers
        set is_correct = false
        where attempt_id = p_attempt_id and question_id = q.id;
    elsif lower(btrim(ans)) = lower(btrim(q.correct_answer)) then
      correct_count := correct_count + 1;
      score := score + t.marks_per_correct;
      insert into public.attempt_answers (attempt_id, question_id, selected_answer, is_correct)
      values (p_attempt_id, q.id, ans, true)
      on conflict (attempt_id, question_id)
      do update set is_correct = true, selected_answer = excluded.selected_answer, answered_at = now();
    else
      wrong_count := wrong_count + 1;
      score := score - t.negative_marking;
      insert into public.attempt_answers (attempt_id, question_id, selected_answer, is_correct)
      values (p_attempt_id, q.id, ans, false)
      on conflict (attempt_id, question_id)
      do update set is_correct = false, selected_answer = excluded.selected_answer, answered_at = now();
    end if;
  end loop;

  if score < 0 then score := 0; end if;

  update public.attempts
  set status = 'submitted',
      submitted_at = now(),
      score = score,
      max_score = max_score,
      accuracy = case when total = 0 then 0 else round((correct_count::numeric / total::numeric) * 100, 2) end
  where id = p_attempt_id
  returning * into a;

  return a;
end;
$$;

grant execute on function public.submit_attempt(uuid) to authenticated;
grant execute on function public.has_feature(uuid, text) to authenticated;
grant execute on function public.has_batch_access(uuid, uuid) to authenticated;
