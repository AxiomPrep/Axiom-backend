import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError } from "@/lib/types";

export type UploadKind = "content" | "proctoring";

const ALLOWED: Record<UploadKind, { bucketEnv: string; fallback: string; extensions: string[] }> = {
  content: {
    bucketEnv: "CONTENT_BUCKET",
    fallback: "axiom-content",
    extensions: ["pdf", "mp4", "webm", "png", "jpg", "jpeg", "webp"],
  },
  proctoring: {
    bucketEnv: "PROCTORING_BUCKET",
    fallback: "axiom-proctoring",
    extensions: ["jpg", "jpeg", "png", "webp"],
  },
};

export async function createSignedUpload(opts: {
  kind: UploadKind;
  userId: string;
  filename: string;
  folder?: string;
}) {
  const config = ALLOWED[opts.kind];
  const ext = opts.filename.split(".").pop()?.toLowerCase() || "";
  if (!config.extensions.includes(ext)) {
    throw new ApiError(400, "invalid_extension", `Allowed: ${config.extensions.join(", ")}`);
  }

  const bucket = process.env[config.bucketEnv] || config.fallback;
  const ttl = Number(process.env.SIGNED_URL_TTL_SECONDS || 300);
  const safeName = opts.filename.replace(/[^a-zA-Z0-9._-]/g, "_");
  const folder = opts.folder || opts.userId;
  const storagePath = `${folder}/${Date.now()}-${safeName}`;

  const admin = createAdminClient();
  const { data, error } = await admin.storage.from(bucket).createSignedUploadUrl(storagePath);
  if (error || !data?.signedUrl) {
    throw new ApiError(500, "upload_url_failed", error?.message || "Could not create upload URL");
  }

  return {
    upload_url: data.signedUrl,
    storage_path: storagePath,
    bucket,
    expires_in: ttl,
    token: data.token,
  };
}
