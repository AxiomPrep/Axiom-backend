import { requireAdminAccess } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { createAdminClient } from "@/lib/supabase/admin";
import { ensureFacultyTeacher, facultySlug } from "@/lib/faculty";
import { ApiError } from "@/lib/types";

const SUBJECTS = new Set(["physics", "chemistry", "mathematics", "biology"]);

function subjectOf(row: { subjects?: string[] | null; subject?: string | null; subject_focus?: string | null }) {
  const raw = String(row.subjects?.[0] || row.subject_focus || row.subject || "physics")
    .toLowerCase()
    .replace(/\s+/g, "");
  return SUBJECTS.has(raw) ? raw : "physics";
}

export async function GET() {
  try {
    await requireAdminAccess();
    const admin = createAdminClient();
    const { data: teachers, error } = await admin.from("teachers").select("*").order("is_featured", { ascending: false });
    if (error) throw error;

    const ids = (teachers ?? []).map((t) => t.id);
    const { data: profiles } = await admin
      .from("profiles")
      .select("id, full_name, email")
      .in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
    const profileMap = new Map((profiles ?? []).map((p) => [p.id, p]));

    return json({
      teachers: (teachers ?? []).map((row) => {
        const profile = profileMap.get(row.id);
        const name = String(profile?.full_name || "").trim();
        return {
          ...row,
          id: row.id,
          name,
          full_name: name,
          subject: subjectOf(row),
          listed: row.is_featured !== false,
          slug: name ? facultySlug(name) : row.id,
        };
      }),
    });
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    await requireAdminAccess();
    const body = (await req.json().catch(() => ({}))) as { name?: string; subject?: string };
    const name = String(body.name || "").trim();
    if (name.length < 2) {
      throw new ApiError(400, "validation_error", "Teacher name is required.");
    }
    const subject = subjectOf({ subject: body.subject || "physics" });
    const id = await ensureFacultyTeacher({ name, subject });
    if (!id) {
      throw new ApiError(400, "teacher_create_failed", "Could not create that teacher.");
    }
    return json({ teacher: { id, name, subject, listed: true, full_name: name } }, 201);
  } catch (err) {
    return handleError(err);
  }
}
