import { ApiError } from "@/lib/types";

const VOYAGE_URL = "https://api.voyageai.com/v1/embeddings";
const DEFAULT_MODEL = "voyage-3";

export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (!texts.length) return [];

  const key = process.env.VOYAGE_API_KEY;
  if (!key) {
    throw new ApiError(
      503,
      "embeddings_unconfigured",
      "VOYAGE_API_KEY is required for notes search"
    );
  }

  const model = process.env.EMBEDDING_MODEL || DEFAULT_MODEL;
  const res = await fetch(VOYAGE_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ input: texts, model }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new ApiError(502, "embedding_failed", body || "Embedding provider error");
  }

  const json = (await res.json()) as { data: { embedding: number[] }[] };
  return json.data.map((row) => row.embedding);
}

export async function embedText(text: string): Promise<number[]> {
  const [embedding] = await embedTexts([text]);
  return embedding;
}
