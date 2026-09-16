import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { TIER_META } from "@/lib/product";
import { isSchemaError } from "@/lib/schema";

export async function GET() {
  try {
    const { supabase } = await requireProfile();
    const full = await supabase
      .from("subjects")
      .select("id, name, slug, chapter_count_estimate, question_count_estimate, blurb")
      .order("name");
    const subjectsRes = full.error && isSchemaError(full.error)
      ? await supabase.from("subjects").select("id, name, slug").order("name")
      : full;
    if (subjectsRes.error) throw subjectsRes.error;

    const enriched = [];
    for (const s of subjectsRes.data ?? []) {
      const { count: chapterCount } = await supabase
        .from("chapters")
        .select("id", { count: "exact", head: true })
        .eq("subject_id", s.id);
      const { count: qCount } = await supabase
        .from("questions")
        .select("id", { count: "exact", head: true })
        .eq("subject_id", s.id);
      const c11q = await supabase
        .from("chapters")
        .select("id", { count: "exact", head: true })
        .eq("subject_id", s.id)
        .eq("class_level", "11");
      const c12q = await supabase
        .from("chapters")
        .select("id", { count: "exact", head: true })
        .eq("subject_id", s.id)
        .eq("class_level", "12");
      const c11 = c11q.error && isSchemaError(c11q.error) ? chapterCount : c11q.count;
      const c12 = c12q.error && isSchemaError(c12q.error) ? 0 : c12q.count;

      enriched.push({
        ...s,
        chapters: chapterCount ?? 0,
        questions: qCount ?? 0,
        class_11_chapters: c11 ?? 0,
        class_12_chapters: c12 ?? 0,
      });
    }

    return json({
      subjects: enriched,
      trust_stats: {
        students_learning: "50K+",
        chapters: "12K+",
        questions_practiced: "1.5M+",
      },
      tiers: TIER_META,
    });
  } catch (err) {
    return handleError(err);
  }
}
