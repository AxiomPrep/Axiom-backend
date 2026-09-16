import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";

export async function GET(req: Request) {
  try {
    const { supabase } = await requireProfile();
    const subject = new URL(req.url).searchParams.get("subject");

    const { data: teachers, error } = await supabase
      .from("teachers")
      .select("*")
      .order("is_featured", { ascending: false });
    if (error) throw error;

    const ids = (teachers ?? []).map((t) => t.id);
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, full_name, email")
      .in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);

    const profileMap = new Map((profiles ?? []).map((p) => [p.id, p]));
    let list = (teachers ?? []).map((t) => ({
      ...t,
      full_name: profileMap.get(t.id)?.full_name ?? null,
      email: profileMap.get(t.id)?.email ?? null,
    }));

    if (subject) {
      const s = subject.toLowerCase();
      list = list.filter((t) =>
        (t.subjects || []).some((x: string) => x.toLowerCase() === s)
      );
    }

    return json({ teachers: list });
  } catch (err) {
    return handleError(err);
  }
}
