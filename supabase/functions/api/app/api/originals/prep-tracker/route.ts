import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";

export async function GET(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    const url = new URL(req.url);
    const subjectId = url.searchParams.get("subject_id");
    const classLevel = url.searchParams.get("class");

    let chaptersQ = supabase
      .from("chapters")
      .select("id, title, subject_id, sort_order")
      .order("sort_order");
    if (subjectId) chaptersQ = chaptersQ.eq("subject_id", subjectId);
    if (classLevel === "11" || classLevel === "12") {
      /* class_level may be missing on older DBs; ignore filter then */
    }

    const { data: chapters, error } = await chaptersQ;
    if (error) throw error;

    const { data: progress } = await supabase
      .from("progress")
      .select("*")
      .eq("user_id", profile.id);
    const byChapter = new Map((progress ?? []).map((p) => [p.chapter_id, p]));

    const rows = (chapters ?? []).map((ch) => {
      const p = byChapter.get(ch.id);
      const lecturesDone = p?.lectures_done ?? 0;
      const lecturesTotal = Math.max(p?.lectures_total ?? 0, lecturesDone);
      const practiceStatus = p?.practice_status ?? "pending";
      const pyqStatus = p?.pyq_status ?? "pending";
      const lecturePct = lecturesTotal ? lecturesDone / lecturesTotal : lecturesDone > 0 ? 1 : 0;
      const practicePct = practiceStatus === "done" ? 1 : practiceStatus === "in_progress" ? 0.5 : 0;
      const pyqPct = pyqStatus === "done" ? 1 : pyqStatus === "in_progress" ? 0.5 : 0;
      const completion = Math.round(((lecturePct + practicePct + pyqPct) / 3) * 1000) / 10;

      return {
        chapter_id: ch.id,
        title: ch.title,
        subject: null,
        class_level: null,
        completion_pct: p?.completion_pct || completion,
        lectures: {
          status: lecturesDone <= 0 ? "pending" : lecturesDone >= lecturesTotal && lecturesTotal > 0 ? "done" : "pending",
          done: lecturesDone,
          total: lecturesTotal,
        },
        practice: { status: practiceStatus },
        pyqs: { status: pyqStatus },
      };
    });

    return json({ tracker: rows });
  } catch (err) {
    return handleError(err);
  }
}
