-- Seed MVP data (run after migrations with service role / SQL editor)
insert into public.plans (name, type, price_paise, duration_days, features) values
  ('Free Trial', 'trial', 0, 7, '{"practice":true,"pyq":true,"premium_preview":true,"ai_tutor":true}'::jsonb),
  ('Axiom Batch Pro', 'one_time', 299900, 365, '{"practice":true,"pyq":true,"premium":true,"all_content":true,"ai_tutor":true}'::jsonb),
  ('Axiom Monthly', 'subscription', 99900, 30, '{"practice":true,"pyq":true,"premium":true,"ai_tutor":true}'::jsonb);

insert into public.subjects (name, slug) values
  ('Physics', 'physics'),
  ('Chemistry', 'chemistry'),
  ('Mathematics', 'mathematics'),
  ('Biology', 'biology');

insert into public.chapters (subject_id, title, sort_order)
select s.id, c.title, c.sort_order
from public.subjects s
join (
  values
    ('physics', 'Kinematics', 1),
    ('physics', 'Laws of Motion', 2),
    ('physics', 'Thermodynamics', 3),
    ('chemistry', 'Atomic Structure', 1),
    ('chemistry', 'Chemical Bonding', 2),
    ('mathematics', 'Quadratic Equations', 1),
    ('mathematics', 'Calculus Basics', 2),
    ('biology', 'Cell Structure', 1)
) as c(slug, title, sort_order) on s.slug = c.slug;
