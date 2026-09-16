import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";

export async function GET() {
  try {
    const { supabase } = await requireProfile();
    const { data, error } = await supabase
      .from("study_sequences")
      .select("*")
      .eq("is_published", true)
      .order("sort_order");
    return json({ sequences: error ? [] : data ?? [] });
  } catch (err) {
    return handleError(err);
  }
}
