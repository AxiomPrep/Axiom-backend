import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveTeacherId } from "@/lib/faculty";
import { ApiError } from "@/lib/types";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, ctx: Ctx) {
  try {
    await requireProfile();
    const { id } = await ctx.params;
    const teacherId = await resolveTeacherId(id);
    if (!teacherId) throw new ApiError(404, "teacher_not_found", "Teacher not found");
    const admin = createAdminClient();
    const classLevel = new URL(req.url).searchParams.get("class");

    const { data: teacher } = await admin.from("teachers").select("*").eq("id", teacherId).single();
    if (!teacher) throw new ApiError(404, "teacher_not_found", "Teacher not found");

    const { data: profile } = await admin
      .from("profiles")
      .select("full_name, avatar_url, email")
      .eq("id", teacherId)
      .maybeSingle();

    let contentsQ = admin
      .from("contents")
      .select("id, title, type, module, chapter_id, class_level, duration_sec, is_published, sort_order, chapters(title)")
      .eq("teacher_id", teacherId)
      .eq("is_published", true)
      .order("sort_order");
    if (classLevel === "11" || classLevel === "12") {
      contentsQ = contentsQ.eq("class_level", classLevel);
    }
    let { data: contents, error } = await contentsQ;
    if (error) {
      const fallback = await admin
        .from("contents")
        .select("id, title, type, chapter_id, duration_sec, is_published, sort_order")
        .eq("teacher_id", teacherId)
        .eq("is_published", true)
        .order("sort_order");
      contents = fallback.data as typeof contents;
    }

    const popular = (contents ?? []).filter((c) => c.module === "lectures" || c.type === "video").slice(0, 6);

    const byChapter: Record<string, { chapter_id: string; title: string; videos: number; pdfs: number }> = {};
    for (const c of contents ?? []) {
      if (!c.chapter_id) continue;
      const title = (c.chapters as { title?: string } | null)?.title || c.chapter_id.slice(0, 8);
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
      teacher: { ...teacher, full_name: profile?.full_name, email: profile?.email, avatar_url: profile?.avatar_url },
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
