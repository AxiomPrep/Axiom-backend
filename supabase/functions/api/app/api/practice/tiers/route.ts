import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { assertFeature } from "@/lib/entitlements";
import { handleError, json } from "@/lib/http";
import { TIER_META } from "@/lib/product";
import { createEphemeralTest, pickQuestions } from "@/lib/tests-builder";
import { ApiError } from "@/lib/types";

const startSchema = z.object({
  chapter_id: z.string().uuid(),
  tier: z.enum([
    "concept_builder",
    "board_level",
    "boards_to_mains",
    "mains_neet_tough",
    "advanced_olympiad",
  ]),
  limit: z.number().int().min(5).max(50).default(15),
});

export async function GET(req: Request) {
  try {
    const { supabase } = await requireProfile();
    const chapterId = new URL(req.url).searchParams.get("chapter_id");
    if (!chapterId) throw new ApiError(400, "chapter_required", "chapter_id required");

    const rich = await supabase
      .from("chapters")
      .select("id, title, subject_id, class_level")
      .eq("id", chapterId)
      .single();
    const chapterRes = rich.error
      ? await supabase.from("chapters").select("id, title, subject_id").eq("id", chapterId).single()
      : rich;
    if (chapterRes.error || !chapterRes.data) throw new ApiError(404, "chapter_not_found", "Chapter not found");
    const chapter = chapterRes.data;

    const tiers = [];
    for (const t of TIER_META) {
      const withTier = await supabase
        .from("questions")
        .select("id", { count: "exact", head: true })
        .eq("chapter_id", chapterId)
        .eq("practice_tier", t.key);
      const allQ = await supabase
        .from("questions")
        .select("id", { count: "exact", head: true })
        .eq("chapter_id", chapterId);
      const count =
        withTier.error ? allQ.count : withTier.count;
      tiers.push({ ...t, question_count: count ?? 0 });
    }

    return json({ chapter, tiers });
  } catch (err) {
    return handleError(err);
  }
}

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

    const questionIds = await pickQuestions({
      chapterId: body.chapter_id,
      practiceTier: body.tier,
      limit: body.limit,
    });

    const test = await createEphemeralTest({
      title: `${chapter.title} · ${body.tier}`,
      type: "practice",
      subjectId: chapter.subject_id,
      chapterId: chapter.id,
      classLevel: null,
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

    return json({
      attempt,
      test,
      questions: questions ?? [],
      server_deadline: attempt.server_deadline,
    });
  } catch (err) {
    return handleError(err);
  }
}
