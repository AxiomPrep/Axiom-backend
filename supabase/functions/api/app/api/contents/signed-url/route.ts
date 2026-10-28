import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { createSignedContentUrl } from "@/lib/content";
import { userHasBatchAccess, userHasFeature } from "@/lib/entitlements";
import { handleError, json } from "@/lib/http";
import { ApiError } from "@/lib/types";

const schema = z.object({
  content_id: z.string().uuid(),
});

export async function POST(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    const { content_id } = schema.parse(await req.json());

    const { data: content, error } = await supabase
      .from("contents")
      .select("*")
      .eq("id", content_id)
      .eq("is_published", true)
      .single();
    if (error || !content) throw new ApiError(404, "not_found", "Content not found");

    let allowed = content.is_free_preview;
    if (!allowed) {
      allowed = await userHasFeature(supabase, profile.id, "premium");
    }
    if (!allowed && content.batch_id) {
      allowed = await userHasBatchAccess(supabase, profile.id, content.batch_id);
    }
    if (!allowed) {
      throw new ApiError(402, "payment_required", "Upgrade to access this content");
    }

    if (content.external_url) {
      return json({ url: content.external_url, expiresIn: null, source: "external" });
    }
    if (!content.storage_path) {
      throw new ApiError(404, "file_missing", "No file attached");
    }

    const signed = await createSignedContentUrl(content.storage_path);

    if (content.chapter_id) {
      const field = content.type === "video" ? "videos_watched" : "notes_opened";
      const { data: existing } = await supabase
        .from("progress")
        .select("*")
        .eq("user_id", profile.id)
        .eq("chapter_id", content.chapter_id)
        .maybeSingle();

      if (existing) {
        await supabase
          .from("progress")
          .update({
            [field]: Number(existing[field as "videos_watched" | "notes_opened"] || 0) + 1,
            last_activity_at: new Date().toISOString(),
          })
          .eq("id", existing.id);
      } else {
        await supabase.from("progress").insert({
          user_id: profile.id,
          chapter_id: content.chapter_id,
          [field]: 1,
        });
      }
    }

    return json({ ...signed, source: "storage", content_id });
  } catch (err) {
    return handleError(err);
  }
}
