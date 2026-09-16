import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { assertFeature } from "@/lib/entitlements";
import { handleError, json } from "@/lib/http";
import { createEphemeralTest, pickQuestions } from "@/lib/tests-builder";
import { ApiError } from "@/lib/types";

const schema = z.object({
  chapter_id: z.string().uuid().optional(),
  subject_id: z.string().uuid().optional(),
  class_level: z.enum(["11", "12"]).optional(),
  total_questions: z.number().int().min(10).max(50),
  formats: z.array(z.enum(["scq", "mcq", "numerical"])).min(1).default(["scq", "mcq", "numerical"]),
  difficulty_split: z
    .object({
      easy: z.number().min(0).max(1).default(0.35),
      medium: z.number().min(0).max(1).default(0.4),
      hard: z.number().min(0).max(1).default(0.25),
    })
    .default({ easy: 0.35, medium: 0.4, hard: 0.25 }),
});

export async function POST(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    await assertFeature(supabase, profile.id, "practice");
    const body = schema.parse(await req.json());

    if (!body.chapter_id && !body.subject_id) {
      throw new ApiError(400, "scope_required", "chapter_id or subject_id required");
    }

    const split = body.difficulty_split;
    const sum = split.easy + split.medium + split.hard;
    const mix = {
      easy: split.easy / sum,
      medium: split.medium / sum,
      hard: split.hard / sum,
    };

    const questionIds = await pickQuestions({
      chapterId: body.chapter_id,
      subjectId: body.subject_id,
      classLevel: body.class_level,
      format: body.formats,
      limit: body.total_questions,
      difficultyMix: mix,
    });

    const test = await createEphemeralTest({
      title: "Custom Guidance Test",
      type: "practice",
      subjectId: body.subject_id,
      chapterId: body.chapter_id,
      classLevel: body.class_level,
      questionIds,
    });

    const deadline = new Date(Date.now() + test.duration_sec * 1000);
    const { data: attempt, error } = await supabase
      .from("attempts")
      .insert({
        test_id: test.id,
        user_id: profile.id,
        status: "in_progress",
        server_deadline: deadline.toISOString(),
      })
      .select("*")
      .single();
    if (error) throw error;

    const { data: questions } = await supabase
      .from("questions")
      .select("id, stem, options, difficulty, type, format, chapter_id, subject_id")
      .in("id", questionIds);

    return json({
      attempt,
      test,
      questions: questions ?? [],
      difficulty_split: {
        easy: `${Math.round(mix.easy * 100)}%`,
        medium: `${Math.round(mix.medium * 100)}%`,
        hard: `${Math.round(mix.hard * 100)}%`,
      },
    });
  } catch (err) {
    return handleError(err);
  }
}
