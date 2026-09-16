import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";

export async function GET(req: Request) {
  try {
    const { supabase } = await requireProfile();
    const url = new URL(req.url);
    const subjectId = url.searchParams.get("subject_id");
    const classLevel = url.searchParams.get("class");

    let q = supabase
      .from("top_modules")
      .select("*, subjects(name, slug), chapters(title, class_level)")
      .eq("is_published", true)
      .order("sort_order");
    if (subjectId) q = q.eq("subject_id", subjectId);
    if (classLevel === "11" || classLevel === "12") q = q.eq("class_level", classLevel);

    const { data, error } = await q;
    return json({ modules: error ? [] : data ?? [] });
  } catch (err) {
    return handleError(err);
  }
}
