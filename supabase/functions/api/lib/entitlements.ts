import { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/types";

export async function userHasFeature(
  supabase: SupabaseClient,
  userId: string,
  feature: string
) {
  const { data, error } = await supabase.rpc("has_feature", {
    p_user: userId,
    p_feature: feature,
  });
  if (error) throw new ApiError(500, "entitlement_check_failed", error.message);
  return Boolean(data);
}

export async function userHasBatchAccess(
  supabase: SupabaseClient,
  userId: string,
  batchId: string
) {
  const { data, error } = await supabase.rpc("has_batch_access", {
    p_user: userId,
    p_batch: batchId,
  });
  if (error) throw new ApiError(500, "entitlement_check_failed", error.message);
  return Boolean(data);
}

export async function assertFeature(
  supabase: SupabaseClient,
  userId: string,
  feature: string
) {
  const ok = await userHasFeature(supabase, userId, feature);
  if (!ok) {
    throw new ApiError(402, "payment_required", `Missing entitlement: ${feature}`);
  }
}

export async function getActiveSubscription(
  supabase: SupabaseClient,
  userId: string
) {
  const { data, error } = await supabase
    .from("subscriptions")
    .select("*, plans(*)")
    .eq("user_id", userId)
    .in("status", ["trial", "active"])
    .gte("ends_at", new Date().toISOString())
    .order("ends_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw new ApiError(500, "subscription_lookup_failed", error.message);
  return data;
}
