import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";

const createSchema = z.object({
  title: z.string().min(2).max(200),
  description: z.string().max(2000).optional().nullable(),
  batch_id: z.string().uuid().optional().nullable(),
  subject_id: z.string().uuid().optional().nullable(),
  chapter_id: z.string().uuid().optional().nullable(),
  meeting_url: z.string().url().optional().nullable(),
  starts_at: z.string().datetime(),
  ends_at: z.string().datetime(),
  is_published: z.boolean().optional(),
});

export async function GET(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    const url = new URL(req.url);
    const upcoming = url.searchParams.get("upcoming") !== "false";

    let q = supabase.from("live_classes").select("*").order("starts_at", { ascending: true }).limit(50);

    if (profile.role === "student") {
      q = q.eq("is_published", true);
    } else if (profile.role === "teacher") {
      q = q.eq("teacher_id", profile.id);
    }

    if (upcoming) {
      q = q.gte("ends_at", new Date().toISOString());
    }

    const { data, error } = await q;
    return json({ live_classes: error ? [] : data ?? [] });
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    if (profile.role !== "teacher" && profile.role !== "admin") {
      return json({ error: "forbidden", message: "Insufficient role" }, 403);
    }

    const body = createSchema.parse(await req.json());
    if (new Date(body.ends_at) <= new Date(body.starts_at)) {
      return json({ error: "invalid_schedule", message: "ends_at must be after starts_at" }, 400);
    }

    if (profile.role === "teacher") {
      await supabase.from("teachers").upsert({ id: profile.id }, { onConflict: "id" });
    }

    const { data, error } = await supabase
      .from("live_classes")
      .insert({
        ...body,
        teacher_id: profile.id,
        status: "scheduled",
      })
      .select("*")
      .single();
    if (error) throw error;
    return json({ live_class: data }, 201);
  } catch (err) {
    return handleError(err);
  }
}
