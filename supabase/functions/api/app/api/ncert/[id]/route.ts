import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { createSignedContentUrl } from "@/lib/content";
import { logStudyActivity } from "@/lib/engagement";
import { handleError, json } from "@/lib/http";
import { ApiError } from "@/lib/types";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const { supabase, profile } = await requireProfile();

    const { data: book, error } = await supabase
      .from("ncert_books")
      .select("*, subjects(id, name, slug)")
      .eq("id", id)
      .eq("is_published", true)
      .single();
    if (error || !book) throw new ApiError(404, "not_found", "NCERT book not found");

    const { data: prehighlights } = await supabase
      .from("ncert_prehighlights")
      .select("*")
      .eq("book_id", id)
      .order("page_number");

    const { data: annotations } = await supabase
      .from("book_annotations")
      .select("*")
      .eq("user_id", profile.id)
      .eq("source_type", "ncert")
      .eq("book_id", id)
      .order("page_number");

    let read_url: string | null = book.external_url;
    if (!read_url && book.storage_path) {
      const signed = await createSignedContentUrl(book.storage_path);
      read_url = signed.url;
    }

    await logStudyActivity(supabase, {
      userId: profile.id,
      subjectId: book.subject_id,
      activityType: "ncert",
      label: `Opened ${book.title}`,
      meta: { book_id: id },
    }).catch(() => null);

    return json({
      book: { ...book, storage_path: undefined },
      read_url,
      prehighlights: prehighlights ?? [],
      annotations: annotations ?? [],
    });
  } catch (err) {
    return handleError(err);
  }
}

const annotationSchema = z.object({
  page_number: z.number().int().positive(),
  annotation_type: z.enum(["highlight", "draw", "note"]),
  color: z.string().min(1).max(32).default("#FDE68A"),
  payload: z.record(z.unknown()).default({}),
});

/** Save student annotation on this NCERT book */
export async function POST(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const { supabase, profile } = await requireProfile();
    const body = annotationSchema.parse(await req.json());

    const { data: book } = await supabase
      .from("ncert_books")
      .select("id")
      .eq("id", id)
      .maybeSingle();
    if (!book) throw new ApiError(404, "not_found", "NCERT book not found");

    const { data, error } = await supabase
      .from("book_annotations")
      .insert({
        user_id: profile.id,
        source_type: "ncert",
        source_id: id,
        book_id: id,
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
