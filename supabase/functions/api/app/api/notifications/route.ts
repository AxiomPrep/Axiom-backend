import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";

const patchSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(100).optional(),
  mark_all: z.boolean().optional(),
});

export async function GET(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    const url = new URL(req.url);
    const unreadOnly = url.searchParams.get("unread") === "true";
    const limit = Math.min(Number(url.searchParams.get("limit") || 50), 100);

    let q = supabase
      .from("notifications")
      .select("*")
      .eq("user_id", profile.id)
      .order("created_at", { ascending: false })
      .limit(limit);

    if (unreadOnly) q = q.is("read_at", null);

    const { data, error } = await q;
    if (error) return json({ notifications: [], unread_count: 0 });

    const unread = (data ?? []).filter((n) => !n.read_at).length;
    return json({ notifications: data ?? [], unread_count: unread });
  } catch (err) {
    return handleError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    const body = patchSchema.parse(await req.json());
    const now = new Date().toISOString();

    if (body.mark_all) {
      const { error } = await supabase
        .from("notifications")
        .update({ read_at: now })
        .eq("user_id", profile.id)
        .is("read_at", null);
      if (error) throw error;
      return json({ marked: "all" });
    }

    if (!body.ids?.length) {
      return json({ error: "ids or mark_all required" }, 400);
    }

    const { error } = await supabase
      .from("notifications")
      .update({ read_at: now })
      .eq("user_id", profile.id)
      .in("id", body.ids);
    if (error) throw error;
    return json({ marked: body.ids.length });
  } catch (err) {
    return handleError(err);
  }
}
