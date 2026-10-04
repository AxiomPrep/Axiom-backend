import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { isSchemaError } from "@/lib/schema";

/** Payment history for the signed-in user (from payment_orders). */
export async function GET() {
  try {
    const { supabase, profile } = await requireProfile();

    let { data, error } = await supabase
      .from("payment_orders")
      .select(
        "id, plan_id, batch_id, razorpay_order_id, razorpay_payment_id, amount_paise, currency, status, created_at, updated_at, plans(name, slug, mentorship_tier), batches(title)"
      )
      .eq("user_id", profile.id)
      .order("created_at", { ascending: false });

    if (error && isSchemaError(error)) {
      const fallback = await supabase
        .from("payment_orders")
        .select(
          "id, plan_id, batch_id, razorpay_order_id, amount_paise, currency, status, created_at, updated_at, plans(name, slug), batches(title)"
        )
        .eq("user_id", profile.id)
        .order("created_at", { ascending: false });
      data = fallback.data as typeof data;
      error = fallback.error;
    }

    if (error) throw error;

    const orders = (data ?? []).map((row) => {
      const raw = row as Record<string, unknown>;
      const planRaw = raw.plans;
      const batchRaw = raw.batches;
      const plan = (Array.isArray(planRaw) ? planRaw[0] : planRaw) as
        | { name?: string; slug?: string; mentorship_tier?: string | null }
        | null;
      const batch = (Array.isArray(batchRaw) ? batchRaw[0] : batchRaw) as { title?: string } | null;
      const amountPaise = Number(raw.amount_paise || 0);
      return {
        id: String(raw.id),
        plan_id: (raw.plan_id as string | null) ?? null,
        batch_id: (raw.batch_id as string | null) ?? null,
        razorpay_order_id: String(raw.razorpay_order_id || ""),
        razorpay_payment_id: (raw.razorpay_payment_id as string | null) ?? null,
        amount_paise: amountPaise,
        amount_inr: Math.round(amountPaise / 100),
        currency: String(raw.currency || "INR"),
        status: String(raw.status || "created"),
        created_at: String(raw.created_at || ""),
        updated_at: String(raw.updated_at || ""),
        plan_name: plan?.name ?? null,
        plan_slug: plan?.slug ?? null,
        mentorship_tier: plan?.mentorship_tier ?? null,
        batch_title: batch?.title ?? null,
        label: plan?.name || batch?.title || "Axiom Prep",
      };
    });

    return json({
      orders,
      payment_orders: orders,
      history: orders,
    });
  } catch (err) {
    return handleError(err);
  }
}
