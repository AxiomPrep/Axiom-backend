import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { assertFeature } from "@/lib/entitlements";
import { handleError, json } from "@/lib/http";
import { startProctoringSession, violationLimit } from "@/lib/proctoring";
import { ApiError } from "@/lib/types";

const startSchema = z.object({
  // optional override: custom question set for practice builder
  question_ids: z.array(z.string().uuid()).min(1).max(100).optional(),
});

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, ctx: Ctx) {
  try {
    const { id: testId } = await ctx.params;
    const { supabase, profile } = await requireProfile();
    const body = startSchema.parse(await req.json().catch(() => ({})));

    const { data: test, error } = await supabase
      .from("tests")
      .select("*")
      .eq("id", testId)
      .eq("is_published", true)
      .single();
    if (error || !test) throw new ApiError(404, "test_not_found", "Test not found");

    const feature =
      test.type === "pyq" ? "pyq" : test.type === "mock" ? "premium" : "practice";
    await assertFeature(supabase, profile.id, feature);

    const questionIds =
      body.question_ids && body.question_ids.length > 0
        ? body.question_ids
        : test.question_ids;

    if (!questionIds?.length) {
      throw new ApiError(400, "empty_test", "Test has no questions");
    }

    // For custom sets, create an ephemeral test snapshot by storing ids on attempt via dedicated field —
    // MVP: if custom ids provided, ensure they exist then use a shadow test row or keep using parent test.
    const deadline = new Date(Date.now() + test.duration_sec * 1000);

    const { data: attempt, error: attemptError } = await supabase
      .from("attempts")
      .insert({
        test_id: test.id,
        user_id: profile.id,
        status: "in_progress",
        server_deadline: deadline.toISOString(),
      })
      .select("*")
      .single();
    if (attemptError) throw attemptError;

    const { data: questions, error: qErr } = await supabase
      .from("questions")
      .select("id, subject_id, chapter_id, type, stem, options, difficulty, year, exam")
      .in("id", questionIds);
    if (qErr) throw qErr;

    let proctoring = null;
    if (test.type === "mock") {
      const session = await startProctoringSession(supabase, attempt.id, profile.id);
      proctoring = {
        required: true,
        session_id: session.id,
        violation_limit: violationLimit(),
      };
    }

    return json({
      attempt,
      server_deadline: attempt.server_deadline,
      questions: questions ?? [],
      marks_per_correct: test.marks_per_correct,
      negative_marking: test.negative_marking,
      duration_sec: test.duration_sec,
      proctoring,
    });
  } catch (err) {
    return handleError(err);
  }
}
