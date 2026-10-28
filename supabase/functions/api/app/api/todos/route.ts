import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { ApiError } from "@/lib/types";

function todayUTC() {
  return new Date().toISOString().slice(0, 10);
}

function yesterdayUTC() {
  return new Date(Date.now() - 86400000).toISOString().slice(0, 10);
}

export async function GET(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    const day = new URL(req.url).searchParams.get("day") || todayUTC();
    const yday = yesterdayUTC();

    const [{ data: todos, error: tErr }, { data: reflection }, { data: yTodos }, { data: yReflection }] =
      await Promise.all([
        supabase
          .from("daily_todos")
          .select("*")
          .eq("user_id", profile.id)
          .eq("day", day)
          .order("sort_order"),
        supabase
          .from("daily_reflections")
          .select("*")
          .eq("user_id", profile.id)
          .eq("day", day)
          .maybeSingle(),
        supabase
          .from("daily_todos")
          .select("*")
          .eq("user_id", profile.id)
          .eq("day", yday)
          .eq("is_done", false)
          .order("sort_order"),
        supabase
          .from("daily_reflections")
          .select("*")
          .eq("user_id", profile.id)
          .eq("day", yday)
          .maybeSingle(),
      ]);

    if (tErr) {
      return json({
        day,
        todos: [],
        reflection: null,
        yesterday_carryover: null,
      });
    }

    return json({
      day,
      todos: todos ?? [],
      reflection: reflection,
      yesterday_carryover:
        day === todayUTC()
          ? {
              day: yday,
              incomplete: yTodos ?? [],
              reason: yReflection?.incomplete_reason ?? null,
            }
          : null,
    });
  } catch (err) {
    return handleError(err);
  }
}

const createSchema = z.object({
  title: z.string().min(1).max(300),
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  sort_order: z.number().int().optional(),
});

const patchSchema = z.object({
  id: z.string().uuid().optional(),
  is_done: z.boolean().optional(),
  title: z.string().min(1).max(300).optional(),
  incomplete_reason: z.string().max(1000).optional().nullable(),
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export async function POST(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    const body = createSchema.parse(await req.json());
    const day = body.day || todayUTC();

    const { count } = await supabase
      .from("daily_todos")
      .select("id", { count: "exact", head: true })
      .eq("user_id", profile.id)
      .eq("day", day);

    const { data, error } = await supabase
      .from("daily_todos")
      .insert({
        user_id: profile.id,
        day,
        title: body.title,
        sort_order: body.sort_order ?? count ?? 0,
      })
      .select("*")
      .single();
    if (error) throw error;
    return json({ todo: data }, 201);
  } catch (err) {
    return handleError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    const body = patchSchema.parse(await req.json());
    const day = body.day || todayUTC();

    // Save end-of-day reflection
    if (body.incomplete_reason !== undefined && !body.id) {
      const { data, error } = await supabase
        .from("daily_reflections")
        .upsert(
          {
            user_id: profile.id,
            day,
            incomplete_reason: body.incomplete_reason,
          },
          { onConflict: "user_id,day" }
        )
        .select("*")
        .single();
      if (error) throw error;
      return json({ reflection: data });
    }

    if (!body.id) throw new ApiError(400, "id_required", "todo id required");

    const updates: Record<string, unknown> = {};
    if (body.title !== undefined) updates.title = body.title;
    if (body.is_done !== undefined) {
      updates.is_done = body.is_done;
      updates.completed_at = body.is_done ? new Date().toISOString() : null;
    }

    const { data, error } = await supabase
      .from("daily_todos")
      .update(updates)
      .eq("id", body.id)
      .eq("user_id", profile.id)
      .select("*")
      .single();
    if (error) throw error;
    return json({ todo: data });
  } catch (err) {
    return handleError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    const id = new URL(req.url).searchParams.get("id");
    if (!id) throw new ApiError(400, "id_required", "id required");
    const { error } = await supabase
      .from("daily_todos")
      .delete()
      .eq("id", id)
      .eq("user_id", profile.id);
    if (error) throw error;
    return json({ deleted: true });
  } catch (err) {
    return handleError(err);
  }
}
