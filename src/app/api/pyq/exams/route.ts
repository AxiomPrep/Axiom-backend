import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { assertFeature } from "@/lib/entitlements";
import { handleError, json } from "@/lib/http";
import { createEphemeralTest, pickQuestions } from "@/lib/tests-builder";
import { ApiError } from "@/lib/types";

const startSchema = z.object({
  chapter_id: z.string().uuid(),
  exam: z.enum(["jee_main", "neet", "jee_adv"]),
  limit: z.number().int().min(5).max(50).default(20),
});

export async function GET(req: Request) {
  try {
    const { supabase } = await requireProfile();
    const chapterId = new URL(req.url).searchParams.get("chapter_id");
    if (!chapterId) throw new ApiError(400, "chapter_required", "chapter_id required");

    const rich = await supabase
      .from("chapters")
      .select("id, title, subject_id, class_level, chapter_exam_stats(*)")
      .eq("id", chapterId)
      .single();
    const basic = rich.error
      ? await supabase.from("chapters").select("id, title, subject_id").eq("id", chapterId).single()
      : rich;
    if (basic.error || !basic.data) throw new ApiError(404, "chapter_not_found", "Chapter not found");
    const chapter = basic.data as {
      id: string;
      title: string;
      subject_id: string;
      class_level?: string;
      chapter_exam_stats?: unknown;
    };

    const stats = Array.isArray(chapter.chapter_exam_stats)
      ? chapter.chapter_exam_stats[0]
      : chapter.chapter_exam_stats;

    const exams = [];
    for (const exam of [
      { key: "jee_main", label: "JEE Mains PYQs", years: "2019–2026" },
      { key: "neet", label: "NEET PYQs", years: "2019–2026" },
      { key: "jee_adv", label: "JEE Advanced PYQs", years: "2015–2026" },
    ] as const) {
      const { count } = await supabase
        .from("questions")
        .select("id", { count: "exact", head: true })
        .eq("chapter_id", chapterId)
        .eq("exam", exam.key);
      exams.push({
        exam: exam.key,
        label: exam.label,
        years: exam.years,
        question_count: count ?? 0,
        reported_count:
          exam.key === "jee_main"
            ? stats?.jee_mains_count
            : exam.key === "neet"
              ? stats?.neet_count
              : stats?.jee_adv_count,
      });
    }

    return json({ chapter: { id: chapter.id, title: chapter.title }, exams });
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    await assertFeature(supabase, profile.id, "pyq");
    const body = startSchema.parse(await req.json());

    const { data: chapter, error } = await supabase
      .from("chapters")
      .select("id, title, subject_id")
      .eq("id", body.chapter_id)
      .single();
    if (error || !chapter) throw new ApiError(404, "chapter_not_found", "Chapter not found");

    const questionIds = await pickQuestions({
      chapterId: body.chapter_id,
      exam: body.exam,
      limit: body.limit,
    });

    const test = await createEphemeralTest({
      title: `${chapter.title} · ${body.exam} PYQs`,
      type: "pyq",
      subjectId: chapter.subject_id,
      chapterId: chapter.id,
      classLevel: null,
      examPattern:
        body.exam === "jee_main"
          ? "jee_mains"
          : body.exam === "jee_adv"
            ? "jee_advanced"
            : "neet_ug",
      questionIds,
    });

    const deadline = new Date(Date.now() + test.duration_sec * 1000);
    const { data: attempt, error: aErr } = await supabase
      .from("attempts")
      .insert({
        test_id: test.id,
        user_id: profile.id,
        status: "in_progress",
        server_deadline: deadline.toISOString(),
      })
      .select("*")
      .single();
    if (aErr) throw aErr;

    const { data: questions } = await supabase
      .from("questions")
      .select("id, subject_id, chapter_id, type, stem, options, difficulty, year, exam")
      .in("id", questionIds);

    const { data: existing } = await supabase
      .from("progress")
      .select("id")
      .eq("user_id", profile.id)
      .eq("chapter_id", chapter.id)
      .maybeSingle();
    if (existing) {
      await supabase
        .from("progress")
        .update({ last_activity_at: new Date().toISOString() })
        .eq("id", existing.id);
    } else {
      await supabase.from("progress").insert({
        user_id: profile.id,
        chapter_id: chapter.id,
      });
    }

    return json({ attempt, test, questions: questions ?? [], server_deadline: attempt.server_deadline });
  } catch (err) {
    return handleError(err);
  }
}
