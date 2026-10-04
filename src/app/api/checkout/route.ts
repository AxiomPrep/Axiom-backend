import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { getRazorpay } from "@/lib/razorpay";
import { handleError, json } from "@/lib/http";
import { ApiError } from "@/lib/types";

const schema = z.object({
  plan_id: z.string().uuid().optional(),
  batch_id: z.string().uuid().optional(),
}).refine((v) => v.plan_id || v.batch_id, {
  message: "plan_id or batch_id required",
});

export async function POST(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    const body = schema.parse(await req.json());

    let amount = 0;
    let description = "Axiom Prep";
    let planId: string | null = null;
    let batchId: string | null = null;

    if (body.plan_id) {
      const { data: plan, error } = await supabase
        .from("plans")
        .select("*")
        .eq("id", body.plan_id)
        .eq("is_active", true)
        .single();
      if (error || !plan) throw new ApiError(404, "plan_not_found", "Plan not found");
      if (plan.price_paise <= 0) {
        throw new ApiError(400, "invalid_plan", "Use trial/signup for free plans");
      }
      amount = plan.price_paise;
      planId = plan.id;
      description = plan.name;
    }

    if (body.batch_id) {
      const { data: batch, error } = await supabase
        .from("batches")
        .select("*")
        .eq("id", body.batch_id)
        .eq("is_published", true)
        .single();
      if (error || !batch) throw new ApiError(404, "batch_not_found", "Batch not found");
      amount = batch.price_paise;
      batchId = batch.id;
      description = batch.title;
    }

    const razorpay = getRazorpay();
    const order = await razorpay.orders.create({
      amount,
      currency: "INR",
      receipt: `axm_${profile.id.slice(0, 8)}_${Date.now()}`,
      notes: {
        user_id: profile.id,
        plan_id: planId || "",
        batch_id: batchId || "",
      },
    });

    const { error: insertError } = await supabase.from("payment_orders").insert({
      user_id: profile.id,
      plan_id: planId,
      batch_id: batchId,
      razorpay_order_id: order.id,
      amount_paise: amount,
      status: "created",
    });
    if (insertError) throw insertError;

    return json({
      order_id: order.id,
      amount,
      currency: "INR",
      key_id: process.env.RAZORPAY_KEY_ID,
      description,
    });
  } catch (err) {
    return handleError(err);
  }
}
