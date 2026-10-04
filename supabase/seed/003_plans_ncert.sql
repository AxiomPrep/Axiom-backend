-- Product pricing + NCERT shelf (run after 010_engagement.sql)

-- Deactivate old commercial plans (keep Free Trial + current mentorship catalog)
update public.plans
set is_active = false
where type <> 'trial'
  and coalesce(slug, '') not in (
    'axiom-complete',
    'jee-mentorship-gold',
    'jee-mentorship-diamond',
    'neet-mentorship-gold',
    'neet-mentorship-platinum',
    'complete-mentorship-a',
    'complete-mentorship-b'
  );

-- Upsert platform + mentorship plans used by checkout
insert into public.plans (
  name, slug, type, price_paise, duration_days, features, tagline,
  includes_platform, mentorship_tier, sort_order, is_active
) values
(
  'Axiom Complete',
  'axiom-complete',
  'subscription',
  39900,
  30,
  '{"platform":true,"all_features":true,"practice":true,"pyq":true,"premium":true,"ai_tutor":true,"all_content":true,"timer":true,"coins":true,"todo":true,"ncert":true}'::jsonb,
  'All-Feature Access · No Mentorship',
  true,
  'none',
  1,
  true
),
(
  'IIT-JEE Mentorship Gold',
  'jee-mentorship-gold',
  'one_time',
  39900,
  30,
  '{"platform":false,"mentorship_a":true,"track":"jee"}'::jsonb,
  'IIT-JEE · GMC & NIT student mentors',
  false,
  'a',
  10,
  true
),
(
  'IIT-JEE Mentorship Diamond',
  'jee-mentorship-diamond',
  'one_time',
  79900,
  30,
  '{"platform":false,"mentorship_b":true,"track":"jee"}'::jsonb,
  'IIT-JEE · AIIMS · IIT Delhi · IIT Bombay · ISI Kolkata',
  false,
  'b',
  11,
  true
),
(
  'NEET Mentorship Gold',
  'neet-mentorship-gold',
  'one_time',
  39900,
  30,
  '{"platform":false,"mentorship_a":true,"track":"neet"}'::jsonb,
  'NEET · Brilliancy Mentors · Gold',
  false,
  'a',
  12,
  true
),
(
  'NEET Mentorship Platinum',
  'neet-mentorship-platinum',
  'one_time',
  84900,
  30,
  '{"platform":false,"mentorship_b":true,"track":"neet"}'::jsonb,
  'NEET · Brilliancy Mentors · Platinum',
  false,
  'b',
  13,
  true
),
(
  'Complete + Mentorship A',
  'complete-mentorship-a',
  'subscription',
  49900,
  30,
  '{"platform":true,"all_features":true,"practice":true,"pyq":true,"premium":true,"ai_tutor":true,"all_content":true,"timer":true,"coins":true,"todo":true,"ncert":true,"mentorship_a":true}'::jsonb,
  'Combo · All 15 Features + Mentorship A',
  true,
  'a',
  4,
  false
),
(
  'Complete + Mentorship B',
  'complete-mentorship-b',
  'subscription',
  89900,
  30,
  '{"platform":true,"all_features":true,"practice":true,"pyq":true,"premium":true,"ai_tutor":true,"all_content":true,"timer":true,"coins":true,"todo":true,"ncert":true,"mentorship_b":true}'::jsonb,
  'Combo · All 15 Features + Mentorship B',
  true,
  'b',
  5,
  false
)
on conflict (slug) do update set
  name = excluded.name,
  type = excluded.type,
  price_paise = excluded.price_paise,
  duration_days = excluded.duration_days,
  features = excluded.features,
  tagline = excluded.tagline,
  includes_platform = excluded.includes_platform,
  mentorship_tier = excluded.mentorship_tier,
  sort_order = excluded.sort_order,
  is_active = excluded.is_active;

-- Keep trial active with platform preview
update public.plans
set
  slug = coalesce(slug, 'free-trial'),
  tagline = coalesce(tagline, '7-day free trial'),
  includes_platform = true,
  mentorship_tier = 'none',
  features = features || '{"platform":true,"timer":true,"coins":true,"todo":true,"ncert":true}'::jsonb,
  sort_order = 0,
  is_active = true
where type = 'trial';

-- NCERT shelf (covers; upload PDFs later via storage_path)
insert into public.ncert_books (subject_id, class_level, title, sort_order, is_published)
select s.id, v.class_level::public.class_level, v.title, v.sort_order, true
from public.subjects s
join (values
  ('physics', '11', 'NCERT Physics Class 11', 1),
  ('physics', '12', 'NCERT Physics Class 12', 2),
  ('chemistry', '11', 'NCERT Chemistry Class 11', 1),
  ('chemistry', '12', 'NCERT Chemistry Class 12', 2),
  ('mathematics', '11', 'NCERT Mathematics Class 11', 1),
  ('mathematics', '12', 'NCERT Mathematics Class 12', 2),
  ('biology', '11', 'NCERT Biology Class 11', 1),
  ('biology', '12', 'NCERT Biology Class 12', 2)
) as v(slug, class_level, title, sort_order) on s.slug = v.slug
where not exists (
  select 1 from public.ncert_books b
  where b.subject_id = s.id and b.title = v.title
);

-- Sample pre-highlights on first physics book
insert into public.ncert_prehighlights (book_id, page_number, color, note, rects)
select b.id, 1, '#FDE68A', 'Key definition — read carefully', '[{"x":0.1,"y":0.2,"w":0.8,"h":0.05}]'::jsonb
from public.ncert_books b
join public.subjects s on s.id = b.subject_id
where s.slug = 'physics' and b.class_level = '11'
  and not exists (select 1 from public.ncert_prehighlights p where p.book_id = b.id)
limit 1;
