import { createAdminClient } from "@/lib/supabase/admin";
import { featureKeysFromPlan } from "@/lib/engagement";
import { isSchemaError } from "@/lib/schema";

type PlanRow = {
  id: string;
  name: string;
  duration_days: number;
  features: Record<string, unknown> | null;
  mentorship_tier?: string | null;
};

async function markPaymentOrderPaid(
  admin: ReturnType<typeof createAdminClient>,
  orderId: string,
  paymentId?: string | null
) {
  const payload: Record<string, unknown> = { status: "paid" };
  if (paymentId) payload.razorpay_payment_id = paymentId;

  const { error } = await admin
    .from("payment_orders")
    .update(payload)
    .eq("razorpay_order_id", orderId);

  if (error && isSchemaError(error) && paymentId) {
    await admin
      .from("payment_orders")
      .update({ status: "paid" })
      .eq("razorpay_order_id", orderId);
  }
}

function resolveMentorshipTier(plan: PlanRow): "a" | "b" | null {
  if (plan.mentorship_tier === "a" || plan.mentorship_tier === "b") {
    return plan.mentorship_tier;
  }
  if (plan.features?.mentorship_a) return "a";
  if (plan.features?.mentorship_b) return "b";
  return null;
}

async function ensureMentorshipEnrollment(
  admin: ReturnType<typeof createAdminClient>,
  opts: {
    userId: string;
    plan: PlanRow;
    startsAt: string;
    endsAt: string;
  }
) {
  const mentorshipTier = resolveMentorshipTier(opts.plan);
  if (!mentorshipTier) return null;

  const { data: existing } = await admin
    .from("mentorship_enrollments")
    .select("id, status")
    .eq("user_id", opts.userId)
    .eq("plan_id", opts.plan.id)
    .eq("tier", mentorshipTier)
    .in("status", ["active", "paused"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existing?.id) {
    if (existing.status !== "active") {
      await admin
        .from("mentorship_enrollments")
        .update({
          status: "active",
          starts_at: opts.startsAt,
          ends_at: opts.endsAt,
        })
        .eq("id", existing.id);
    }
    return existing.id;
  }

  const { data, error } = await admin
    .from("mentorship_enrollments")
    .insert({
      user_id: opts.userId,
      plan_id: opts.plan.id,
      tier: mentorshipTier,
      status: "active",
      mentor_label:
        mentorshipTier === "a"
          ? "GMC & NIT student mentors"
          : "AIIMS · IIT Delhi · IIT Bombay · ISI Kolkata",
      starts_at: opts.startsAt,
      ends_at: opts.endsAt,
    })
    .select("id")
    .single();

  if (error && !isSchemaError(error)) throw error;
  return data?.id ?? null;
}

/** Grant a plan or batch after Razorpay confirms payment. Safe to call from confirm + webhook. */
export async function fulfillPaidOrder(opts: {
  userId?: string | null;
  planId?: string | null;
  batchId?: string | null;
  paymentId?: string | null;
  orderId?: string | null;
}) {
  const admin = createAdminClient();
  const now = new Date();

  let userId = opts.userId || null;
  let planId = opts.planId || null;
  let batchId = opts.batchId || null;

  if (opts.orderId) {
    const { data: order } = await admin
      .from("payment_orders")
      .select("user_id, plan_id, batch_id, status")
      .eq("razorpay_order_id", opts.orderId)
      .maybeSingle();

    if (order) {
      userId = userId || order.user_id;
      planId = planId || order.plan_id;
      batchId = batchId || order.batch_id;
    }

    await markPaymentOrderPaid(admin, opts.orderId, opts.paymentId);
  }

  if (!userId) {
    return { ok: false as const, already: false, reason: "missing_user" };
  }

  if (opts.orderId) {
    const { data: existingSub } = await admin
      .from("subscriptions")
      .select("id, plan_id, starts_at, ends_at")
      .eq("razorpay_order_id", opts.orderId)
      .maybeSingle();

    if (existingSub) {
      if (planId || existingSub.plan_id) {
        const { data: plan } = await admin
          .from("plans")
          .select("*")
          .eq("id", planId || existingSub.plan_id)
          .maybeSingle();
        if (plan) {
          await ensureMentorshipEnrollment(admin, {
            userId,
            plan: plan as PlanRow,
            startsAt: existingSub.starts_at || now.toISOString(),
            endsAt: existingSub.ends_at || now.toISOString(),
          });
        }
      }
      return { ok: true as const, already: true };
    }
  }

  if (planId) {
    const { data: plan } = await admin.from("plans").select("*").eq("id", planId).single();
    if (plan) {
      const ends = new Date(now.getTime() + plan.duration_days * 86400000);
      const startsAt = now.toISOString();
      const endsAt = ends.toISOString();

      await admin.from("subscriptions").insert({
        user_id: userId,
        plan_id: plan.id,
        status: "active",
        starts_at: startsAt,
        ends_at: endsAt,
        razorpay_payment_id: opts.paymentId || null,
        razorpay_order_id: opts.orderId || null,
      });

      const features = featureKeysFromPlan(plan.features as Record<string, unknown>);
      if (features.length) {
        await admin.from("entitlements").insert(
          features.map((feature_key) => ({
            user_id: userId,
            resource_type: "feature",
            feature_key,
            source: "purchase",
            valid_until: endsAt,
          }))
        );
      }

      await ensureMentorshipEnrollment(admin, {
        userId,
        plan: plan as PlanRow,
        startsAt,
        endsAt,
      });

      await admin.from("notifications").insert({
        user_id: userId,
        title: "Payment successful",
        body: `${plan.name} is now active until ${ends.toDateString()}.`,
      });
    }
  }

  if (batchId) {
    const { data: batch } = await admin.from("batches").select("*").eq("id", batchId).single();
    if (batch) {
      const ends = new Date(now.getTime() + 365 * 86400000);
      await admin.from("entitlements").insert({
        user_id: userId,
        resource_type: "batch",
        resource_id: batchId,
        source: "purchase",
        valid_until: ends.toISOString(),
      });
      await admin.from("notifications").insert({
        user_id: userId,
        title: "Batch unlocked",
        body: `You now have access to ${batch.title}.`,
      });
    }
  }

  return { ok: true as const, already: false };
}
