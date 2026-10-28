import { createAdminClient } from "@/lib/supabase/admin";
import { chunkText } from "@/lib/rag/chunker";
import { embedTexts } from "@/lib/rag/embeddings";

export interface IndexDocumentInput {
  sourceType: "content" | "question" | "admin_upload";
  sourceId?: string | null;
  subjectId?: string | null;
  chapterId?: string | null;
  title: string;
  text: string;
  storagePath?: string | null;
}

export async function indexDocument(input: IndexDocumentInput) {
  const admin = createAdminClient();
  const chunks = chunkText(input.text);
  if (!chunks.length) {
    throw new Error("No indexable text provided");
  }

  let documentId: string;

  if (input.sourceId) {
    const { data: existing } = await admin
      .from("rag_documents")
      .select("id")
      .eq("source_type", input.sourceType)
      .eq("source_id", input.sourceId)
      .maybeSingle();

    if (existing) {
      documentId = existing.id;
      await admin.from("rag_chunks").delete().eq("document_id", documentId);
      await admin
        .from("rag_documents")
        .update({
          title: input.title,
          subject_id: input.subjectId ?? null,
          chapter_id: input.chapterId ?? null,
          storage_path: input.storagePath ?? null,
          status: "pending",
          error_message: null,
        })
        .eq("id", documentId);
    } else {
      const { data, error } = await admin
        .from("rag_documents")
        .insert({
          source_type: input.sourceType,
          source_id: input.sourceId,
          subject_id: input.subjectId ?? null,
          chapter_id: input.chapterId ?? null,
          title: input.title,
          storage_path: input.storagePath ?? null,
          status: "pending",
        })
        .select("id")
        .single();
      if (error) throw error;
      documentId = data.id;
    }
  } else {
    const { data, error } = await admin
      .from("rag_documents")
      .insert({
        source_type: input.sourceType,
        source_id: null,
        subject_id: input.subjectId ?? null,
        chapter_id: input.chapterId ?? null,
        title: input.title,
        storage_path: input.storagePath ?? null,
        status: "pending",
      })
      .select("id")
      .single();
    if (error) throw error;
    documentId = data.id;
  }

  try {
    const embeddings = await embedTexts(chunks);
    const rows = chunks.map((content, chunk_index) => ({
      document_id: documentId,
      chunk_index,
      content,
      embedding: embeddings[chunk_index],
      metadata: { title: input.title, source_type: input.sourceType },
    }));

    const { error: chunkError } = await admin.from("rag_chunks").insert(rows);
    if (chunkError) throw chunkError;

    await admin
      .from("rag_documents")
      .update({ status: "indexed", error_message: null })
      .eq("id", documentId);

    return { document_id: documentId, chunk_count: chunks.length, status: "indexed" as const };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Indexing failed";
    await admin
      .from("rag_documents")
      .update({ status: "failed", error_message: message })
      .eq("id", documentId);
    throw err;
  }
}

export async function indexQuestionRecord(question: {
  id: string;
  subject_id: string;
  chapter_id: string | null;
  stem: string;
  explanation: string | null;
}) {
  const text = [question.stem, question.explanation].filter(Boolean).join("\n\n");
  return indexDocument({
    sourceType: "question",
    sourceId: question.id,
    subjectId: question.subject_id,
    chapterId: question.chapter_id,
    title: `Question ${question.id.slice(0, 8)}`,
    text,
  });
}

export async function indexContentRecord(content: {
  id: string;
  type: string;
  title: string;
  description: string | null;
  chapter_id: string | null;
  storage_path: string | null;
}) {
  let subjectId: string | null = null;
  const admin = createAdminClient();

  if (content.chapter_id) {
    const { data: chapter } = await admin
      .from("chapters")
      .select("subject_id")
      .eq("id", content.chapter_id)
      .maybeSingle();
    subjectId = chapter?.subject_id ?? null;
  }

  let body = [content.title, content.description].filter(Boolean).join("\n\n");

  if (content.type === "note_pdf" && content.storage_path) {
    try {
      const { extractPdfTextFromStorage } = await import("@/lib/rag/pdf");
      const pdfText = await extractPdfTextFromStorage(content.storage_path);
      body = [body, pdfText].filter(Boolean).join("\n\n");
    } catch (err) {
      console.error("PDF extract failed for content", content.id, err);
    }
  }

  return indexDocument({
    sourceType: "content",
    sourceId: content.id,
    subjectId,
    chapterId: content.chapter_id,
    title: content.title,
    text: body,
    storagePath: content.storage_path,
  });
}

export async function retrieveChunks(
  query: string,
  opts: { subjectId?: string | null; chapterId?: string | null; topK?: number }
) {
  const admin = createAdminClient();
  const { embedText } = await import("@/lib/rag/embeddings");
  const embedding = await embedText(query);
  const topK = opts.topK ?? Number(process.env.RAG_TOP_K || 5);

  const { data, error } = await admin.rpc("match_rag_chunks", {
    query_embedding: embedding,
    match_count: topK,
    filter_subject_id: opts.subjectId ?? null,
    filter_chapter_id: opts.chapterId ?? null,
  });
  if (error) throw error;

  return (data ?? []) as Array<{
    id: string;
    document_id: string;
    content: string;
    metadata: Record<string, unknown>;
    similarity: number;
  }>;
}
