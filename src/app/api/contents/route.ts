import { requireProfile } from "@/lib/auth";
import { userHasBatchAccess, userHasFeature } from "@/lib/entitlements";
import { handleError, json } from "@/lib/http";

export async function GET(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    const { searchParams } = new URL(req.url);
    const batchId = searchParams.get("batch_id");
    const type = searchParams.get("type");
    const teacherId = searchParams.get("teacher_id");

    let q = supabase
      .from("contents")
      .select("*")
      .eq("is_published", true)
      .order("sort_order");

    if (batchId) q = q.eq("batch_id", batchId);
    if (type) q = q.eq("type", type);
    if (teacherId) q = q.eq("teacher_id", teacherId);

    const { data, error } = await q;
    if (error) throw error;

    const premium = await userHasFeature(supabase, profile.id, "premium");
    const items = [];
    for (const c of data ?? []) {
      let allowed = c.is_free_preview || premium;
      if (!allowed && c.batch_id) {
        allowed = await userHasBatchAccess(supabase, profile.id, c.batch_id);
      }
      items.push({
        id: c.id,
        title: c.title,
        type: c.type,
        description: c.description,
        duration_sec: c.duration_sec,
        is_free_preview: c.is_free_preview,
        batch_id: c.batch_id,
        teacher_id: c.teacher_id,
        locked: !allowed,
      });
    }

    return json({ contents: items });
  } catch (err) {
    return handleError(err);
  }
}
