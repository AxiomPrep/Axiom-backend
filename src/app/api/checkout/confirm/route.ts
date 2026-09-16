import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { verifyPaymentSignature } from "@/lib/razorpay";
import { createAdminClient } from "@/lib/supabase/admin";
import { featureKeysFromPlan } from "@/lib/engagement";
import { handleError, json } from "@/lib/http";
import { ApiError } from "@/lib/types";

const schema = z.object({
  razorpay_order_id: z.string(),
  razorpay_payment_id: z.string(),
  razorpay_signature: z.string(),
});

/** Client-side payment success confirmation (backup to webhook). */
export async function POST(req: Request) {
  try {
    const { profile } = await requireProfile();
    const body = schema.parse(await req.json());

    const ok = verifyPaymentSignature({
      orderId: body.razorpay_order_id,
      paymentId: body.razorpay_payment_id,
      signature: body.razorpay_signature,
    });
    if (!ok) throw new ApiError(400, "invalid_signature", "Payment verification failed");

    const admin = createAdminClient();
    const { data: order } = await admin
      .from("payment_orders")
      .select("*")
      .eq("razorpay_order_id", body.razorpay_order_id)
      .eq("user_id", profile.id)
      .single();
    if (!order) throw new ApiError(404, "order_not_found", "Order not found");
    if (order.status === "paid") return json({ ok: true, already_processed: true });

    const now = new Date();
    await admin.from("payment_orders").update({ status: "paid" }).eq("id", order.id);

    if (order.plan_id) {
      const { data: plan } = await admin.from("plans").select("*").eq("id", order.plan_id).single();
      if (plan) {
        const ends = new Date(now.getTime() + plan.duration_days * 86400000);
        await admin.from("subscriptions").insert({
          user_id: profile.id,
          plan_id: plan.id,
          status: "active",
          starts_at: now.toISOString(),
          ends_at: ends.toISOString(),
          razorpay_payment_id: body.razorpay_payment_id,
          razorpay_order_id: body.razorpay_order_id,
        });

        const features = featureKeysFromPlan(plan.features as Record<string, unknown>);
        if (features.length) {
          await admin.from("entitlements").insert(
            features.map((feature_key) => ({
              user_id: profile.id,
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
            user_id: profile.id,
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
      }
    }

    if (order.batch_id) {
      const ends = new Date(now.getTime() + 365 * 86400000);
      await admin.from("entitlements").insert({
        user_id: profile.id,
        resource_type: "batch",
        resource_id: order.batch_id,
        source: "purchase",
        valid_until: ends.toISOString(),
      });
    }

    return json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
