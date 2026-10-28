import { requireProfile } from "@/lib/auth";
import { userHasBatchAccess } from "@/lib/entitlements";
import { handleError, json } from "@/lib/http";

export async function GET() {
  try {
    const { supabase, profile } = await requireProfile();
    const { data, error } = await supabase
      .from("batches")
      .select("*")
      .eq("is_published", true)
      .order("created_at", { ascending: false });
    if (error) throw error;

    const withAccess = await Promise.all(
      (data ?? []).map(async (batch) => ({
        ...batch,
        has_access: await userHasBatchAccess(supabase, profile.id, batch.id),
      }))
    );

    return json({ batches: withAccess });
  } catch (err) {
    return handleError(err);
  }
}
