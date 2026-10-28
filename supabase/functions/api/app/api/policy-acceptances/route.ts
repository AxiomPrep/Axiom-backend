import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSchemaError } from "@/lib/schema";
import { ApiError } from "@/lib/types";

const postSchema = z.object({
  email: z.string().optional().nullable(),
  name: z.string().max(160).optional().nullable(),
  userId: z.string().optional().nullable(),
  planId: z.string().uuid().optional().nullable(),
  planName: z.string().max(200).optional().nullable(),
  track: z.string().max(40).optional().nullable(),
  termsAccepted: z.boolean(),
  refundAccepted: z.boolean(),
  privacyAcknowledged: z.boolean().optional(),
  policyVersion: z.string().max(40).optional(),
});

function clientIp(req: Request) {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || null;
  return req.headers.get("x-real-ip");
}

async function ensureTable(admin: ReturnType<typeof createAdminClient>) {
  await admin.rpc("axiom_self_repair");
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const emailFilter = (url.searchParams.get("email") || "").trim().toLowerCase();
    const { profile } = await requireProfile();
    const admin = createAdminClient();
    const isAdmin = profile.role === "admin";

    let query = admin
      .from("policy_acceptances")
      .select("*")
      .order("accepted_at", { ascending: false })
      .limit(isAdmin ? 200 : 20);

    if (isAdmin && emailFilter) {
      query = query.eq("email", emailFilter);
    } else if (!isAdmin) {
      query = query.eq("user_id", profile.id);
    }

    const { data, error } = await query;
    if (error && isSchemaError(error)) {
      return json({ acceptances: [], count: 0 });
    }
    if (error) throw error;
    return json({ acceptances: data ?? [], count: data?.length ?? 0 });
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    const { profile } = await requireProfile();
    const body = postSchema.parse(await req.json());
    if (!body.termsAccepted || !body.refundAccepted) {
      throw new ApiError(400, "invalid", "Terms and Refund Policy must both be accepted.");
    }

    const admin = createAdminClient();
    const row = {
      user_id: profile.id,
      email: (body.email || profile.email || "").trim().toLowerCase(),
      name: (body.name || profile.full_name || "").trim() || profile.email,
      plan_id: body.planId || null,
      plan_name: body.planName || null,
      track: body.track || null,
      policy_version: body.policyVersion || "unspecified",
      terms_accepted: true,
      refund_accepted: true,
      privacy_acknowledged: Boolean(body.privacyAcknowledged),
      user_agent: req.headers.get("user-agent"),
      ip: clientIp(req),
    };

    if (!row.email) {
      throw new ApiError(400, "invalid", "Email is required to record policy acceptance.");
    }

    let inserted = await admin.from("policy_acceptances").insert(row).select("*").single();
    if (inserted.error && isSchemaError(inserted.error)) {
      await ensureTable(admin);
      inserted = await admin.from("policy_acceptances").insert(row).select("*").single();
    }
    if (inserted.error) throw inserted.error;

    return json({
      ok: true,
      persisted: true,
      acceptance: {
        id: inserted.data.id,
        acceptedAt: inserted.data.accepted_at,
        policyVersion: inserted.data.policy_version,
        email: inserted.data.email,
        planId: inserted.data.plan_id,
        planName: inserted.data.plan_name,
      },
    });
  } catch (err) {
    return handleError(err);
  }
}
