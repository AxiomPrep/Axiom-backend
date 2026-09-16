import { createSignedContentUrl } from "@/lib/content";
import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";

export async function GET(req: Request) {
  try {
    const { supabase } = await requireProfile();
    const url = new URL(req.url);
    const kind = url.searchParams.get("kind");
    const subjectId = url.searchParams.get("subject_id");
    const chapterId = url.searchParams.get("chapter_id");

    let q = supabase
      .from("important_tools")
      .select("*")
      .eq("is_published", true)
      .order("sort_order");
    if (kind) q = q.eq("kind", kind);
    if (subjectId) q = q.eq("subject_id", subjectId);
    if (chapterId) q = q.eq("chapter_id", chapterId);

    const { data, error } = await q;
    if (error) {
      return json({
        tools: [],
        kinds: [
          "mindmap",
          "short_notes",
          "formula_sheet",
          "full_notes",
          "important_laws",
          "important_methods",
          "important_reactions",
          "roadmap_problems",
          "biology_diagrams",
        ],
      });
    }

    const tools = [];
    for (const row of data ?? []) {
      let read_url: string | null = row.external_url ?? null;
      if (!read_url && row.storage_path) {
        try {
          const signed = await createSignedContentUrl(row.storage_path);
          read_url = signed.url;
        } catch {
          read_url = null;
        }
      }
      tools.push({ ...row, storage_path: undefined, read_url });
    }

    return json({
      tools,
      kinds: [
        "mindmap",
        "short_notes",
        "formula_sheet",
        "full_notes",
        "important_laws",
        "important_methods",
        "important_reactions",
        "roadmap_problems",
        "biology_diagrams",
      ],
    });
  } catch (err) {
    return handleError(err);
  }
}
