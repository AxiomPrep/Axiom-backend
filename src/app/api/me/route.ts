import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { getActiveSubscription } from "@/lib/entitlements";
import { handleError, json } from "@/lib/http";

const patchSchema = z.object({
  full_name: z.string().min(1).max(120).optional(),
  phone: z.string().min(8).max(20).optional().nullable(),
  exam_track: z.enum(["jee", "neet", "both"]).optional(),
  avatar_url: z.string().url().optional().nullable(),
});

export async function GET() {
  try {
    const { supabase, profile } = await requireProfile();
    const subscription = await getActiveSubscription(supabase, profile.id);
    const { data: entitlements } = await supabase
      .from("entitlements")
      .select("*")
      .eq("user_id", profile.id)
      .gte("valid_until", new Date().toISOString());

    return json({ profile, subscription, entitlements: entitlements ?? [] });
  } catch (err) {
    return handleError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    const body = patchSchema.parse(await req.json());
    const { data, error } = await supabase
      .from("profiles")
      .update(body)
      .eq("id", profile.id)
      .select("*")
      .single();
    if (error) throw error;
    return json({ profile: data });
  } catch (err) {
    return handleError(err);
  }
}
