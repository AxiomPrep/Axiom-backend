import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { ApiError } from "@/lib/types";

type Ctx = { params: Promise<{ id: string; chapterId: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { id, chapterId } = await ctx.params;
    const { supabase } = await requireProfile();

    const { data: contents, error } = await supabase
      .from("contents")
      .select(
        "id, title, description, type, module, timeline, duration_sec, storage_path, external_url, resource_storage_path, sort_order, is_free_preview"
      )
      .eq("teacher_id", id)
      .eq("chapter_id", chapterId)
      .eq("is_published", true)
      .order("sort_order");
    if (error) throw error;

    const grouped: Record<string, typeof contents> = {};
    for (const c of contents ?? []) {
      const key = c.module || c.type;
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(c);
    }

    return json({ teacher_id: id, chapter_id: chapterId, modules: grouped, items: contents ?? [] });
  } catch (err) {
    return handleError(err);
  }
}
