import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { isSchemaError } from "@/lib/schema";

type OrderRow = {
  id: string;
  plan_id: string | null;
  batch_id: string | null;
  razorpay_order_id: string;
  razorpay_payment_id?: string | null;
  amount_paise: number;
  currency?: string | null;
  status: string;
  created_at: string;
  updated_at?: string | null;
};

/** Payment history for the signed-in user (from payment_orders). */
export async function GET() {
  try {
    const { supabase, profile } = await requireProfile();

    // Prefer a plain select — nested joins often 500 if FK/embed cache is stale on Render/Supabase.
    let rows: OrderRow[] = [];
    const full = await supabase
      .from("payment_orders")
      .select(
        "id, plan_id, batch_id, razorpay_order_id, razorpay_payment_id, amount_paise, currency, status, created_at, updated_at"
      )
      .eq("user_id", profile.id)
      .order("created_at", { ascending: false });

    if (!full.error) {
      rows = (full.data ?? []) as OrderRow[];
    } else if (isSchemaError(full.error) || /razorpay_payment_id|column/i.test(full.error.message || "")) {
      const basic = await supabase
        .from("payment_orders")
        .select("id, plan_id, batch_id, razorpay_order_id, amount_paise, currency, status, created_at, updated_at")
        .eq("user_id", profile.id)
        .order("created_at", { ascending: false });
      if (basic.error) throw basic.error;
      rows = (basic.data ?? []) as OrderRow[];
    } else {
      throw full.error;
    }

    const planIds = [...new Set(rows.map((r) => r.plan_id).filter(Boolean))] as string[];
    const batchIds = [...new Set(rows.map((r) => r.batch_id).filter(Boolean))] as string[];

    const planNameById = new Map<string, { name: string; slug: string | null; mentorship_tier: string | null }>();
    const batchTitleById = new Map<string, string>();

    if (planIds.length) {
      const plansRes = await supabase
        .from("plans")
        .select("id, name, slug, mentorship_tier")
        .in("id", planIds);
      if (!plansRes.error) {
        for (const p of plansRes.data ?? []) {
          planNameById.set(p.id, {
            name: p.name,
            slug: p.slug ?? null,
            mentorship_tier: p.mentorship_tier ?? null,
          });
        }
      } else {
        const fallback = await supabase.from("plans").select("id, name").in("id", planIds);
        for (const p of fallback.data ?? []) {
          planNameById.set(p.id, { name: p.name, slug: null, mentorship_tier: null });
        }
      }
    }

    if (batchIds.length) {
      const batchesRes = await supabase.from("batches").select("id, title").in("id", batchIds);
      for (const b of batchesRes.data ?? []) {
        batchTitleById.set(b.id, b.title);
      }
    }

    const orders = rows.map((row) => {
      const plan = row.plan_id ? planNameById.get(row.plan_id) : null;
      const batchTitle = row.batch_id ? batchTitleById.get(row.batch_id) ?? null : null;
      const amountPaise = Number(row.amount_paise || 0);
      return {
        id: row.id,
        plan_id: row.plan_id,
        batch_id: row.batch_id,
        razorpay_order_id: row.razorpay_order_id,
        razorpay_payment_id: row.razorpay_payment_id ?? null,
        amount_paise: amountPaise,
        amount_inr: Math.round(amountPaise / 100),
        currency: row.currency || "INR",
        status: row.status,
        created_at: row.created_at,
        updated_at: row.updated_at ?? null,
        plan_name: plan?.name ?? null,
        plan_slug: plan?.slug ?? null,
        mentorship_tier: plan?.mentorship_tier ?? null,
        batch_title: batchTitle,
        label: plan?.name || batchTitle || "Axiom Prep",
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
