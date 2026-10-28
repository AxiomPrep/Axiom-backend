import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { violationLimit, warningLimit } from "@/lib/proctoring";
import { ApiError } from "@/lib/types";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { id: attemptId } = await ctx.params;
    const { supabase, profile } = await requireProfile();

    const { data: attempt, error } = await supabase
      .from("attempts")
      .select("*, tests(title, type, subject_id)")
      .eq("id", attemptId)
      .eq("user_id", profile.id)
      .single();
    if (error || !attempt) throw new ApiError(404, "not_found", "Attempt not found");
    if (attempt.status !== "submitted") {
      throw new ApiError(400, "not_submitted", "Submit attempt before viewing result");
    }

    const { data: answers } = await supabase
      .from("attempt_answers")
      .select(
        "question_id, selected_answer, is_correct, questions(id, stem, chapter_id, explanation, correct_answer, subject_id)"
      )
      .eq("attempt_id", attemptId);

    const byChapter: Record<string, { correct: number; wrong: number }> = {};
    for (const row of answers ?? []) {
      const chapterId = (row.questions as { chapter_id?: string } | null)?.chapter_id || "unknown";
      if (!byChapter[chapterId]) byChapter[chapterId] = { correct: 0, wrong: 0 };
      if (row.is_correct) byChapter[chapterId].correct += 1;
      else byChapter[chapterId].wrong += 1;
    }

    const { data: session } = await supabase
      .from("proctoring_sessions")
      .select("*")
      .eq("attempt_id", attemptId)
      .maybeSingle();

    let eventSummary: Record<string, number> | null = null;
    if (session) {
      const { data: events } = await supabase
        .from("proctoring_events")
        .select("event_type")
        .eq("session_id", session.id);
      eventSummary = {};
      for (const e of events ?? []) {
        eventSummary[e.event_type] = (eventSummary[e.event_type] || 0) + 1;
      }
    }

    return json({
      attempt,
      answers: answers ?? [],
      chapter_breakdown: byChapter,
      proctoring: session
        ? {
            status: attempt.proctoring_status,
            session_status: session.status,
            violation_count: session.violation_count,
            violation_limit: violationLimit(),
            warning_limit: warningLimit(),
            event_summary: eventSummary,
            started_at: session.started_at,
            ended_at: session.ended_at,
          }
        : null,
    });
  } catch (err) {
    return handleError(err);
  }
}
