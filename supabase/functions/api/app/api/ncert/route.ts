import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { rowsOrEmpty } from "@/lib/schema";
import { ApiError } from "@/lib/types";

/** NCERT shelf — covers by subject */
export async function GET(req: Request) {
  try {
    const { supabase } = await requireProfile();
    const subjectId = new URL(req.url).searchParams.get("subject_id");

    let q = supabase
      .from("ncert_books")
      .select("*, subjects(id, name, slug)")
      .eq("is_published", true)
      .order("sort_order");
    if (subjectId) q = q.eq("subject_id", subjectId);

    const { data, error } = await q;
    return json({ books: rowsOrEmpty(error, data) });
  } catch (err) {
    return handleError(err);
  }
}
