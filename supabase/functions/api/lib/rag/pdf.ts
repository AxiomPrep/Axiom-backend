import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError } from "@/lib/types";

export async function extractPdfTextFromStorage(storagePath: string): Promise<string> {
  const bucket = process.env.CONTENT_BUCKET || "axiom-content";
  const admin = createAdminClient();
  const { data, error } = await admin.storage.from(bucket).download(storagePath);
  if (error || !data) {
    throw new ApiError(404, "pdf_not_found", error?.message || "Could not download PDF");
  }

  const bytes = new Uint8Array(await data.arrayBuffer());
  const text = (await extractPdfText(bytes)).replace(/\s+\n/g, "\n").trim();
  if (!text || text.length < 20) {
    throw new ApiError(400, "pdf_empty", "PDF has no extractable text");
  }
  return text;
}

async function extractPdfText(bytes: Uint8Array): Promise<string> {
  try {
    const { Buffer } = await import("node:buffer");
    const mod = await import("pdf-parse");
    const pdfParse = ((mod as { default?: unknown }).default || mod) as (buf: Buffer) => Promise<{ text: string }>;
    const parsed = await pdfParse(Buffer.from(bytes));
    return parsed.text || "";
  } catch {
    const mod = await import("unpdf");
    const extractText = (mod as { extractText: (data: Uint8Array) => Promise<{ text: string | string[] }> }).extractText;
    const parsed = await extractText(bytes);
    const text = parsed.text;
    return Array.isArray(text) ? text.join("\n") : String(text || "");
  }
}
