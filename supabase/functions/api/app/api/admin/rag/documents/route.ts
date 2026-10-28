import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { handleError, json } from "@/lib/http";
import { enqueueRagJob } from "@/lib/rag/queue";

const createSchema = z.object({
  title: z.string().min(2).max(200),
  text: z.string().min(20).optional(),
  storage_path: z.string().min(1).optional(),
  subject_id: z.string().uuid().optional().nullable(),
  chapter_id: z.string().uuid().optional().nullable(),
});

export async function GET() {
  try {
    await requireRole(["admin"]);
    const admin = createAdminClient();
    const [{ data: documents, error }, { data: jobs }] = await Promise.all([
      admin
        .from("rag_documents")
        .select(
          "id, source_type, source_id, subject_id, chapter_id, title, status, error_message, created_at, updated_at"
        )
        .order("updated_at", { ascending: false })
        .limit(100),
      admin
        .from("rag_jobs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(50),
    ]);
    if (error) throw error;
    return json({ documents: documents ?? [], jobs: jobs ?? [] });
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    await requireRole(["admin"]);
    const body = createSchema.parse(await req.json());

    if (body.storage_path) {
      const job = await enqueueRagJob("index_pdf", {
        title: body.title,
        storage_path: body.storage_path,
        subject_id: body.subject_id,
        chapter_id: body.chapter_id,
      });
      return json({ queued: true, rag_job_id: job.id }, 202);
    }

    if (!body.text) {
      return json({ error: "text or storage_path required" }, 400);
    }

    const job = await enqueueRagJob("index_text", {
      title: body.title,
      text: body.text,
      subject_id: body.subject_id,
      chapter_id: body.chapter_id,
    });
    return json({ queued: true, rag_job_id: job.id }, 202);
  } catch (err) {
    return handleError(err);
  }
}
