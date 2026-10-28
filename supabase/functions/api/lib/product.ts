import { createAdminClient } from "@/lib/supabase/admin";
import { SupabaseClient } from "@supabase/supabase-js";
import { isSchemaError } from "@/lib/schema";

const DEFAULT_MIN_TIME: Record<string, number> = {
  concept_builder: 15000,
  board_level: 20000,
  boards_to_mains: 30000,
  mains_neet_tough: 45000,
  advanced_olympiad: 60000,
};

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const admin = createAdminClient();
  const { data, error } = await admin.from("platform_settings").select("value").eq("key", key).maybeSingle();
  if (error) return fallback;
  if (data?.value === undefined || data?.value === null) return fallback;
  return data.value as T;
}

export async function evaluateProperCompletion(opts: {
  practiceTier: string | null;
  timeSpentMs: number;
  isCorrect: boolean | null;
  solutionViewedMs: number;
  selectedAnswer?: string | null;
}) {
  const minByTier = await getSetting("min_time_ms_by_tier", DEFAULT_MIN_TIME);
  const minSolution = await getSetting("min_solution_view_ms", 8000);
  return evaluateProperCompletionSync({
    ...opts,
    minByTier,
    minSolutionMs: Number(minSolution),
  });
}

export function evaluateProperCompletionSync(opts: {
  practiceTier: string | null;
  timeSpentMs: number;
  isCorrect: boolean | null;
  solutionViewedMs: number;
  selectedAnswer?: string | null;
  minByTier?: Record<string, number>;
  minSolutionMs?: number;
}) {
  const minByTier = opts.minByTier ?? DEFAULT_MIN_TIME;
  const minSolution = opts.minSolutionMs ?? 8000;
  const tierKey = opts.practiceTier || "board_level";
  const minTime = Number(minByTier[tierKey] ?? 20000);
  if (!opts.selectedAnswer) return false;
  if (opts.timeSpentMs < minTime) return false;
  if (opts.isCorrect === false && opts.solutionViewedMs < minSolution) return false;
  return true;
}

export async function awardXp(
  supabase: SupabaseClient,
  opts: {
    userId: string;
    points: number;
    reason: string;
    subjectId?: string | null;
    classLevel?: string | null;
    meta?: Record<string, unknown>;
  }
) {
  const { error } = await supabase.from("xp_events").insert({
    user_id: opts.userId,
    points: opts.points,
    reason: opts.reason,
    subject_id: opts.subjectId ?? null,
    class_level: opts.classLevel ?? null,
    meta: opts.meta ?? {},
  });
  if (error && !isSchemaError(error)) throw error;
}

export async function bumpConsistencyDay(userId: string, properlyCompleted: boolean) {
  if (!properlyCompleted) return null;
  const admin = createAdminClient();
  const day = new Date().toISOString().slice(0, 10);
  const target = Number(await getSetting("consistency_daily_target", 5));

  const { data: existing } = await admin
    .from("consistency_days")
    .select("*")
    .eq("user_id", userId)
    .eq("day", day)
    .maybeSingle();

  if (existing) {
    const count = existing.properly_completed_count + 1;
    const targetMet = count >= target;
    const { data } = await admin
      .from("consistency_days")
      .update({ properly_completed_count: count, target, target_met: targetMet })
      .eq("id", existing.id)
      .select("*")
      .single();
    return data;
  }

  const { data } = await admin
    .from("consistency_days")
    .insert({
      user_id: userId,
      day,
      properly_completed_count: 1,
      target,
      target_met: 1 >= target,
    })
    .select("*")
    .single();
  return data;
}

export async function recomputeMonthlyReward(userId: string, monthKey?: string) {
  const admin = createAdminClient();
  const now = new Date();
  const key =
    monthKey ||
    `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const [year, month] = key.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const start = `${key}-01`;
  const end = `${key}-${String(daysInMonth).padStart(2, "0")}`;

  const { data: days } = await admin
    .from("consistency_days")
    .select("*")
    .eq("user_id", userId)
    .gte("day", start)
    .lte("day", end);

  const completeDays = (days ?? []).filter((d) => d.target_met).length;
  const ratio = await getSetting("consistency_min_days_ratio", 0.7);
  const discount = Number(await getSetting("consistency_discount_pct", 40));
  const score = completeDays / daysInMonth;
  const unlocked = score >= Number(ratio);

  const { data, error } = await admin
    .from("consistency_rewards")
    .upsert(
      {
        user_id: userId,
        month_key: key,
        complete_days: completeDays,
        days_in_month: daysInMonth,
        score,
        unlocked,
        discount_pct: discount,
      },
      { onConflict: "user_id,month_key" }
    )
    .select("*")
    .single();

  if (error) {
    return {
      complete_days: completeDays,
      days_in_month: daysInMonth,
      score,
      unlocked,
      discount_pct: discount,
    };
  }
  return data;
}

export const TIER_META = [
  {
    tier: 1,
    key: "concept_builder",
    name: "Concept Builder",
    purpose: "Guided, step-by-step problems to build core intuition.",
  },
  {
    tier: 2,
    key: "board_level",
    name: "Board Level Questions",
    purpose: "NCERT-based questions for board accuracy.",
  },
  {
    tier: 3,
    key: "boards_to_mains",
    name: "Boards → JEE Mains & NEET Bridge",
    purpose: "Closes the gap between board-level and competitive difficulty.",
  },
  {
    tier: 4,
    key: "mains_neet_tough",
    name: "JEE Mains & NEET Toughest",
    purpose: "Hardest Mains/NEET-level problems.",
  },
  {
    tier: 5,
    key: "advanced_olympiad",
    name: "JEE Advanced & Olympiad",
    purpose: "Olympiad and JEE Advanced-grade problems.",
  },
] as const;
