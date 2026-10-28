import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { ApiError } from "@/lib/types";
import { isSchemaError, rowsOrEmpty } from "@/lib/schema";

type Ctx = { params: Promise<{ slug: string; classLevel: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { slug, classLevel } = await ctx.params;
    if (classLevel !== "11" && classLevel !== "12") {
      throw new ApiError(400, "invalid_class", "class must be 11 or 12");
    }
    const { supabase } = await requireProfile();
    const { data: subject, error } = await supabase
      .from("subjects")
      .select("id, name, slug")
      .eq("slug", slug)
      .single();
    if (error || !subject) throw new ApiError(404, "subject_not_found", "Subject not found");

    const rich = await supabase
      .from("chapters")
      .select("id, title, sort_order, unit_name, question_count_estimate, chapter_exam_stats(*)")
      .eq("subject_id", subject.id)
      .eq("class_level", classLevel)
      .order("sort_order");
    let chapters = rich.data;
    let chErr = rich.error;
    if (chErr && isSchemaError(chErr)) {
      const byClass = await supabase
        .from("chapters")
        .select("id, title, sort_order")
        .eq("subject_id", subject.id)
        .eq("class_level", classLevel)
        .order("sort_order");
      if (byClass.error && isSchemaError(byClass.error)) {
        const all = await supabase
          .from("chapters")
          .select("id, title, sort_order")
          .eq("subject_id", subject.id)
          .order("sort_order");
        chapters = all.data as typeof chapters;
        chErr = all.error;
      } else {
        chapters = byClass.data as typeof chapters;
        chErr = byClass.error;
      }
    }
    const list = rowsOrEmpty(chErr, chapters as Array<Record<string, unknown>> | null);

    return json({
      subject,
      class_level: classLevel,
      chapters: list.map((c) => {
        const stats = Array.isArray(c.chapter_exam_stats)
          ? c.chapter_exam_stats[0]
          : c.chapter_exam_stats;
        return {
          id: c.id,
          title: c.title,
          sort_order: c.sort_order,
          unit_name: c.unit_name ?? null,
          question_count_estimate: c.question_count_estimate ?? 0,
          exam_counts: {
            jee_mains: (stats as { jee_mains_count?: number } | undefined)?.jee_mains_count ?? 0,
            neet: (stats as { neet_count?: number } | undefined)?.neet_count ?? 0,
            jee_adv: (stats as { jee_adv_count?: number } | undefined)?.jee_adv_count ?? 0,
          },
        };
      }),
    });
  } catch (err) {
    return handleError(err);
  }
}
