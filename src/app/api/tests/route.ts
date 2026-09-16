import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";

export async function GET(req: Request) {
  try {
    const { supabase } = await requireProfile();
    const type = new URL(req.url).searchParams.get("type");
    let q = supabase.from("tests").select("*").eq("is_published", true).order("created_at", {
      ascending: false,
    });
    if (type) q = q.eq("type", type);
    const { data, error } = await q;
    if (error) throw error;
    return json({
      tests: (data ?? []).map((t) => ({
        ...t,
        question_count: (t.question_ids || []).length,
        question_ids: undefined,
      })),
    });
  } catch (err) {
    return handleError(err);
  }
}
