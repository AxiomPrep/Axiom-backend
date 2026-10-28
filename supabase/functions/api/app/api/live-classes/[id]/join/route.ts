import { requireProfile } from "@/lib/auth";
import { userHasBatchAccess, userHasFeature } from "@/lib/entitlements";
import { handleError, json } from "@/lib/http";
import { ApiError } from "@/lib/types";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const { supabase, profile } = await requireProfile();

    const { data: liveClass, error } = await supabase
      .from("live_classes")
      .select("*")
      .eq("id", id)
      .eq("is_published", true)
      .single();
    if (error || !liveClass) throw new ApiError(404, "not_found", "Live class not found");

    if (liveClass.status === "cancelled" || liveClass.status === "ended") {
      throw new ApiError(400, "class_closed", "This live class is not joinable");
    }

    let allowed = await userHasFeature(supabase, profile.id, "premium");
    if (!allowed && liveClass.batch_id) {
      allowed = await userHasBatchAccess(supabase, profile.id, liveClass.batch_id);
    }
    if (!allowed && profile.role !== "admin" && profile.role !== "teacher") {
      throw new ApiError(402, "payment_required", "Upgrade or buy batch to join live class");
    }

    if (!liveClass.meeting_url) {
      throw new ApiError(400, "no_meeting_url", "Meeting link not set yet");
    }

    await supabase.from("live_class_attendance").upsert(
      { live_class_id: id, user_id: profile.id },
      { onConflict: "live_class_id,user_id" }
    );

    if (liveClass.status === "scheduled") {
      await supabase.from("live_classes").update({ status: "live" }).eq("id", id);
    }

    return json({
      meeting_url: liveClass.meeting_url,
      live_class_id: id,
      starts_at: liveClass.starts_at,
      ends_at: liveClass.ends_at,
    });
  } catch (err) {
    return handleError(err);
  }
}
