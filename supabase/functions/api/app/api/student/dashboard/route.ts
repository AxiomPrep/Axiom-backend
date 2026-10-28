import { requireProfile } from "@/lib/auth";
import { getActiveSubscription } from "@/lib/entitlements";
import { handleError, json } from "@/lib/http";

export async function GET() {
  try {
    const { supabase, profile } = await requireProfile();
    const subscription = await getActiveSubscription(supabase, profile.id);

    const { data: recentAttempts } = await supabase
      .from("attempts")
      .select("id, test_id, status, score, max_score, accuracy, submitted_at, tests(title, type)")
      .eq("user_id", profile.id)
      .eq("status", "submitted")
      .order("submitted_at", { ascending: false })
      .limit(5);

    const { data: progress } = await supabase
      .from("progress")
      .select("*, chapters(title, subject_id, subjects(name))")
      .eq("user_id", profile.id)
      .order("last_activity_at", { ascending: false })
      .limit(20);

    const { data: entitlements } = await supabase
      .from("entitlements")
      .select("*")
      .eq("user_id", profile.id)
      .gte("valid_until", new Date().toISOString());

    const trialEndsAt =
      subscription?.status === "trial" ? subscription.ends_at : null;
    const daysLeft = trialEndsAt
      ? Math.max(
          0,
          Math.ceil(
            (new Date(trialEndsAt).getTime() - Date.now()) / 86400000
          )
        )
      : null;

    return json({
      profile,
      subscription,
      trial: { ends_at: trialEndsAt, days_left: daysLeft },
      entitlements: entitlements ?? [],
      recent_attempts: recentAttempts ?? [],
      progress: progress ?? [],
    });
  } catch (err) {
    return handleError(err);
  }
}
