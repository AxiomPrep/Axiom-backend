import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { handleError, json } from "@/lib/http";

export async function GET() {
  try {
    await requireRole(["admin"]);
    const admin = createAdminClient();
    const now = new Date().toISOString();
    const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();

    const [
      users,
      activeSubs,
      trialSubs,
      attempts,
      flagged,
      ragWeek,
      queuedJobs,
      liveUpcoming,
      payments,
    ] = await Promise.all([
      admin.from("profiles").select("id", { count: "exact", head: true }),
      admin
        .from("subscriptions")
        .select("id", { count: "exact", head: true })
        .eq("status", "active")
        .gte("ends_at", now),
      admin
        .from("subscriptions")
        .select("id", { count: "exact", head: true })
        .eq("status", "trial")
        .gte("ends_at", now),
      admin.from("attempts").select("id", { count: "exact", head: true }).eq("status", "submitted"),
      admin
        .from("attempts")
        .select("id", { count: "exact", head: true })
        .eq("proctoring_status", "flagged"),
      admin.from("rag_queries").select("id", { count: "exact", head: true }).gte("created_at", weekAgo),
      admin.from("rag_jobs").select("id", { count: "exact", head: true }).eq("status", "queued"),
      admin
        .from("live_classes")
        .select("id", { count: "exact", head: true })
        .eq("is_published", true)
        .gte("starts_at", now),
      admin
        .from("payment_orders")
        .select("id", { count: "exact", head: true })
        .eq("status", "paid"),
    ]);

    return json({
      users: users.count ?? 0,
      subscriptions: {
        active: activeSubs.count ?? 0,
        trial: trialSubs.count ?? 0,
      },
      attempts_submitted: attempts.count ?? 0,
      attempts_flagged: flagged.count ?? 0,
      rag_queries_7d: ragWeek.count ?? 0,
      rag_jobs_queued: queuedJobs.count ?? 0,
      live_classes_upcoming: liveUpcoming.count ?? 0,
      payments_captured: payments.count ?? 0,
    });
  } catch (err) {
    return handleError(err);
  }
}
