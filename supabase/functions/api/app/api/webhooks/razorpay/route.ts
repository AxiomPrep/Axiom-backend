import { verifyWebhookSignature } from "@/lib/razorpay";
import { fulfillPaidOrder } from "@/lib/payments";
import { createAdminClient } from "@/lib/supabase/admin";
import { handleError, json } from "@/lib/http";
import { ApiError } from "@/lib/types";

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
      const orderEntity = event.payload.order?.entity;
      const orderId = payment?.order_id || orderEntity?.id;
      if (!orderId) {
        return json({ ok: true, skipped: true, reason: "missing_order_id" });
      }

      const notes = payment?.notes || orderEntity?.notes || {};
      const admin = createAdminClient();
      const { data: order } = await admin
        .from("payment_orders")
        .select("user_id, plan_id, batch_id")
        .eq("razorpay_order_id", orderId)
        .maybeSingle();

      const userId = order?.user_id || notes.user_id || null;
      if (!userId) {
        return json({ ok: true, skipped: true, reason: "missing_user" });
      }

      await fulfillPaidOrder({
        userId,
        planId: order?.plan_id || notes.plan_id || null,
        batchId: order?.batch_id || notes.batch_id || null,
        paymentId: payment?.id,
        orderId,
      });
    }

    return json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
