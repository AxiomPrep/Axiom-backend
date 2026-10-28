import { requireProfile } from "@/lib/auth";
import { getSetting, recomputeMonthlyReward } from "@/lib/product";
import { handleError, json } from "@/lib/http";

export async function GET() {
  try {
    const { supabase, profile } = await requireProfile();
    const target = Number(await getSetting("consistency_daily_target", 5));
    const today = new Date().toISOString().slice(0, 10);
    const now = new Date();
    const monthKey = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;

    const { data: todayRow } = await supabase
      .from("consistency_days")
      .select("*")
      .eq("user_id", profile.id)
      .eq("day", today)
      .maybeSingle();

    let reward = null;
    try {
      reward = await recomputeMonthlyReward(profile.id, monthKey);
    } catch {
      reward = null;
    }

    const { data: monthDays } = await supabase
      .from("consistency_days")
      .select("*")
      .eq("user_id", profile.id)
      .gte("day", `${monthKey}-01`)
      .order("day");

    return json({
      daily_target: target,
      today: {
        day: today,
        properly_completed_count: todayRow?.properly_completed_count ?? 0,
        target_met: todayRow?.target_met ?? false,
        remaining: Math.max(0, target - (todayRow?.properly_completed_count ?? 0)),
      },
      month: {
        month_key: monthKey,
        complete_days: reward?.complete_days ?? 0,
        days_in_month: reward?.days_in_month,
        score: reward?.score ?? 0,
        unlocked: reward?.unlocked ?? false,
        discount_pct: reward?.discount_pct ?? 40,
        days: monthDays ?? [],
      },
      rules: {
        requires_answer_submit: true,
        min_time_by_tier: true,
        solution_view_on_wrong: true,
        abnormal_speed_filtered: true,
      },
    });
  } catch (err) {
    return handleError(err);
  }
}
