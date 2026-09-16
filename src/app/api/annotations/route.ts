import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { ApiError } from "@/lib/types";

/**
 * Interactive Book Reader annotations for Practice / PYQ / Quiz / Test sets.
 * source_type + source_id identify the question set (e.g. test id / chapter tier).
 */
const schema = z.object({
  source_type: z.enum(["practice", "pyq", "quiz", "test", "originals", "ncert"]),
  source_id: z.string().uuid(),
  page_number: z.number().int().positive().default(1),
  annotation_type: z.enum(["highlight", "draw", "note"]),
  color: z.string().min(1).max(32).default("#FDE68A"),
  payload: z.record(z.unknown()).default({}),
  book_id: z.string().uuid().optional().nullable(),
});

export async function GET(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    const url = new URL(req.url);
    const sourceType = url.searchParams.get("source_type");
    const sourceId = url.searchParams.get("source_id");
    if (!sourceType || !sourceId) {
      throw new ApiError(400, "params_required", "source_type and source_id required");
    }

    const { data, error } = await supabase
      .from("book_annotations")
      .select("*")
      .eq("user_id", profile.id)
      .eq("source_type", sourceType)
      .eq("source_id", sourceId)
      .order("page_number");
    return json({ annotations: error ? [] : data ?? [] });
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    const body = schema.parse(await req.json());
    const { data, error } = await supabase
      .from("book_annotations")
      .insert({
        user_id: profile.id,
        source_type: body.source_type,
        source_id: body.source_id,
        book_id: body.book_id ?? null,
        page_number: body.page_number,
        annotation_type: body.annotation_type,
        color: body.color,
        payload: body.payload,
      })
      .select("*")
      .single();
    if (error) throw error;
    return json({ annotation: data }, 201);
  } catch (err) {
    return handleError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    const id = new URL(req.url).searchParams.get("id");
    if (!id) throw new ApiError(400, "id_required", "id required");
    const { error } = await supabase
      .from("book_annotations")
      .delete()
      .eq("id", id)
      .eq("user_id", profile.id);
    if (error) throw error;
    return json({ deleted: true });
  } catch (err) {
    return handleError(err);
  }
}
