import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { violationLimit } from "@/lib/proctoring";
import { ApiError } from "@/lib/types";

type Ctx = { params: Promise<{ attemptId: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { attemptId } = await ctx.params;
    const { supabase, profile } = await requireProfile();

    const { data: attempt, error } = await supabase
      .from("attempts")
      .select("id, proctoring_status")
      .eq("id", attemptId)
      .eq("user_id", profile.id)
      .single();
    if (error || !attempt) throw new ApiError(404, "attempt_not_found", "Attempt not found");

    const { data: session, error: sessionError } = await supabase
      .from("proctoring_sessions")
      .select("*")
      .eq("attempt_id", attemptId)
      .maybeSingle();
    if (sessionError) throw sessionError;
    if (!session) {
      return json({ proctoring_required: false, session: null });
    }

    const { data: recentEvents } = await supabase
      .from("proctoring_events")
      .select("event_type, payload, created_at")
      .eq("session_id", session.id)
      .order("created_at", { ascending: false })
      .limit(10);

    return json({
      proctoring_required: true,
      session,
      violation_limit: violationLimit(),
      proctoring_status: attempt.proctoring_status,
      recent_events: recentEvents ?? [],
    });
  } catch (err) {
    return handleError(err);
  }
}
