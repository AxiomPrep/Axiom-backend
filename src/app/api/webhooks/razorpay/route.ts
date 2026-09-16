import { createAdminClient } from "@/lib/supabase/admin";
import { verifyWebhookSignature } from "@/lib/razorpay";
import { handleError, json } from "@/lib/http";
import { ApiError } from "@/lib/types";
import { featureKeysFromPlan } from "@/lib/engagement";

async function activatePurchase(opts: {
  userId: string;
  planId?: string | null;
  batchId?: string | null;
  paymentId?: string;
  orderId?: string;
}) {
  const admin = createAdminClient();
  const now = new Date();

  if (opts.orderId) {
    await admin
      .from("payment_orders")
      .update({ status: "paid", updated_at: now.toISOString() })
      .eq("razorpay_order_id", opts.orderId);
  }

  if (opts.planId) {
    const { data: plan } = await admin
      .from("plans")
      .select("*")
      .eq("id", opts.planId)
      .single();
    if (!plan) return;

    const ends = new Date(now.getTime() + plan.duration_days * 86400000);
    await admin.from("subscriptions").insert({
      user_id: opts.userId,
      plan_id: plan.id,
      status: "active",
      starts_at: now.toISOString(),
      ends_at: ends.toISOString(),
      razorpay_payment_id: opts.paymentId || null,
      razorpay_order_id: opts.orderId || null,
    });

    const features = featureKeysFromPlan(plan.features as Record<string, unknown>);
    if (features.length) {
      await admin.from("entitlements").insert(
        features.map((feature_key) => ({
          user_id: opts.userId,
          resource_type: "feature",
          feature_key,
          source: "purchase",
          valid_until: ends.toISOString(),
        }))
      );
    }

    const mentorshipTier =
      plan.mentorship_tier === "a" || plan.mentorship_tier === "b"
        ? plan.mentorship_tier
        : plan.features?.mentorship_a
          ? "a"
          : plan.features?.mentorship_b
            ? "b"
            : null;

    if (mentorshipTier) {
      await admin.from("mentorship_enrollments").insert({
        user_id: opts.userId,
        plan_id: plan.id,
        tier: mentorshipTier,
        status: "active",
        mentor_label:
          mentorshipTier === "a"
            ? "GMC & NIT student mentors"
            : "AIIMS · IIT Delhi · IIT Bombay · ISI Kolkata",
        starts_at: now.toISOString(),
        ends_at: ends.toISOString(),
      });
    }

    await admin.from("notifications").insert({
      user_id: opts.userId,
      title: "Payment successful",
      body: `${plan.name} is now active until ${ends.toDateString()}.`,
    });
  }

  if (opts.batchId) {
    const { data: batch } = await admin
      .from("batches")
      .select("*")
      .eq("id", opts.batchId)
      .single();
    if (!batch) return;
    const ends = new Date(now.getTime() + 365 * 86400000);
    await admin.from("entitlements").insert({
      user_id: opts.userId,
      resource_type: "batch",
      resource_id: opts.batchId,
      source: "purchase",
      valid_until: ends.toISOString(),
    });
    await admin.from("notifications").insert({
      user_id: opts.userId,
      title: "Batch unlocked",
      body: `You now have access to ${batch.title}.`,
    });
  }
}

export async function POST(req: Request) {
  try {
    const rawBody = await req.text();
    const signature = req.headers.get("x-razorpay-signature");
    if (!verifyWebhookSignature(rawBody, signature)) {
      throw new ApiError(401, "invalid_signature", "Webhook signature mismatch");
    }

    const event = JSON.parse(rawBody) as {
      event: string;
      payload: {
        payment?: {
          entity: {
            id: string;
            order_id: string;
            notes?: Record<string, string>;
          };
        };
        order?: {
          entity: {
            id: string;
            notes?: Record<string, string>;
          };
        };
      };
    };

    if (event.event === "payment.captured" || event.event === "order.paid") {
      const payment = event.payload.payment?.entity;
      const order = event.payload.order?.entity;
      const notes = payment?.notes || order?.notes || {};
      const userId = notes.user_id;
      if (!userId) {
        return json({ ok: true, skipped: true });
      }

      await activatePurchase({
        userId,
        planId: notes.plan_id || null,
        batchId: notes.batch_id || null,
        paymentId: payment?.id,
        orderId: payment?.order_id || order?.id,
      });
    }

    return json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
