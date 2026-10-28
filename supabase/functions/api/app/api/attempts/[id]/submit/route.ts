import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { finalizeProctoringSession } from "@/lib/proctoring";
import { ApiError } from "@/lib/types";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(_req: Request, ctx: Ctx) {
  try {
    const { id: attemptId } = await ctx.params;
    const { supabase, profile } = await requireProfile();

    const { data: attempt, error } = await supabase
      .from("attempts")
      .select("*")
      .eq("id", attemptId)
      .eq("user_id", profile.id)
      .single();
    if (error || !attempt) throw new ApiError(404, "attempt_not_found", "Attempt not found");

    const proctoring = await finalizeProctoringSession(attemptId);

    const { data: scored, error: rpcError } = await supabase.rpc("submit_attempt", {
      p_attempt_id: attemptId,
    });
    if (rpcError) throw new ApiError(400, "submit_failed", rpcError.message);

    // chapter progress bump
    const { data: answers } = await supabase
      .from("attempt_answers")
      .select("question_id")
      .eq("attempt_id", attemptId);
    const qids = (answers ?? []).map((a) => a.question_id);
    if (qids.length) {
      const { data: qs } = await supabase
        .from("questions")
        .select("chapter_id")
        .in("id", qids);
      const chapterIds = [...new Set((qs ?? []).map((q) => q.chapter_id).filter(Boolean))];
      for (const chapterId of chapterIds) {
        const { data: existing } = await supabase
          .from("progress")
          .select("*")
          .eq("user_id", profile.id)
          .eq("chapter_id", chapterId as string)
          .maybeSingle();
        if (existing) {
          await supabase
            .from("progress")
            .update({
              questions_attempted: existing.questions_attempted + 1,
              last_activity_at: new Date().toISOString(),
            })
            .eq("id", existing.id);
        } else {
          await supabase.from("progress").insert({
            user_id: profile.id,
            chapter_id: chapterId as string,
            questions_attempted: 1,
          });
        }
      }
    }

    return json({ attempt: scored, proctoring });
  } catch (err) {
    return handleError(err);
  }
}
