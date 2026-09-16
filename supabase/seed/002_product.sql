-- Product seed: class-wise chapters, exam stats, sequences, sample tools/FSTs
-- Safe to re-run for chapters that already exist (updates class_level where null)

update public.subjects set
  chapter_count_estimate = case slug
    when 'physics' then 29
    when 'chemistry' then 30
    when 'mathematics' then 29
    when 'biology' then 38
    else chapter_count_estimate end,
  question_count_estimate = case slug
    when 'physics' then 2470
    when 'chemistry' then 2240
    when 'mathematics' then 2310
    when 'biology' then 2680
    else question_count_estimate end,
  blurb = case slug
    when 'physics' then 'Mechanics to Modern Physics'
    when 'chemistry' then 'Physical, Organic & Inorganic'
    when 'mathematics' then 'Algebra to Calculus'
    when 'biology' then 'Botany & Zoology'
    else blurb end;

-- Expand Physics Class 11 chapters
insert into public.chapters (subject_id, title, sort_order, class_level, unit_name, question_count_estimate)
select s.id, v.title, v.sort_order, '11'::public.class_level, v.unit_name, v.qcount
from public.subjects s
join (values
  ('Physical World', 1, 'Basics', 20),
  ('Units and Measurements', 2, 'Basics', 40),
  ('Motion in a Straight Line', 3, 'Kinematics', 80),
  ('Motion in a Plane', 4, 'Kinematics', 90),
  ('Laws of Motion', 5, 'Mechanics', 120),
  ('Work Energy and Power', 6, 'Mechanics', 100),
  ('System of Particles and Rotational Motion', 7, 'Mechanics', 110),
  ('Gravitation', 8, 'Mechanics', 70),
  ('Mechanical Properties of Solids', 9, 'Properties', 40),
  ('Mechanical Properties of Fluids', 10, 'Properties', 45),
  ('Thermal Properties of Matter', 11, 'Heat', 50),
  ('Thermodynamics', 12, 'Heat', 85),
  ('Kinetic Theory', 13, 'Heat', 40),
  ('Oscillations', 14, 'Waves', 70),
  ('Waves', 15, 'Waves', 65)
) as v(title, sort_order, unit_name, qcount) on true
where s.slug = 'physics'
  and not exists (
    select 1 from public.chapters c where c.subject_id = s.id and c.title = v.title
  );

update public.chapters c
set class_level = '11'
from public.subjects s
where c.subject_id = s.id and s.slug = 'physics' and c.title in ('Kinematics', 'Laws of Motion', 'Thermodynamics')
  and c.class_level is null;

update public.chapters c
set class_level = '11'
from public.subjects s
where c.subject_id = s.id and s.slug = 'chemistry' and c.class_level is null;

update public.chapters c
set class_level = '11'
from public.subjects s
where c.subject_id = s.id and s.slug = 'mathematics' and c.class_level is null;

update public.chapters c
set class_level = '11'
from public.subjects s
where c.subject_id = s.id and s.slug = 'biology' and c.class_level is null;

-- Exam stats for existing chapters (sample coaching-reported distribution)
insert into public.chapter_exam_stats (chapter_id, jee_mains_count, neet_count, jee_adv_count)
select c.id,
  case when c.title ilike '%law%' then 142 else 40 + (c.sort_order * 3) end,
  case when c.title ilike '%law%' then 98 else 30 + (c.sort_order * 2) end,
  case when c.title ilike '%law%' then 14 else 5 + c.sort_order end
from public.chapters c
on conflict (chapter_id) do update set
  jee_mains_count = excluded.jee_mains_count,
  neet_count = excluded.neet_count,
  jee_adv_count = excluded.jee_adv_count;

-- Prerequisites example: Rotational Motion needs earlier mechanics
insert into public.chapter_prerequisites (chapter_id, prerequisite_chapter_id, sort_order)
select target.id, pre.id, pre.sort_order
from public.chapters target
join public.subjects s on s.id = target.subject_id and s.slug = 'physics'
join public.chapters pre on pre.subject_id = s.id
  and pre.title in ('Motion in a Straight Line', 'Laws of Motion', 'Work Energy and Power')
where target.title = 'System of Particles and Rotational Motion'
on conflict do nothing;

-- Study sequences
insert into public.study_sequences (slug, title, goal_key, description, steps, sort_order)
values
(
  'air-under-1000',
  '99+ Percentile / Under 1000 AIR (Advanced)',
  'advanced',
  'Complete Tier 1–5, all quiz modules, recent PYQs, roadmap problems, 20+ Advanced FSTs.',
  '[
    {"step":1,"action":"Complete Practice Tiers 1-5 for every chapter"},
    {"step":2,"action":"Solve Quiz S1, S2, D1, D2"},
    {"step":3,"action":"Exhaust recent PYQs including subjective & multi-correct"},
    {"step":4,"action":"Solve hardest Roadmap problems"},
    {"step":5,"action":"Give 20+ Advanced full syllabus tests"}
  ]'::jsonb,
  1
),
(
  'mains-95',
  '95 Percentile (Mains)',
  'mains',
  'Complete Tier 1–3, S1 & S2 quizzes, focus JEE Mains PYQs and chapter-wise quizzes.',
  '[
    {"step":1,"action":"Complete Practice Tiers 1-3"},
    {"step":2,"action":"Solve Quiz S1 and S2"},
    {"step":3,"action":"Skim Tier 3 then move to Tier 4-5 selectively"},
    {"step":4,"action":"Focus on JEE Mains PYQs"},
    {"step":5,"action":"Take chapter-wise quiz tests"}
  ]'::jsonb,
  2
),
(
  'two-months-crunch',
  'Only 2 Months Left',
  'crunch',
  'One Shots + Formula Sheets + high-weightage PYQs + full syllabus mocks.',
  '[
    {"step":1,"action":"Watch One Shots only"},
    {"step":2,"action":"Read Formula Sheets"},
    {"step":3,"action":"Solve only high-weightage PYQs"},
    {"step":4,"action":"Give full syllabus mock tests"}
  ]'::jsonb,
  3
)
on conflict (slug) do nothing;

-- Sample important tools
insert into public.important_tools (kind, title, subject_id, is_published, sort_order)
select v.kind::public.tool_kind, v.title, s.id, true, v.sort_order
from public.subjects s
join (values
  ('physics', 'formula_sheet', 'Physics Formula Sheet', 1),
  ('physics', 'mindmap', 'Mechanics Mindmap', 2),
  ('chemistry', 'important_reactions', 'Named Reactions Sheet', 1),
  ('biology', 'biology_diagrams', 'Important Biology Diagrams', 1),
  ('mathematics', 'short_notes', 'Calculus Short Notes', 1)
) as v(slug, kind, title, sort_order) on s.slug = v.slug
where not exists (
  select 1 from public.important_tools t where t.title = v.title
);

-- Placeholder FST shells (question_ids empty until bank is filled — still listable)
insert into public.tests (
  title, type, duration_sec, negative_marking, marks_per_correct,
  question_ids, is_published, is_fst, exam_pattern, total_marks
)
select v.title, 'mock', v.duration, 1, 4, '{}', true, true, v.pattern::public.exam_pattern, v.marks
from (values
  ('Axiom FST-01 (JEE Mains)', 'jee_mains', 10800, 300),
  ('Axiom FST-02 (JEE Mains)', 'jee_mains', 10800, 300),
  ('Axiom FST-03 (JEE Advanced Paper 1)', 'jee_advanced', 10800, 180),
  ('Axiom FST-04 (NEET UG)', 'neet_ug', 10800, 720),
  ('Axiom FST-05 (JEE Mains)', 'jee_mains', 10800, 300),
  ('Axiom FST-06 (JEE Advanced Paper 2)', 'jee_advanced', 10800, 180)
) as v(title, pattern, duration, marks)
where not exists (select 1 from public.tests t where t.title = v.title);

-- Monthly plan price note for consistency rewards (₹199 / ₹299 tiers can be added later)
insert into public.plans (name, type, price_paise, duration_days, features)
select 'Axiom Core Monthly', 'subscription', 19900, 30,
  '{"practice":true,"pyq":true,"premium":true,"ai_tutor":true}'::jsonb
where not exists (select 1 from public.plans where name = 'Axiom Core Monthly');

insert into public.plans (name, type, price_paise, duration_days, features)
select 'Axiom Mentorship Monthly', 'subscription', 29900, 30,
  '{"practice":true,"pyq":true,"premium":true,"ai_tutor":true,"all_content":true}'::jsonb
where not exists (select 1 from public.plans where name = 'Axiom Mentorship Monthly');
