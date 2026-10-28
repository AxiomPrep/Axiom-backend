import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { ApiError } from "@/lib/types";

const patchSchema = z.object({
  title: z.string().min(2).max(200).optional(),
  description: z.string().max(2000).optional().nullable(),
  is_free_preview: z.boolean().optional(),
  is_published: z.boolean().optional(),
  sort_order: z.number().int().optional(),
  storage_path: z.string().optional().nullable(),
  external_url: z.string().url().optional().nullable(),
});

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const { supabase, profile } = await requireRole(["teacher", "admin"]);
    const body = patchSchema.parse(await req.json());

    let q = supabase.from("contents").update(body).eq("id", id);
    if (profile.role === "teacher") q = q.eq("teacher_id", profile.id);

    const { data, error } = await q.select("*").single();
    if (error || !data) throw new ApiError(404, "not_found", "Content not found");
    return json({ content: data });
  } catch (err) {
    return handleError(err);
  }
}

export async function DELETE(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const { supabase, profile } = await requireRole(["teacher", "admin"]);
    let q = supabase.from("contents").delete().eq("id", id);
    if (profile.role === "teacher") q = q.eq("teacher_id", profile.id);
    const { error } = await q;
    if (error) throw error;
    return json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
