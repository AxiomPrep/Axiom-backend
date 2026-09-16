import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { handleError, json } from "@/lib/http";
import { ApiError } from "@/lib/types";

type Ctx = { params: Promise<{ attemptId: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  try {
    await requireRole(["admin"]);
    const { attemptId } = await ctx.params;
    const admin = createAdminClient();

    const { data: attempt, error } = await admin
      .from("attempts")
      .select("*, tests(title, type), profiles(full_name, email)")
      .eq("id", attemptId)
      .single();
    if (error || !attempt) throw new ApiError(404, "attempt_not_found", "Attempt not found");

    const { data: session } = await admin
      .from("proctoring_sessions")
      .select("*")
      .eq("attempt_id", attemptId)
      .maybeSingle();

    const sessionId = session?.id;
    const [{ data: events }, { data: snapshots }] = await Promise.all([
      sessionId
        ? admin
            .from("proctoring_events")
            .select("*")
            .eq("session_id", sessionId)
            .order("created_at", { ascending: true })
        : Promise.resolve({ data: [] }),
      sessionId
        ? admin
            .from("proctoring_snapshots")
            .select("*")
            .eq("session_id", sessionId)
            .order("captured_at", { ascending: true })
        : Promise.resolve({ data: [] }),
    ]);

    return json({
      attempt,
      session: session ?? null,
      events: events ?? [],
      snapshots: snapshots ?? [],
    });
  } catch (err) {
    return handleError(err);
  }
}
