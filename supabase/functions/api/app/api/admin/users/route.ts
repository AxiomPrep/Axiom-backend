import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { handleError, json } from "@/lib/http";

const patchSchema = z.object({
  role: z.enum(["student", "teacher", "admin"]).optional(),
  exam_track: z.enum(["jee", "neet", "both"]).optional(),
  full_name: z.string().min(1).max(120).optional(),
});

export async function GET() {
  try {
    await requireRole(["admin"]);
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("profiles")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw error;
    return json({ users: data ?? [] });
  } catch (err) {
    return handleError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    await requireRole(["admin"]);
    const admin = createAdminClient();
    const body = z
      .object({ user_id: z.string().uuid(), ...patchSchema.shape })
      .parse(await req.json());
    const { user_id, ...updates } = body;
    const { data, error } = await admin
      .from("profiles")
      .update(updates)
      .eq("id", user_id)
      .select("*")
      .single();
    if (error) throw error;

    if (updates.role === "teacher") {
      await admin.from("teachers").upsert({ id: user_id }, { onConflict: "id" });
    }

    return json({ user: data });
  } catch (err) {
    return handleError(err);
  }
}
