import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { getProctoringGuard } from "@/lib/proctoring";
import {
  awardXp,
  bumpConsistencyDay,
  evaluateProperCompletion,
} from "@/lib/product";
import { ApiError } from "@/lib/types";

const answerSchema = z.object({
  question_id: z.string().uuid(),
  selected_answer: z.string().min(1).max(500),
  time_spent_ms: z.number().int().nonnegative().optional(),
  solution_viewed_ms: z.number().int().nonnegative().optional(),
});

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, ctx: Ctx) {
  try {
    const { id: attemptId } = await ctx.params;
    const { supabase, profile } = await requireProfile();
    const body = answerSchema.parse(await req.json());

    const { data: attempt, error } = await supabase
      .from("attempts")
      .select("*")
      .eq("id", attemptId)
      .eq("user_id", profile.id)
      .single();
    if (error || !attempt) throw new ApiError(404, "attempt_not_found", "Attempt not found");
    if (attempt.status !== "in_progress") {
      throw new ApiError(400, "attempt_closed", "Attempt already submitted");
    }
    if (new Date(attempt.server_deadline).getTime() < Date.now()) {
      throw new ApiError(400, "time_over", "Server deadline passed");
    }

    const guard = await getProctoringGuard(supabase, attemptId);
    if (guard.locked) {
      throw new ApiError(
        403,
        "proctoring_locked",
        "Too many proctoring violations. Answering is locked for this attempt."
      );
    }

    const { data, error: upsertError } = await supabase
      .from("attempt_answers")
      .upsert(
        {
          attempt_id: attemptId,
          question_id: body.question_id,
          selected_answer: body.selected_answer,
          answered_at: new Date().toISOString(),
        },
        { onConflict: "attempt_id,question_id" }
      )
      .select("*")
      .single();
    if (upsertError) throw upsertError;

    // Track for Improvement Book + consistency when timing provided
    if (body.time_spent_ms !== undefined) {
      const { data: question } = await supabase
        .from("questions")
        .select("id, correct_answer, practice_tier, subject_id, class_level")
        .eq("id", body.question_id)
        .maybeSingle();
      if (question) {
        const isCorrect =
          String(body.selected_answer).trim().toLowerCase() ===
          String(question.correct_answer).trim().toLowerCase();
        const properlyCompleted = await evaluateProperCompletion({
          practiceTier: question.practice_tier,
          timeSpentMs: body.time_spent_ms,
          isCorrect,
          solutionViewedMs: body.solution_viewed_ms ?? 0,
          selectedAnswer: body.selected_answer,
        });
        await supabase.from("question_attempts").insert({
          user_id: profile.id,
          question_id: body.question_id,
          source: "test",
          source_id: attemptId,
          selected_answer: body.selected_answer,
          is_correct: isCorrect,
          time_spent_ms: body.time_spent_ms,
          solution_viewed_ms: body.solution_viewed_ms ?? 0,
          properly_completed: properlyCompleted,
          answered_at: new Date().toISOString(),
        });
        if (properlyCompleted) {
          await awardXp(supabase, {
            userId: profile.id,
            points: isCorrect ? 10 : 4,
            reason: isCorrect ? "proper_correct" : "proper_attempt",
            subjectId: question.subject_id,
            classLevel: question.class_level,
          });
          await bumpConsistencyDay(profile.id, true);
        }
      }
    }

    return json({
      answer: data,
      saved: true,
      proctoring: guard.required
        ? {
            warned: guard.warned,
            locked: guard.locked,
            violation_count: guard.violation_count,
            violation_limit: guard.violation_limit,
            warning_limit: guard.warning_limit,
          }
        : null,
    });
  } catch (err) {
    return handleError(err);
  }
}
