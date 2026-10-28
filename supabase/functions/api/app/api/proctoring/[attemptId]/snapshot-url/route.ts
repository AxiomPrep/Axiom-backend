import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { createProctoringSnapshotUrl } from "@/lib/proctoring";
import { ApiError } from "@/lib/types";

const schema = z.object({
  extension: z.enum(["jpg", "jpeg", "png", "webp"]).optional(),
});

type Ctx = { params: Promise<{ attemptId: string }> };

export async function POST(req: Request, ctx: Ctx) {
  try {
    const { attemptId } = await ctx.params;
    const { supabase, profile } = await requireProfile();
    const body = schema.parse(await req.json().catch(() => ({})));

    const { data: session, error } = await supabase
      .from("proctoring_sessions")
      .select("id, user_id, status")
      .eq("attempt_id", attemptId)
      .eq("user_id", profile.id)
      .single();
    if (error || !session) {
      throw new ApiError(404, "proctoring_session_not_found", "No proctoring session for this attempt");
    }
    if (session.status === "ended") {
      throw new ApiError(400, "proctoring_ended", "Proctoring session has ended");
    }

    const upload = await createProctoringSnapshotUrl(
      session.id,
      profile.id,
      body.extension ?? "jpg"
    );
    return json(upload);
  } catch (err) {
    return handleError(err);
  }
}
