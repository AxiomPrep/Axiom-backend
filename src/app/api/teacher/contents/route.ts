import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { enqueueRagJob } from "@/lib/rag/queue";
import { ApiError } from "@/lib/types";

const createSchema = z.object({
  batch_id: z.string().uuid().optional().nullable(),
  chapter_id: z.string().uuid().optional().nullable(),
  type: z.enum(["video", "note_pdf", "original"]),
  title: z.string().min(2).max(200),
  description: z.string().max(2000).optional().nullable(),
  storage_path: z.string().min(1).optional().nullable(),
  external_url: z.string().url().optional().nullable(),
  duration_sec: z.number().int().positive().optional().nullable(),
  is_free_preview: z.boolean().optional(),
  is_published: z.boolean().optional(),
  sort_order: z.number().int().optional(),
});

export async function GET() {
  try {
    const { supabase, profile } = await requireRole(["teacher", "admin"]);
    let q = supabase.from("contents").select("*").order("created_at", { ascending: false });
    if (profile.role === "teacher") q = q.eq("teacher_id", profile.id);
    const { data, error } = await q;
    if (error) throw error;
    return json({ contents: data ?? [] });
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    const { supabase, profile } = await requireRole(["teacher", "admin"]);
    const body = createSchema.parse(await req.json());

    if (!body.storage_path && !body.external_url) {
      throw new ApiError(400, "file_required", "storage_path or external_url required");
    }

    if (profile.role === "teacher") {
      await supabase.from("teachers").upsert({ id: profile.id }, { onConflict: "id" });
    }

    const { data, error } = await supabase
      .from("contents")
      .insert({
        ...body,
        teacher_id: profile.id,
      })
      .select("*")
      .single();
    if (error) throw error;

    let ragJobId: string | null = null;
    if (data.type === "note_pdf" || data.description) {
      const job = await enqueueRagJob("index_content", { content_id: data.id });
      ragJobId = job.id;
    }

    return json({ content: data, rag_job_id: ragJobId }, 201);
  } catch (err) {
    return handleError(err);
  }
}
