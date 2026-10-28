import { assertCronSecret } from "@/lib/cron";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSetting, recomputeMonthlyReward } from "@/lib/product";
import { handleError, json } from "@/lib/http";

async function run(req: Request) {
  assertCronSecret(req);
  const admin = createAdminClient();
  const now = new Date();
  const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const monthKey = `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, "0")}`;

  const { data: users, error } = await admin
    .from("consistency_days")
    .select("user_id")
    .gte("day", `${monthKey}-01`)
    .lte("day", `${monthKey}-31`);
  if (error) {
    return json({ ok: true, month_key: monthKey, processed: 0, skipped: error.message });
  }

  const unique = [...new Set((users ?? []).map((u) => u.user_id))];
  const discount = Number(await getSetting("consistency_discount_pct", 40));
  const results = [];

  for (const userId of unique) {
    const reward = await recomputeMonthlyReward(userId, monthKey);
    if (reward?.unlocked) {
      await admin.from("notifications").insert({
        user_id: userId,
        title: "Consistency reward unlocked",
        body: `You earned ${discount}% off next month's subscription for consistent proper practice.`,
      });
    }
    results.push({ user_id: userId, unlocked: reward?.unlocked, score: reward?.score });
  }

  return json({ ok: true, month_key: monthKey, processed: results.length, results });
}

export async function GET(req: Request) {
  try {
    return await run(req);
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    return await run(req);
  } catch (err) {
    return handleError(err);
  }
}
