import { createAdminClient } from "@/lib/supabase/admin";
import { extractPdfTextFromStorage } from "@/lib/rag/pdf";
import {
  indexContentRecord,
  indexDocument,
  indexQuestionRecord,
} from "@/lib/rag/indexer";

export type RagJobType = "index_content" | "index_question" | "index_text" | "index_pdf";

export async function enqueueRagJob(jobType: RagJobType, payload: Record<string, unknown>) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("rag_jobs")
    .insert({ job_type: jobType, payload, status: "queued" })
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function processRagJobs(limit = 5) {
  const admin = createAdminClient();
  const { data: jobs, error } = await admin
    .from("rag_jobs")
    .select("*")
    .eq("status", "queued")
    .order("created_at", { ascending: true })
    .limit(limit);
  if (error) throw error;

  const results: Array<{ id: string; status: string; error?: string }> = [];

  for (const job of jobs ?? []) {
    await admin
      .from("rag_jobs")
      .update({
        status: "running",
        started_at: new Date().toISOString(),
        attempts: (job.attempts || 0) + 1,
      })
      .eq("id", job.id);

    try {
      await runJob(job.job_type as RagJobType, job.payload as Record<string, unknown>);
      await admin
        .from("rag_jobs")
        .update({
          status: "done",
          finished_at: new Date().toISOString(),
          error_message: null,
        })
        .eq("id", job.id);
      results.push({ id: job.id, status: "done" });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Job failed";
      await admin
        .from("rag_jobs")
        .update({
          status: "failed",
          finished_at: new Date().toISOString(),
          error_message: message,
        })
        .eq("id", job.id);
      results.push({ id: job.id, status: "failed", error: message });
    }
  }

  return { processed: results.length, results };
}

async function runJob(type: RagJobType, payload: Record<string, unknown>) {
  const admin = createAdminClient();

  if (type === "index_content") {
    const id = String(payload.content_id);
    const { data, error } = await admin
      .from("contents")
      .select("id, type, title, description, chapter_id, storage_path")
      .eq("id", id)
      .single();
    if (error || !data) throw new Error("Content not found");

    if (data.type === "note_pdf" && data.storage_path) {
      const text = await extractPdfTextFromStorage(data.storage_path);
      let subjectId: string | null = null;
      if (data.chapter_id) {
        const { data: chapter } = await admin
          .from("chapters")
          .select("subject_id")
          .eq("id", data.chapter_id)
          .maybeSingle();
        subjectId = chapter?.subject_id ?? null;
      }
      await indexDocument({
        sourceType: "content",
        sourceId: data.id,
        subjectId,
        chapterId: data.chapter_id,
        title: data.title,
        text: [data.title, data.description, text].filter(Boolean).join("\n\n"),
        storagePath: data.storage_path,
      });
      return;
    }

    await indexContentRecord(data);
    return;
  }

  if (type === "index_question") {
    const id = String(payload.question_id);
    const { data, error } = await admin
      .from("questions")
      .select("id, subject_id, chapter_id, stem, explanation")
      .eq("id", id)
      .single();
    if (error || !data) throw new Error("Question not found");
    await indexQuestionRecord(data);
    return;
  }

  if (type === "index_pdf") {
    const storagePath = String(payload.storage_path);
    const text = await extractPdfTextFromStorage(storagePath);
    await indexDocument({
      sourceType: "admin_upload",
      subjectId: (payload.subject_id as string) || null,
      chapterId: (payload.chapter_id as string) || null,
      title: String(payload.title || "PDF upload"),
      text,
      storagePath,
    });
    return;
  }

  if (type === "index_text") {
    await indexDocument({
      sourceType: "admin_upload",
      subjectId: (payload.subject_id as string) || null,
      chapterId: (payload.chapter_id as string) || null,
      title: String(payload.title || "Text upload"),
      text: String(payload.text || ""),
    });
    return;
  }

  throw new Error(`Unknown job type: ${type}`);
}
