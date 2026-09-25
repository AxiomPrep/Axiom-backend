import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError } from "@/lib/types";

export type UploadKind = "content" | "proctoring";

const ALLOWED: Record<UploadKind, { bucketEnv: string; fallback: string; extensions: string[] }> = {
  content: {
    bucketEnv: "CONTENT_BUCKET",
    fallback: "axiom-content",
    extensions: ["pdf", "mp4", "webm", "png", "jpg", "jpeg", "webp", "xls", "xlsx", "csv"],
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

export async function uploadContentBytes(opts: {
  userId: string;
  filename: string;
  bytes: ArrayBuffer | Uint8Array;
  contentType?: string;
  folder?: string;
}) {
  const config = ALLOWED.content;
  const ext = opts.filename.split(".").pop()?.toLowerCase() || "";
  if (!config.extensions.includes(ext)) {
    throw new ApiError(400, "invalid_extension", `Allowed: ${config.extensions.join(", ")}`);
  }

  const bucket = process.env[config.bucketEnv] || config.fallback;
  const safeName = opts.filename.replace(/[^a-zA-Z0-9._-]/g, "_");
  const folder = opts.folder || `admin/${opts.userId}`;
  const storagePath = `${folder}/${Date.now()}-${safeName}`;
  const body = opts.bytes instanceof Uint8Array ? opts.bytes : new Uint8Array(opts.bytes);

  const admin = createAdminClient();
  const { error } = await admin.storage.from(bucket).upload(storagePath, body, {
    contentType: opts.contentType || mimeForExt(ext),
    upsert: false,
  });
  if (error) {
    throw new ApiError(500, "upload_failed", error.message);
  }

  return { storage_path: storagePath, bucket };
}

function mimeForExt(ext: string) {
  if (ext === "pdf") return "application/pdf";
  if (ext === "xlsx") return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  if (ext === "xls") return "application/vnd.ms-excel";
  if (ext === "csv") return "text/csv";
  if (ext === "mp4") return "video/mp4";
  if (ext === "png") return "image/png";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "webp") return "image/webp";
  return "application/octet-stream";
}
