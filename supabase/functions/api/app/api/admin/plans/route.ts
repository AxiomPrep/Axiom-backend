import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { handleError, json } from "@/lib/http";

const planSchema = z.object({
  name: z.string().min(2),
  type: z.enum(["trial", "one_time", "subscription"]),
  price_paise: z.number().int().nonnegative(),
  duration_days: z.number().int().positive(),
  razorpay_plan_id: z.string().optional().nullable(),
  features: z.record(z.any()).optional(),
  is_active: z.boolean().optional(),
});

export async function GET() {
  try {
    await requireRole(["admin"]);
    const admin = createAdminClient();
    const { data, error } = await admin.from("plans").select("*").order("created_at");
    if (error) throw error;
    return json({ plans: data ?? [] });
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    await requireRole(["admin"]);
    const admin = createAdminClient();
    const body = planSchema.parse(await req.json());
    const { data, error } = await admin.from("plans").insert(body).select("*").single();
    if (error) throw error;
    return json({ plan: data }, 201);
  } catch (err) {
    return handleError(err);
  }
}
