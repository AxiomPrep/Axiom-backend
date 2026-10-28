import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { enqueueRagJob } from "@/lib/rag/queue";

const schema = z.object({
  source_type: z.enum(["content", "question"]),
  source_id: z.string().uuid(),
});

export async function POST(req: Request) {
  try {
    await requireRole(["admin"]);
    const body = schema.parse(await req.json());

    const job =
      body.source_type === "question"
        ? await enqueueRagJob("index_question", { question_id: body.source_id })
        : await enqueueRagJob("index_content", { content_id: body.source_id });

    return json({ queued: true, rag_job_id: job.id }, 202);
  } catch (err) {
    return handleError(err);
  }
}
