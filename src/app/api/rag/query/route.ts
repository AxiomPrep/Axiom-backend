import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { assertFeature } from "@/lib/entitlements";
import { handleError, json } from "@/lib/http";
import { answerWithClaude } from "@/lib/rag/claude";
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
    const result = await answerWithClaude(body.query, chunks);

    await supabase.from("rag_queries").insert({
      user_id: profile.id,
      query: body.query,
      subject_id: body.subject_id ?? null,
      chapter_id: body.chapter_id ?? null,
      answer: result.answer,
      citations: result.citations,
    });

    return json({ ...result, quota });
  } catch (err) {
    return handleError(err);
  }
}
