import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";

export async function GET(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    const source = new URL(req.url).searchParams.get("source"); // practice|pyq|quiz|module|test

    let q = supabase
      .from("question_attempts")
      .select(
        "id, source, source_id, selected_answer, is_correct, time_spent_ms, properly_completed, answered_at, questions(id, stem, chapter_id, subject_id, explanation, correct_answer, difficulty, exam)"
      )
      .eq("user_id", profile.id)
      .eq("is_correct", false)
      .order("answered_at", { ascending: false })
      .limit(200);
    if (source) q = q.eq("source", source);

    const { data, error } = await q;
    if (error) {
      return json({
        mistakes: [],
        by_source: {
          test_mistakes: [],
          quiz_test_mistakes: [],
          module_mistakes: [],
          practice_mistakes: [],
          pyq_mistakes: [],
        },
        total: 0,
      });
    }

    const grouped = {
      test: [] as typeof data,
      quiz: [] as typeof data,
      module: [] as typeof data,
      practice: [] as typeof data,
      pyq: [] as typeof data,
      custom: [] as typeof data,
    };
    for (const row of data ?? []) {
      const key = row.source as keyof typeof grouped;
      if (grouped[key]) grouped[key].push(row);
    }

    return json({
      mistakes: data ?? [],
      by_source: {
        test_mistakes: grouped.test,
        quiz_test_mistakes: grouped.quiz,
        module_mistakes: grouped.module,
        practice_mistakes: grouped.practice,
        pyq_mistakes: grouped.pyq,
      },
      total: (data ?? []).length,
    });
  } catch (err) {
    return handleError(err);
  }
}
