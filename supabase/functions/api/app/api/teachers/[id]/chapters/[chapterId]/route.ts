import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { createAdminClient } from "@/lib/supabase/admin";
import { facultySlug, isUuid, resolveTeacherId } from "@/lib/faculty";
import { ApiError } from "@/lib/types";

type Ctx = { params: Promise<{ id: string; chapterId: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  try {
    await requireProfile();
    const { id, chapterId } = await ctx.params;
    const teacherId = await resolveTeacherId(id);
    if (!teacherId) throw new ApiError(404, "not_found", "Teacher not found");
    const admin = createAdminClient();

    let resolvedChapter = chapterId;
    if (!isUuid(chapterId)) {
      const { data: chapters } = await admin.from("chapters").select("id, title");
      const hit = (chapters ?? []).find(
        (c) => facultySlug(c.title) === facultySlug(chapterId) || c.id === chapterId
      );
      if (hit) resolvedChapter = hit.id;
    }

    const { data: contents, error } = await admin
      .from("contents")
      .select(
        "id, title, description, type, module, timeline, duration_sec, external_url, sort_order, is_free_preview"
      )
      .eq("teacher_id", teacherId)
      .eq("chapter_id", resolvedChapter)
      .eq("is_published", true)
      .order("sort_order");
    if (error) throw error;

    const grouped: Record<string, typeof contents> = {};
    for (const c of contents ?? []) {
      const key = c.module || c.type;
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(c);
    }

    return json({
      teacher_id: teacherId,
      chapter_id: resolvedChapter,
      modules: grouped,
      items: contents ?? [],
    });
  } catch (err) {
    return handleError(err);
  }
}
