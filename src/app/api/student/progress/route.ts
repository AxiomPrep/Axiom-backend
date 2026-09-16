import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { ApiError } from "@/lib/types";

const writeSchema = z.object({
  chapter_id: z.string().uuid(),
  event: z.enum(["video_watched", "note_opened", "question_attempted"]),
  increment: z.number().int().positive().max(50).default(1),
});

export async function GET() {
  try {
    const { supabase, profile } = await requireProfile();
    const { data, error } = await supabase
      .from("progress")
      .select("*, chapters(id, title, subject_id, subjects(name, slug))")
      .eq("user_id", profile.id)
      .order("last_activity_at", { ascending: false });
    if (error) throw error;
    return json({ progress: data ?? [] });
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    const body = writeSchema.parse(await req.json());

    const { data: chapter, error: chapterError } = await supabase
      .from("chapters")
      .select("id")
      .eq("id", body.chapter_id)
      .maybeSingle();
    if (chapterError || !chapter) {
      throw new ApiError(404, "chapter_not_found", "Chapter not found");
    }

    const field =
      body.event === "video_watched"
        ? "videos_watched"
        : body.event === "note_opened"
          ? "notes_opened"
          : "questions_attempted";

    const { data: existing } = await supabase
      .from("progress")
      .select("*")
      .eq("user_id", profile.id)
      .eq("chapter_id", body.chapter_id)
      .maybeSingle();

    if (existing) {
      const { data, error } = await supabase
        .from("progress")
        .update({
          [field]: Number(existing[field] || 0) + body.increment,
          last_activity_at: new Date().toISOString(),
        })
        .eq("id", existing.id)
        .select("*")
        .single();
      if (error) throw error;
      return json({ progress: data });
    }

    const { data, error } = await supabase
      .from("progress")
      .insert({
        user_id: profile.id,
        chapter_id: body.chapter_id,
        [field]: body.increment,
      })
      .select("*")
      .single();
    if (error) throw error;
    return json({ progress: data }, 201);
  } catch (err) {
    return handleError(err);
  }
}
