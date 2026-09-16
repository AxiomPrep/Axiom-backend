import { requireProfile } from "@/lib/auth";
import { userHasBatchAccess } from "@/lib/entitlements";
import { handleError, json } from "@/lib/http";
import { ApiError } from "@/lib/types";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const { supabase, profile } = await requireProfile();
    const { data: batch, error } = await supabase
      .from("batches")
      .select("*")
      .eq("id", id)
      .single();
    if (error || !batch) throw new ApiError(404, "not_found", "Batch not found");

    const hasAccess = await userHasBatchAccess(supabase, profile.id, id);
    const { data: contents } = await supabase
      .from("contents")
      .select("id, title, type, is_free_preview, duration_sec, sort_order, is_published")
      .eq("batch_id", id)
      .eq("is_published", true)
      .order("sort_order");

    return json({
      batch,
      has_access: hasAccess,
      contents: (contents ?? []).map((c) => ({
        ...c,
        locked: !c.is_free_preview && !hasAccess,
      })),
    });
  } catch (err) {
    return handleError(err);
  }
}
