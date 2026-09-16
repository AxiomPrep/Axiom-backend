import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { ApiError } from "@/lib/types";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const { supabase } = await requireProfile();
    const url = new URL(req.url);
    const classLevel = url.searchParams.get("class");

    const { data: teacher, error } = await supabase
      .from("teachers")
      .select("*, profiles:profiles!teachers_id_fkey(full_name, avatar_url, email)")
      .eq("id", id)
      .single();

    let teacherRow = teacher;
    if (error || !teacher) {
      const fallback = await supabase.from("teachers").select("*").eq("id", id).single();
      if (fallback.error || !fallback.data) {
        throw new ApiError(404, "teacher_not_found", "Teacher not found");
      }
      teacherRow = fallback.data;
    }

    let contentsQ = supabase
      .from("contents")
      .select(
        "id, title, type, module, chapter_id, class_level, duration_sec, is_published, sort_order, chapters(title)"
      )
      .eq("teacher_id", id)
      .eq("is_published", true)
      .order("sort_order");
    if (classLevel === "11" || classLevel === "12") {
      contentsQ = contentsQ.eq("class_level", classLevel);
    }
    const { data: contents } = await contentsQ;

    const popular = (contents ?? []).filter((c) => c.module === "lectures").slice(0, 6);

    const byChapter: Record<
      string,
      { chapter_id: string; title: string; videos: number; pdfs: number }
    > = {};
    for (const c of contents ?? []) {
      if (!c.chapter_id) continue;
      const title =
        (c.chapters as { title?: string } | null)?.title ||
        c.chapter_id.slice(0, 8);
      if (!byChapter[c.chapter_id]) {
        byChapter[c.chapter_id] = { chapter_id: c.chapter_id, title, videos: 0, pdfs: 0 };
      }
      if (c.type === "note_pdf" || c.module === "notes_pdf" || c.module === "important_pdfs") {
        byChapter[c.chapter_id].pdfs += 1;
      } else {
        byChapter[c.chapter_id].videos += 1;
      }
    }

    return json({
      teacher: teacherRow,
      popular_content: popular,
      chapters: Object.values(byChapter),
      modules: [
        "lectures",
        "problem_solving",
        "pyqs_solving",
        "one_shots",
        "revision",
        "notes_pdf",
        "important_pdfs",
      ],
    });
  } catch (err) {
    return handleError(err);
  }
}
