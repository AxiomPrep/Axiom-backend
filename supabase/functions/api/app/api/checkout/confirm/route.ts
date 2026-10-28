import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { verifyPaymentSignature } from "@/lib/razorpay";
import { fulfillPaidOrder } from "@/lib/payments";
import { createAdminClient } from "@/lib/supabase/admin";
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

    const result = await fulfillPaidOrder({
      userId: profile.id,
      planId: order.plan_id,
      batchId: order.batch_id,
      paymentId: body.razorpay_payment_id,
      orderId: body.razorpay_order_id,
    });

    if (!result.ok) {
      throw new ApiError(400, "fulfill_failed", "Payment recorded but activation failed");
    }

    return json({ ok: true, already_processed: result.already });
  } catch (err) {
    return handleError(err);
  }
}
