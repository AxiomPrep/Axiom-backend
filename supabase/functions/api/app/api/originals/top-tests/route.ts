import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";

export async function GET() {
  try {
    const { supabase } = await requireProfile();
    const rich = await supabase
      .from("tests")
      .select(
        "id, title, type, exam_pattern, total_marks, duration_sec, subject_id, question_ids, is_fst"
      )
      .eq("is_published", true)
      .eq("is_fst", true)
      .order("title");
    const fallback = rich.error
      ? await supabase
          .from("tests")
          .select("id, title, type, duration_sec, subject_id, question_ids")
          .eq("is_published", true)
          .eq("type", "mock")
          .order("title")
      : rich;
    const data = (fallback.error ? [] : fallback.data ?? []) as Array<{
      id: string;
      title: string;
      duration_sec: number;
      question_ids?: string[];
      exam_pattern?: string;
      total_marks?: number;
    }>;

    return json({
      headline: "Full-fledged mock tests designed strictly on the latest NTA/JAB patterns.",
      tests: data.map((t) => ({
        id: t.id,
        title: t.title,
        exam_pattern: t.exam_pattern,
        total_marks: t.total_marks,
        duration_sec: t.duration_sec,
        question_count: (t.question_ids || []).length,
      })),
    });
  } catch (err) {
    return handleError(err);
  }
}
