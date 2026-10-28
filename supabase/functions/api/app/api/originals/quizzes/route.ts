import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { assertFeature } from "@/lib/entitlements";
import { handleError, json } from "@/lib/http";
import { createEphemeralTest, pickQuestions } from "@/lib/tests-builder";
import { ApiError } from "@/lib/types";

const QUIZ_TIERS = [
  { key: "s1", name: "S1 — Easy Level", purpose: "Foundational JEE Mains/NEET", default_limit: 25 },
  { key: "s2", name: "S2 — Tough Level", purpose: "Challenging Mains & toughest NEET", default_limit: 25 },
  { key: "d1", name: "D1 — Advanced Easy", purpose: "Entry-level JEE Advanced", default_limit: 25 },
  { key: "d2", name: "D2 — Advanced Tough", purpose: "Hardest JEE Advanced tier", default_limit: 25 },
] as const;

export async function GET(req: Request) {
  try {
    const { supabase } = await requireProfile();
    const chapterId = new URL(req.url).searchParams.get("chapter_id");
    if (!chapterId) throw new ApiError(400, "chapter_required", "chapter_id required");

    const { data: named } = await supabase
      .from("tests")
      .select("id, title, question_ids, duration_sec")
      .eq("is_published", true)
      .order("title");

    const tiers = QUIZ_TIERS.map((t) => ({ ...t, available_tests: 0 }));

    return json({
      chapter_id: chapterId,
      tiers,
      named_quizzes: (named ?? []).map((t) => ({
        id: t.id,
        title: t.title,
        quiz_tier: null,
        question_count: (t.question_ids || []).length,
        duration_sec: t.duration_sec,
      })),
      community_banner: {
        title: "Join the Axiom Community",
        href: "/api/community/discord",
      },
    });
  } catch (err) {
    return handleError(err);
  }
}

const startSchema = z.object({
  chapter_id: z.string().uuid(),
  quiz_tier: z.enum(["s1", "s2", "d1", "d2"]),
  limit: z.number().int().min(5).max(50).default(25),
});

export async function POST(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    await assertFeature(supabase, profile.id, "practice");
    const body = startSchema.parse(await req.json());

    const { data: chapter, error } = await supabase
      .from("chapters")
      .select("id, title, subject_id")
      .eq("id", body.chapter_id)
      .single();
    if (error || !chapter) throw new ApiError(404, "chapter_not_found", "Chapter not found");

    const tierToPractice: Record<string, string> = {
      s1: "board_level",
      s2: "mains_neet_tough",
      d1: "boards_to_mains",
      d2: "advanced_olympiad",
    };

    const questionIds = await pickQuestions({
      chapterId: body.chapter_id,
      practiceTier: tierToPractice[body.quiz_tier],
      limit: body.limit,
    });

    const test = await createEphemeralTest({
      title: `${chapter.title} · ${body.quiz_tier.toUpperCase()} Quiz`,
      type: "practice",
      subjectId: chapter.subject_id,
      chapterId: chapter.id,
      classLevel: null,
      quizTier: body.quiz_tier,
      questionIds,
      isNamedQuiz: false,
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
      .select("id, stem, options, difficulty, type, exam, year")
      .in("id", questionIds);

    return json({ attempt, test, questions: questions ?? [] });
  } catch (err) {
    return handleError(err);
  }
}
