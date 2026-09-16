import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { isSchemaError } from "@/lib/schema";

/** PYQ subject overview — same curriculum tree as practice. */
export async function GET() {
  try {
    const { supabase } = await requireProfile();
    const full = await supabase
      .from("subjects")
      .select("id, name, slug, chapter_count_estimate, question_count_estimate, blurb")
      .order("name");
    const subjectsRes =
      full.error && isSchemaError(full.error)
        ? await supabase.from("subjects").select("id, name, slug").order("name")
        : full;
    if (subjectsRes.error) throw subjectsRes.error;

    const enriched = [];
    for (const s of subjectsRes.data ?? []) {
      const { count: chapters } = await supabase
        .from("chapters")
        .select("id", { count: "exact", head: true })
        .eq("subject_id", s.id);
      const { count: pyqs } = await supabase
        .from("questions")
        .select("id", { count: "exact", head: true })
        .eq("subject_id", s.id)
        .in("exam", ["jee_main", "neet", "jee_adv"]);
      enriched.push({
        ...s,
        chapters: chapters ?? 0,
        pyq_count: pyqs ?? 0,
      });
    }

    return json({ subjects: enriched });
  } catch (err) {
    return handleError(err);
  }
}
