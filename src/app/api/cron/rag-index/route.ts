import { z } from "zod";
import { assertCronSecret } from "@/lib/cron";
import { handleError, json } from "@/lib/http";
import { processRagJobs } from "@/lib/rag/queue";

const schema = z.object({
  limit: z.number().int().positive().max(50).optional(),
});

async function run(req: Request) {
  assertCronSecret(req);
  let limit = 5;
  if (req.method === "POST") {
    const body = schema.parse(await req.json().catch(() => ({})));
    limit = body.limit ?? 5;
  }
  const result = await processRagJobs(limit);
  return json({ ok: true, ...result });
}

export async function GET(req: Request) {
  try {
    return await run(req);
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    return await run(req);
  } catch (err) {
    return handleError(err);
  }
}
