import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import {
  awardXp,
  bumpConsistencyDay,
  evaluateProperCompletion,
} from "@/lib/product";
import { awardGoldForQuestion, logStudyActivity } from "@/lib/engagement";
import { ApiError } from "@/lib/types";

const schema = z.object({
  question_id: z.string().uuid(),
  selected_answer: z.string().min(1).max(500),
  source: z.enum(["practice", "pyq", "quiz", "module", "test", "custom"]),
  source_id: z.string().uuid().optional().nullable(),
  time_spent_ms: z.number().int().nonnegative(),
  solution_viewed_ms: z.number().int().nonnegative().default(0),
});

export async function POST(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    const body = schema.parse(await req.json());

    const { data: question, error } = await supabase
      .from("questions")
      .select("id, correct_answer, practice_tier, subject_id, chapter_id, class_level")
      .eq("id", body.question_id)
      .single();
    if (error || !question) throw new ApiError(404, "question_not_found", "Question not found");

    const isCorrect =
      String(body.selected_answer).trim().toLowerCase() ===
      String(question.correct_answer).trim().toLowerCase();

    const properlyCompleted = await evaluateProperCompletion({
      practiceTier: question.practice_tier,
      timeSpentMs: body.time_spent_ms,
      isCorrect,
      solutionViewedMs: body.solution_viewed_ms,
      selectedAnswer: body.selected_answer,
    });

    const { data: row, error: insErr } = await supabase
      .from("question_attempts")
      .insert({
        user_id: profile.id,
        question_id: body.question_id,
        source: body.source,
        source_id: body.source_id ?? null,
        selected_answer: body.selected_answer,
        is_correct: isCorrect,
        time_spent_ms: body.time_spent_ms,
        solution_viewed_ms: body.solution_viewed_ms,
        properly_completed: properlyCompleted,
        answered_at: new Date().toISOString(),
      })
      .select("*")
      .single();
    if (insErr) throw insErr;

    // Doc §08: 1 gold coin for every question solved
    const wallet = await awardGoldForQuestion(profile.id, {
      source: body.source,
      sourceId: body.source_id ?? body.question_id,
      meta: { question_id: question.id, is_correct: isCorrect },
    });

    await logStudyActivity(supabase, {
      userId: profile.id,
      subjectId: question.subject_id,
      activityType: body.source === "pyq" ? "pyq" : body.source === "quiz" ? "quiz" : "practice",
      label: `${body.source} question`,
      questionsSolved: 1,
      durationSec: Math.round(body.time_spent_ms / 1000),
      meta: { question_id: question.id },
    }).catch(() => null);

    if (properlyCompleted) {
      await awardXp(supabase, {
        userId: profile.id,
        points: isCorrect ? 10 : 4,
        reason: isCorrect ? "proper_correct" : "proper_attempt",
        subjectId: question.subject_id,
        classLevel: question.class_level,
        meta: { question_id: question.id, source: body.source },
      });
      await bumpConsistencyDay(profile.id, true);
    }

    if (question.chapter_id) {
      const { data: existing } = await supabase
        .from("progress")
        .select("*")
        .eq("user_id", profile.id)
        .eq("chapter_id", question.chapter_id)
        .maybeSingle();
      if (existing) {
        await supabase
          .from("progress")
          .update({
            questions_attempted: existing.questions_attempted + 1,
            practice_status: "in_progress",
            last_activity_at: new Date().toISOString(),
          })
          .eq("id", existing.id);
      } else {
        await supabase.from("progress").insert({
          user_id: profile.id,
          chapter_id: question.chapter_id,
          questions_attempted: 1,
          practice_status: "in_progress",
        });
      }
    }

    return json({
      attempt: row,
      is_correct: isCorrect,
      properly_completed: properlyCompleted,
      coins: {
        gold_coins: wallet?.gold_coins,
        silver_coins: wallet?.silver_coins,
      },
      explanation: isCorrect ? null : undefined,
    });
  } catch (err) {
    return handleError(err);
  }
}
