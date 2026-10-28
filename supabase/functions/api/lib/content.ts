import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError } from "@/lib/types";

export async function createSignedContentUrl(storagePath: string) {
  const ttl = Number(process.env.SIGNED_URL_TTL_SECONDS || 300);
  const bucket = process.env.CONTENT_BUCKET || "axiom-content";
  const admin = createAdminClient();

  const { data, error } = await admin.storage
    .from(bucket)
    .createSignedUrl(storagePath, ttl);

  if (error || !data?.signedUrl) {
    throw new ApiError(500, "signed_url_failed", error?.message || "Could not sign URL");
  }
  return { url: data.signedUrl, expiresIn: ttl };
}

export async function scoreAttempt(attemptId: string) {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("submit_attempt", {
    p_attempt_id: attemptId,
  });
  if (error) {
    throw new ApiError(400, "submit_failed", error.message);
  }
  return data;
}
