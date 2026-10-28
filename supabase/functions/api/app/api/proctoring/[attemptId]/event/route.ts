import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { finalizeProctoringSession, recordProctoringEvent } from "@/lib/proctoring";
import { ApiError } from "@/lib/types";
import { createAdminClient } from "@/lib/supabase/admin";

const eventSchema = z.object({
  event_type: z.enum([
    "face_detected",
    "face_missing",
    "tab_switch",
    "multiple_faces",
    "audio_detected",
    "snapshot_uploaded",
  ]),
  payload: z.record(z.unknown()).optional(),
});

type Ctx = { params: Promise<{ attemptId: string }> };

export async function POST(req: Request, ctx: Ctx) {
  try {
    const { attemptId } = await ctx.params;
    const { supabase, profile } = await requireProfile();
    const body = eventSchema.parse(await req.json());

    const { data: attempt, error } = await supabase
      .from("attempts")
      .select("id, status")
      .eq("id", attemptId)
      .eq("user_id", profile.id)
      .single();
    if (error || !attempt) throw new ApiError(404, "attempt_not_found", "Attempt not found");
    if (attempt.status !== "in_progress") {
      throw new ApiError(400, "attempt_closed", "Attempt already submitted");
    }

    const { data: session, error: sessionError } = await supabase
      .from("proctoring_sessions")
      .select("*")
      .eq("attempt_id", attemptId)
      .single();
    if (sessionError || !session) {
      throw new ApiError(404, "proctoring_session_not_found", "No proctoring session for this attempt");
    }

    const result = await recordProctoringEvent(
      supabase,
      session.id,
      body.event_type,
      body.payload ?? {}
    );

    if (body.event_type === "snapshot_uploaded" && typeof body.payload?.storage_path === "string") {
      await supabase.from("proctoring_snapshots").insert({
        session_id: session.id,
        storage_path: body.payload.storage_path,
      });
    }

    let autoSubmitted = false;
    if (result.auto_submit) {
      await finalizeProctoringSession(attemptId);
      const admin = createAdminClient();
      await admin.rpc("submit_attempt", { p_attempt_id: attemptId });
      autoSubmitted = true;
    }

    return json({ ...result, auto_submitted: autoSubmitted });
  } catch (err) {
    return handleError(err);
  }
}
