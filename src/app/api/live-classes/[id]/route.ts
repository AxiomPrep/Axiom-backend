import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { ApiError } from "@/lib/types";

const patchSchema = z.object({
  title: z.string().min(2).optional(),
  description: z.string().optional().nullable(),
  meeting_url: z.string().url().optional().nullable(),
  starts_at: z.string().datetime().optional(),
  ends_at: z.string().datetime().optional(),
  status: z.enum(["scheduled", "live", "ended", "cancelled"]).optional(),
  is_published: z.boolean().optional(),
  batch_id: z.string().uuid().optional().nullable(),
  subject_id: z.string().uuid().optional().nullable(),
  chapter_id: z.string().uuid().optional().nullable(),
});

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const { supabase, profile } = await requireRole(["teacher", "admin"]);
    const body = patchSchema.parse(await req.json());

    let q = supabase.from("live_classes").update(body).eq("id", id);
    if (profile.role === "teacher") q = q.eq("teacher_id", profile.id);

    const { data, error } = await q.select("*").single();
    if (error || !data) throw new ApiError(404, "not_found", "Live class not found");
    return json({ live_class: data });
  } catch (err) {
    return handleError(err);
  }
}

export async function DELETE(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const { supabase, profile } = await requireRole(["teacher", "admin"]);

    let q = supabase.from("live_classes").delete().eq("id", id);
    if (profile.role === "teacher") q = q.eq("teacher_id", profile.id);
    const { error } = await q;
    if (error) throw error;
    return json({ deleted: true });
  } catch (err) {
    return handleError(err);
  }
}
