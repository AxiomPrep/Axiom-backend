import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { handleError, json } from "@/lib/http";
import { isSchemaError } from "@/lib/schema";
import { ApiError } from "@/lib/types";

const batchSchema = z.object({
  title: z.string().min(2).optional(),
  exam_track: z.enum(["jee", "neet", "both"]).optional(),
  description: z.string().optional().nullable(),
  price_paise: z.number().int().nonnegative().optional(),
  is_published: z.boolean().optional(),
  cover_url: z.string().url().optional().nullable(),
  teacher_id: z.string().uuid().optional().nullable(),
});

const testSchema = z.object({
  title: z.string().min(2).optional(),
  type: z.enum(["practice", "pyq", "mock"]).optional(),
  subject_id: z.string().uuid().optional().nullable(),
  duration_sec: z.number().int().positive().optional(),
  negative_marking: z.number().nonnegative().optional(),
  marks_per_correct: z.number().positive().optional(),
  question_ids: z.array(z.string().uuid()).min(1).optional(),
  is_published: z.boolean().optional(),
});

const subjectSchema = z.object({
  name: z.string().min(2),
  slug: z.string().min(2).regex(/^[a-z0-9-]+$/),
});

const chapterSchema = z.object({
  subject_id: z.string().uuid(),
  title: z.string().min(2),
  sort_order: z.number().int().optional(),
});

const createBatchSchema = batchSchema.extend({
  title: z.string().min(2),
  exam_track: z.enum(["jee", "neet", "both"]).default("jee"),
  price_paise: z.number().int().nonnegative().default(0),
});

const createTestSchema = testSchema.extend({
  title: z.string().min(2),
  type: z.enum(["practice", "pyq", "mock"]),
  duration_sec: z.number().int().positive(),
  question_ids: z.array(z.string().uuid()).min(1),
  negative_marking: z.number().nonnegative().default(0),
  marks_per_correct: z.number().positive().default(4),
});

export async function GET() {
  try {
    await requireRole(["admin"]);
    const admin = createAdminClient();
    const [batches, tests, subjects, chapters, contents] = await Promise.all([
      admin.from("batches").select("*").order("created_at", { ascending: false }),
      admin.from("tests").select("*").order("created_at", { ascending: false }),
      admin.from("subjects").select("*").order("name"),
      admin.from("chapters").select("*").order("sort_order"),
      admin.from("contents").select("*").order("created_at", { ascending: false }),
    ]);
    for (const r of [batches, tests, subjects, chapters]) {
      if (r.error) throw r.error;
    }
    if (contents.error && !isSchemaError(contents.error)) throw contents.error;
    return json({
      batches: batches.data ?? [],
      tests: tests.data ?? [],
      subjects: subjects.data ?? [],
      chapters: chapters.data ?? [],
      contents: contents.error ? [] : contents.data ?? [],
    });
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    await requireRole(["admin"]);
    const admin = createAdminClient();
    const payload = await req.json();
    const kind = payload.kind as "batch" | "test" | "subject" | "chapter";

    if (kind === "batch") {
      const body = createBatchSchema.parse(payload);
      const { data, error } = await admin.from("batches").insert(body).select("*").single();
      if (error) throw error;
      return json({ batch: data }, 201);
    }
    if (kind === "test") {
      const body = createTestSchema.parse(payload);
      const { data, error } = await admin.from("tests").insert(body).select("*").single();
      if (error) throw error;
      return json({ test: data }, 201);
    }
    if (kind === "subject") {
      const body = subjectSchema.parse(payload);
      const { data, error } = await admin.from("subjects").insert(body).select("*").single();
      if (error) throw error;
      return json({ subject: data }, 201);
    }
    if (kind === "chapter") {
      const body = chapterSchema.parse(payload);
      const { data, error } = await admin.from("chapters").insert(body).select("*").single();
      if (error) throw error;
      return json({ chapter: data }, 201);
    }

    return json({ error: "kind must be batch|test|subject|chapter" }, 400);
  } catch (err) {
    return handleError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    await requireRole(["admin"]);
    const admin = createAdminClient();
    const payload = await req.json();
    const kind = payload.kind as "batch" | "test" | "subject" | "chapter";
    const id = payload.id as string;
    if (!id) throw new ApiError(400, "id_required", "id is required");

    if (kind === "batch") {
      const body = batchSchema.parse(payload);
      const { data, error } = await admin.from("batches").update(body).eq("id", id).select("*").single();
      if (error) throw error;
      return json({ batch: data });
    }
    if (kind === "test") {
      const body = testSchema.parse(payload);
      const { data, error } = await admin.from("tests").update(body).eq("id", id).select("*").single();
      if (error) throw error;
      return json({ test: data });
    }
    if (kind === "subject") {
      const body = subjectSchema.partial().parse(payload);
      const { data, error } = await admin.from("subjects").update(body).eq("id", id).select("*").single();
      if (error) throw error;
      return json({ subject: data });
    }
    if (kind === "chapter") {
      const body = chapterSchema.partial().parse(payload);
      const { data, error } = await admin.from("chapters").update(body).eq("id", id).select("*").single();
      if (error) throw error;
      return json({ chapter: data });
    }

    return json({ error: "kind must be batch|test|subject|chapter" }, 400);
  } catch (err) {
    return handleError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    await requireRole(["admin"]);
    const admin = createAdminClient();
    const url = new URL(req.url);
    const kind = url.searchParams.get("kind");
    const id = url.searchParams.get("id");
    if (!kind || !id) throw new ApiError(400, "params_required", "kind and id required");

    const table =
      kind === "batch"
        ? "batches"
        : kind === "test"
          ? "tests"
          : kind === "subject"
            ? "subjects"
            : kind === "chapter"
              ? "chapters"
              : null;
    if (!table) throw new ApiError(400, "invalid_kind", "kind must be batch|test|subject|chapter");

    const { error } = await admin.from(table).delete().eq("id", id);
    if (error) throw error;
    return json({ deleted: true, kind, id });
  } catch (err) {
    return handleError(err);
  }
}
