import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { handleError, json } from "@/lib/http";

const grantSchema = z.object({
  user_id: z.string().uuid(),
  resource_type: z.enum(["batch", "subject", "content", "feature"]),
  resource_id: z.string().uuid().optional().nullable(),
  feature_key: z.string().optional().nullable(),
  days: z.number().int().positive().default(30),
});

export async function POST(req: Request) {
  try {
    await requireRole(["admin"]);
    const admin = createAdminClient();
    const body = grantSchema.parse(await req.json());
    const validUntil = new Date(Date.now() + body.days * 86400000).toISOString();

    const { data, error } = await admin
      .from("entitlements")
      .insert({
        user_id: body.user_id,
        resource_type: body.resource_type,
        resource_id: body.resource_id ?? null,
        feature_key: body.feature_key ?? null,
        source: "admin_grant",
        valid_until: validUntil,
      })
      .select("*")
      .single();
    if (error) throw error;

    await admin.from("notifications").insert({
      user_id: body.user_id,
      title: "Access granted",
      body: "An admin unlocked new content for your account.",
    });

    return json({ entitlement: data }, 201);
  } catch (err) {
    return handleError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    await requireRole(["admin"]);
    const admin = createAdminClient();
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) return json({ error: "id required" }, 400);
    const { error } = await admin.from("entitlements").delete().eq("id", id);
    if (error) throw error;
    return json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
