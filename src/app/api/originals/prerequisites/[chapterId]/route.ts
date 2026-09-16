import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { ApiError } from "@/lib/types";

type Ctx = { params: Promise<{ chapterId: string }> };

type ChapterRef = { id: string; title: string; class_level: string | null };

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { chapterId } = await ctx.params;
    const { supabase } = await requireProfile();

    const rich = await supabase
      .from("chapters")
      .select("id, title, subject_id, class_level")
      .eq("id", chapterId)
      .single();
    const chapterRes = rich.error
      ? await supabase.from("chapters").select("id, title, subject_id").eq("id", chapterId).single()
      : rich;
    if (chapterRes.error || !chapterRes.data) throw new ApiError(404, "chapter_not_found", "Chapter not found");
    const chapter = chapterRes.data as { id: string; title: string; subject_id: string; class_level?: string | null };

    const { data: prereqs, error: pErr } = await supabase
      .from("chapter_prerequisites")
      .select("sort_order, prerequisite_chapter_id")
      .eq("chapter_id", chapterId)
      .order("sort_order");
    if (pErr) {
      return json({
        target: chapter,
        message: "Ensure your basics are strong before diving into complex chapters.",
        sequence: [{ sort_order: 1, chapter: { id: chapter.id, title: chapter.title, class_level: chapter.class_level ?? null } }],
      });
    }

    const sequence: Array<{ sort_order: number; chapter: ChapterRef }> = [];
    for (const p of prereqs ?? []) {
      const { data: ch } = await supabase
        .from("chapters")
        .select("id, title")
        .eq("id", p.prerequisite_chapter_id)
        .maybeSingle();
      sequence.push({
        sort_order: p.sort_order,
        chapter: {
          id: p.prerequisite_chapter_id,
          title: ch?.title ?? "Unknown",
          class_level: null,
        },
      });
    }

    sequence.push({
      sort_order: sequence.length + 1,
      chapter: {
        id: chapter.id,
        title: chapter.title,
        class_level: chapter.class_level ?? null,
      },
    });

    return json({
      target: chapter,
      message: "Ensure your basics are strong before diving into complex chapters.",
      sequence,
    });
  } catch (err) {
    return handleError(err);
  }
}
