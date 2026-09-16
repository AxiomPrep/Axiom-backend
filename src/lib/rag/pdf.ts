import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError } from "@/lib/types";

export async function extractPdfTextFromStorage(storagePath: string): Promise<string> {
  const bucket = process.env.CONTENT_BUCKET || "axiom-content";
  const admin = createAdminClient();
  const { data, error } = await admin.storage.from(bucket).download(storagePath);
  if (error || !data) {
    throw new ApiError(404, "pdf_not_found", error?.message || "Could not download PDF");
  }

  const buffer = Buffer.from(await data.arrayBuffer());
  // pdf-parse is CommonJS; dynamic import keeps Next edge-safe for other routes
  const pdfParse = (await import("pdf-parse")).default as (buf: Buffer) => Promise<{ text: string }>;
  const parsed = await pdfParse(buffer);
  const text = (parsed.text || "").replace(/\s+\n/g, "\n").trim();
  if (!text || text.length < 20) {
    throw new ApiError(400, "pdf_empty", "PDF has no extractable text");
  }
  return text;
}
