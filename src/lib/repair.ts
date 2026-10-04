import { createAdminClient } from "@/lib/supabase/admin";
import { isSchemaError } from "@/lib/schema";

const SAMPLE_QUESTIONS = [
  {
    stem: "The SI unit of force is:",
    options: { A: "Joule", B: "Newton", C: "Watt", D: "Pascal" },
    correct_answer: "B",
    exam: "practice" as const,
  },
  {
    stem: "Newton's first law is also called the law of:",
    options: { A: "Inertia", B: "Momentum", C: "Energy", D: "Gravitation" },
    correct_answer: "A",
    exam: "practice" as const,
  },
  {
    stem: "Acceleration due to gravity on Earth is approximately:",
    options: { A: "8.8 m/s²", B: "9.8 m/s²", C: "10.8 m/s²", D: "11.8 m/s²" },
    correct_answer: "B",
    exam: "jee_main" as const,
    year: 2023,
  },
  {
    stem: "Which quantity is a vector?",
    options: { A: "Speed", B: "Distance", C: "Velocity", D: "Work" },
    correct_answer: "C",
    exam: "neet" as const,
    year: 2022,
  },
];

export async function repairCatalog() {
  const notes: string[] = [];
  const admin = createAdminClient();

  const schema = await admin.rpc("axiom_self_repair");
  if (schema.error) {
    notes.push(isSchemaError(schema.error) ? "schema_rpc_not_installed" : `schema_rpc:${schema.error.message}`);
  } else {
    notes.push("schema_rpc_ok");
  }

  const { data: subjects, error: subErr } = await admin.from("subjects").select("id, slug, name");
  if (subErr) {
    return { ok: false, notes: [...notes, `subjects:${subErr.message}`], counts: {} };
  }

  const { data: chapters, error: chErr } = await admin
    .from("chapters")
    .select("id, title, subject_id")
    .order("sort_order");
  if (chErr) {
    return { ok: false, notes: [...notes, `chapters:${chErr.message}`], counts: {} };
  }

  const { count: qCount } = await admin.from("questions").select("id", { count: "exact", head: true });
  if ((qCount ?? 0) === 0 && chapters?.length) {
    const rows = SAMPLE_QUESTIONS.map((q, i) => {
      const chapter = chapters[i % chapters.length];
      return {
        subject_id: chapter.subject_id,
        chapter_id: chapter.id,
        type: "mcq",
        stem: q.stem,
        options: q.options,
        correct_answer: q.correct_answer,
        difficulty: i % 2 === 0 ? "easy" : "medium",
        exam: q.exam,
        year: q.year ?? null,
        is_premium: false,
      };
    });
    const { error } = await admin.from("questions").insert(rows);
    notes.push(error ? `questions_insert:${error.message}` : `questions_inserted:${rows.length}`);
  } else {
    notes.push(`questions_ok:${qCount ?? 0}`);
  }

  const { count: testCount } = await admin.from("tests").select("id", { count: "exact", head: true });
  if ((testCount ?? 0) === 0) {
    const { data: qids } = await admin.from("questions").select("id").limit(10);
    const ids = (qids ?? []).map((q) => q.id);
    if (ids.length) {
      const physics = subjects?.find((s) => s.slug === "physics");
      const { error } = await admin.from("tests").insert({
        title: "Axiom Starter Mock",
        type: "mock",
        subject_id: physics?.id ?? null,
        duration_sec: 3600,
        question_ids: ids,
        is_published: true,
      });
      notes.push(error ? `test_insert:${error.message}` : "test_inserted");
    }
  } else {
    notes.push(`tests_ok:${testCount}`);
  }

  const { count: contentCount } = await admin.from("contents").select("id", { count: "exact", head: true });
  if ((contentCount ?? 0) === 0 && chapters?.[0]) {
    const { error } = await admin.from("contents").insert({
      chapter_id: chapters[0].id,
      type: "video",
      title: "Lec 1: Introduction",
      description: "Sample lecture — replace with your YouTube URL",
      external_url: "https://www.youtube.com/watch?v=kJQP7kiw5Fk",
      duration_sec: 600,
      is_free_preview: true,
      is_published: true,
      sort_order: 1,
    });
    notes.push(error ? `content_insert:${error.message}` : "content_inserted");
  } else {
    notes.push(`contents_ok:${contentCount ?? 0}`);
  }

  const mentorshipPlans: Array<Record<string, unknown>> = [
    {
      name: "IIT-JEE Mentorship Gold",
      slug: "jee-mentorship-gold",
      type: "one_time",
      price_paise: 39900,
      duration_days: 30,
      features: { platform: false, mentorship_a: true, track: "jee" },
      tagline: "IIT-JEE · GMC & NIT student mentors",
      includes_platform: false,
      mentorship_tier: "a",
      sort_order: 10,
      is_active: true,
    },
    {
      name: "IIT-JEE Mentorship Diamond",
      slug: "jee-mentorship-diamond",
      type: "one_time",
      price_paise: 79900,
      duration_days: 30,
      features: { platform: false, mentorship_b: true, track: "jee" },
      tagline: "IIT-JEE · AIIMS · IIT Delhi · IIT Bombay · ISI Kolkata",
      includes_platform: false,
      mentorship_tier: "b",
      sort_order: 11,
      is_active: true,
    },
    {
      name: "NEET Mentorship Gold",
      slug: "neet-mentorship-gold",
      type: "one_time",
      price_paise: 39900,
      duration_days: 30,
      features: { platform: false, mentorship_a: true, track: "neet" },
      tagline: "NEET · Brilliancy Mentors · Gold",
      includes_platform: false,
      mentorship_tier: "a",
      sort_order: 12,
      is_active: true,
    },
    {
      name: "NEET Mentorship Platinum",
      slug: "neet-mentorship-platinum",
      type: "one_time",
      price_paise: 84900,
      duration_days: 30,
      features: { platform: false, mentorship_b: true, track: "neet" },
      tagline: "NEET · Brilliancy Mentors · Platinum",
      includes_platform: false,
      mentorship_tier: "b",
      sort_order: 13,
      is_active: true,
    },
  ];

  for (const plan of mentorshipPlans) {
    const slug = String(plan.slug);
    const { data: existing } = await admin.from("plans").select("id").eq("slug", slug).maybeSingle();
    if (existing?.id) {
      const { error } = await admin.from("plans").update(plan).eq("id", existing.id);
      notes.push(error ? `plan_update_${slug}:${error.message}` : `plan_updated:${slug}`);
    } else {
      const { error } = await admin.from("plans").insert(plan);
      notes.push(error ? `plan_insert_${slug}:${error.message}` : `plan_inserted:${slug}`);
    }
  }

  await admin
    .from("plans")
    .update({ is_active: false })
    .in("slug", ["mentorship-a", "mentorship-b"]);

  const counts = {
    subjects: subjects?.length ?? 0,
    chapters: chapters?.length ?? 0,
    questions: (await admin.from("questions").select("id", { count: "exact", head: true })).count ?? 0,
    tests: (await admin.from("tests").select("id", { count: "exact", head: true })).count ?? 0,
    contents: (await admin.from("contents").select("id", { count: "exact", head: true })).count ?? 0,
    plans: (await admin.from("plans").select("id", { count: "exact", head: true })).count ?? 0,
  };

  return { ok: true, notes, counts };
}
