import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { handleError, json } from "@/lib/http";
import { enqueueRagJob } from "@/lib/rag/queue";

const questionSchema = z.object({
  subject_id: z.string().uuid(),
  chapter_id: z.string().uuid().optional().nullable(),
  type: z.enum(["mcq", "numerical"]).default("mcq"),
  stem: z.string().min(5),
  options: z.array(z.string()).optional().nullable(),
  correct_answer: z.string().min(1),
  difficulty: z.enum(["easy", "medium", "hard"]).default("medium"),
  year: z.number().int().optional().nullable(),
  exam: z.enum(["jee_main", "jee_adv", "neet", "practice"]).default("practice"),
  explanation: z.string().optional().nullable(),
  is_premium: z.boolean().optional(),
});

export async function GET(req: Request) {
  try {
    await requireRole(["admin"]);
    const admin = createAdminClient();
    const limit = Math.min(Number(new URL(req.url).searchParams.get("limit") || 50), 200);
    const { data, error } = await admin
      .from("questions")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) throw error;
    return json({ questions: data ?? [] });
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    await requireRole(["admin"]);
    const admin = createAdminClient();
    const body = questionSchema.parse(await req.json());
    const { data, error } = await admin.from("questions").insert(body).select("*").single();
    if (error) throw error;

    const job = await enqueueRagJob("index_question", { question_id: data.id });
    return json({ question: data, rag_job_id: job.id }, 201);
  } catch (err) {
    return handleError(err);
  }
}
