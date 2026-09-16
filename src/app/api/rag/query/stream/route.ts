import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { assertFeature } from "@/lib/entitlements";
import { handleError } from "@/lib/http";
import { streamAnswerWithClaude } from "@/lib/rag/claude";
import { retrieveChunks } from "@/lib/rag/indexer";
import { assertRagQuota } from "@/lib/rag/limits";

const querySchema = z.object({
  query: z.string().min(3).max(2000),
  subject_id: z.string().uuid().optional().nullable(),
  chapter_id: z.string().uuid().optional().nullable(),
});

export async function POST(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    await assertFeature(supabase, profile.id, "ai_tutor");
    const quota = await assertRagQuota(supabase, profile.id);
    const body = querySchema.parse(await req.json());

    const chunks = await retrieveChunks(body.query, {
      subjectId: body.subject_id,
      chapterId: body.chapter_id,
    });

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (event: string, data: unknown) => {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        };

        try {
          send("meta", { quota, citations_pending: true });
          const result = await streamAnswerWithClaude(body.query, chunks, (delta) => {
            send("delta", { text: delta });
          });

          await supabase.from("rag_queries").insert({
            user_id: profile.id,
            query: body.query,
            subject_id: body.subject_id ?? null,
            chapter_id: body.chapter_id ?? null,
            answer: result.answer,
            citations: result.citations,
          });

          send("done", { answer: result.answer, citations: result.citations, quota });
          controller.close();
        } catch (err) {
          const message = err instanceof Error ? err.message : "stream_failed";
          send("error", { message });
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (err) {
    return handleError(err);
  }
}
