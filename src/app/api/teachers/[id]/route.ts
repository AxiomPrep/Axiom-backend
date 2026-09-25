import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { isSchemaError } from "@/lib/schema";
import { ApiError } from "@/lib/types";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const { supabase } = await requireProfile();

    const { data: teacher, error } = await supabase
      .from("teachers")
      .select("*")
      .eq("id", id)
      .single();
    if (error || !teacher) throw new ApiError(404, "not_found", "Teacher not found");

    const { data: profile } = await supabase
      .from("profiles")
      .select("full_name, email")
      .eq("id", id)
      .maybeSingle();

    let contentsQ = await supabase
      .from("contents")
      .select(
        "id, title, type, description, is_free_preview, is_published, sort_order, batch_id, chapter_id, module, class_level, created_at"
      )
      .eq("teacher_id", id)
      .eq("is_published", true)
      .order("sort_order");
    if (contentsQ.error && isSchemaError(contentsQ.error)) {
      contentsQ = await supabase
        .from("contents")
        .select("id, title, type, description, is_free_preview, is_published, sort_order, batch_id, chapter_id, created_at")
        .eq("teacher_id", id)
        .eq("is_published", true)
        .order("sort_order");
    }

    return json({
      teacher: { ...teacher, full_name: profile?.full_name, email: profile?.email },
      contents: contentsQ.data ?? [],
    });
  } catch (err) {
    return handleError(err);
  }
}
