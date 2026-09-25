import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { createAdminClient } from "@/lib/supabase/admin";
import { facultySlug } from "@/lib/faculty";

export async function GET(req: Request) {
  try {
    await requireProfile();
    const subject = new URL(req.url).searchParams.get("subject");
    const admin = createAdminClient();

    const { data: teachers, error } = await admin.from("teachers").select("*").order("is_featured", { ascending: false });
    if (error) throw error;

    const ids = (teachers ?? []).map((t) => t.id);
    const { data: profiles } = await admin
      .from("profiles")
      .select("id, full_name, email, avatar_url")
      .in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);

    const profileMap = new Map((profiles ?? []).map((p) => [p.id, p]));
    let list = (teachers ?? []).map((t) => {
      const profile = profileMap.get(t.id);
      const fullName = profile?.full_name ?? null;
      return {
        ...t,
        full_name: fullName,
        email: profile?.email ?? null,
        slug: fullName ? facultySlug(fullName) : t.id,
      };
    });

    if (subject) {
      const s = subject.toLowerCase();
      list = list.filter((t) => (t.subjects || []).some((x: string) => x.toLowerCase() === s));
    }

    return json({ teachers: list });
  } catch (err) {
    return handleError(err);
  }
}
