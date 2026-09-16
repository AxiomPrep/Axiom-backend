import Anthropic from "@anthropic-ai/sdk";
import { ApiError } from "@/lib/types";

export interface RagCitation {
  document_id: string;
  chunk_id: string;
  title: string;
  excerpt: string;
  similarity?: number;
}

export interface RagAnswer {
  answer: string;
  citations: RagCitation[];
}

const TUTOR_SYSTEM = `You are Axiom's study tutor for JEE/NEET students in India.
Answer using ONLY the provided curriculum context. If the context is insufficient, say what is missing and give a brief general hint without inventing specific facts.
Keep answers concise, exam-focused, and use simple language.
Do not reveal full exam question banks or leaked answers.`;

function anthropicClient() {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) {
    throw new ApiError(503, "claude_unconfigured", "ANTHROPIC_API_KEY is required for notes search");
  }
  return new Anthropic({ apiKey: key });
}

export async function answerWithClaude(
  query: string,
  chunks: Array<{
    id: string;
    document_id: string;
    content: string;
    metadata: Record<string, unknown>;
    similarity?: number;
  }>
): Promise<RagAnswer> {
  const client = anthropicClient();
  const model = process.env.CLAUDE_MODEL || "claude-sonnet-4-20250514";
  const topK = Number(process.env.RAG_TOP_K || 5);

  const contextBlocks = chunks.slice(0, topK).map((chunk, i) => {
    const title = String(chunk.metadata?.title ?? "Source");
    return `[${i + 1}] ${title}\n${chunk.content}`;
  });

  const userPrompt =
    contextBlocks.length > 0
      ? `Context:\n${contextBlocks.join("\n\n---\n\n")}\n\nStudent question:\n${query}`
      : `No indexed context was retrieved. Give a brief honest response that the chapter notes may not be indexed yet, then provide a high-level conceptual hint only.\n\nStudent question:\n${query}`;

  const message = await client.messages.create({
    model,
    max_tokens: 1024,
    system: TUTOR_SYSTEM,
    messages: [{ role: "user", content: userPrompt }],
  });

  const answer = message.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("\n")
    .trim();

  const citations: RagCitation[] = chunks.slice(0, topK).map((chunk) => ({
    document_id: chunk.document_id,
    chunk_id: chunk.id,
    title: String(chunk.metadata?.title ?? "Source"),
    excerpt: chunk.content.slice(0, 280),
    similarity: chunk.similarity,
  }));

  return { answer, citations };
}

export async function streamAnswerWithClaude(
  query: string,
  chunks: Array<{
    id: string;
    document_id: string;
    content: string;
    metadata: Record<string, unknown>;
    similarity?: number;
  }>,
  onText: (delta: string) => void
): Promise<RagAnswer> {
  const client = anthropicClient();
  const model = process.env.CLAUDE_MODEL || "claude-sonnet-4-20250514";
  const topK = Number(process.env.RAG_TOP_K || 5);

  const contextBlocks = chunks.slice(0, topK).map((chunk, i) => {
    const title = String(chunk.metadata?.title ?? "Source");
    return `[${i + 1}] ${title}\n${chunk.content}`;
  });

  const userPrompt =
    contextBlocks.length > 0
      ? `Context:\n${contextBlocks.join("\n\n---\n\n")}\n\nStudent question:\n${query}`
      : `No indexed context was retrieved. Give a brief honest response that the chapter notes may not be indexed yet, then provide a high-level conceptual hint only.\n\nStudent question:\n${query}`;

  const stream = await client.messages.stream({
    model,
    max_tokens: 1024,
    system: TUTOR_SYSTEM,
    messages: [{ role: "user", content: userPrompt }],
  });

  let answer = "";
  for await (const event of stream) {
    if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
      answer += event.delta.text;
      onText(event.delta.text);
    }
  }

  const citations: RagCitation[] = chunks.slice(0, topK).map((chunk) => ({
    document_id: chunk.document_id,
    chunk_id: chunk.id,
    title: String(chunk.metadata?.title ?? "Source"),
    excerpt: chunk.content.slice(0, 280),
    similarity: chunk.similarity,
  }));

  return { answer: answer.trim(), citations };
}
