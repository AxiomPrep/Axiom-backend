import { requireProfile } from "@/lib/auth";
import { assertFeature } from "@/lib/entitlements";
import { handleError, json } from "@/lib/http";

export async function GET(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    const { searchParams } = new URL(req.url);

    const subjectId = searchParams.get("subject_id");
    const chapterId = searchParams.get("chapter_id");
    const year = searchParams.get("year");
    const exam = searchParams.get("exam");
    const difficulty = searchParams.get("difficulty");
    const purpose = searchParams.get("purpose") || "practice"; // practice | pyq
    const limit = Math.min(Number(searchParams.get("limit") || 20), 100);

    await assertFeature(supabase, profile.id, purpose === "pyq" ? "pyq" : "practice");

    let q = supabase
      .from("questions")
      .select(
        "id, subject_id, chapter_id, type, stem, options, difficulty, year, exam, is_premium"
      )
      .limit(limit);

    if (subjectId) q = q.eq("subject_id", subjectId);
    if (chapterId) q = q.eq("chapter_id", chapterId);
    if (year) q = q.eq("year", Number(year));
    if (exam) q = q.eq("exam", exam);
    if (difficulty) q = q.eq("difficulty", difficulty);
    if (purpose === "pyq") q = q.not("year", "is", null);
    if (purpose === "practice") q = q.eq("exam", "practice");

    const { data, error } = await q;
    if (error) throw error;

    // never leak correct_answer before submit
    return json({ questions: data ?? [] });
  } catch (err) {
    return handleError(err);
  }
}
