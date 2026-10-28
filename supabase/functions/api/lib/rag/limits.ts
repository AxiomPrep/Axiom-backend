import { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/types";

export function ragDailyLimit() {
  return Number(process.env.RAG_DAILY_LIMIT || 50);
}

export function ragMinuteLimit() {
  return Number(process.env.RAG_MINUTE_LIMIT || 10);
}

export async function assertRagQuota(supabase: SupabaseClient, userId: string) {
  const now = Date.now();
  const dayAgo = new Date(now - 86400000).toISOString();
  const minuteAgo = new Date(now - 60000).toISOString();

  const [{ count: dayCount, error: dayErr }, { count: minuteCount, error: minErr }] =
    await Promise.all([
      supabase
        .from("rag_queries")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .gte("created_at", dayAgo),
      supabase
        .from("rag_queries")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .gte("created_at", minuteAgo),
    ]);

  if (dayErr || minErr) {
    throw new ApiError(500, "quota_check_failed", dayErr?.message || minErr?.message || "Quota check failed");
  }

  if ((minuteCount ?? 0) >= ragMinuteLimit()) {
    throw new ApiError(429, "rate_limited", "Too many doubt requests. Try again in a minute.");
  }
  if ((dayCount ?? 0) >= ragDailyLimit()) {
    throw new ApiError(429, "daily_quota_exceeded", `Daily doubt limit of ${ragDailyLimit()} reached`);
  }

  return {
    remaining_today: Math.max(0, ragDailyLimit() - (dayCount ?? 0) - 1),
    used_today: dayCount ?? 0,
  };
}
