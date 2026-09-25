import { randomBytes } from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function facultySlug(value: string) {
  return (
    value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "teacher"
  );
}

export function isUuid(value: string) {
  return UUID.test(value);
}

export async function resolveTeacherId(id: string) {
  const admin = createAdminClient();
  if (isUuid(id)) {
    const { data } = await admin.from("teachers").select("id").eq("id", id).maybeSingle();
    return data?.id ?? null;
  }

  const slug = facultySlug(id);
  const { data: profiles } = await admin.from("profiles").select("id, full_name").limit(400);
  const match = (profiles ?? []).find((p) => facultySlug(p.full_name || "") === slug);
  if (!match) return null;
  const { data: teacher } = await admin.from("teachers").select("id").eq("id", match.id).maybeSingle();
  return teacher?.id ?? null;
}

export async function ensureSubject(slugOrName: string | null) {
  const admin = createAdminClient();
  const raw = (slugOrName || "physics").trim().toLowerCase();
  const slug = facultySlug(raw).replace(/_/g, "-") || "physics";
  const name = slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

  const { data: bySlug } = await admin.from("subjects").select("id, slug, name").eq("slug", slug).maybeSingle();
  if (bySlug) return bySlug;
  const { data: byName } = await admin.from("subjects").select("id, slug, name").ilike("name", name).maybeSingle();
  if (byName) return byName;

  const inserted = await admin.from("subjects").insert({ slug, name }).select("id, slug, name").single();
  if (!inserted.error && inserted.data) return inserted.data;

  const { data: retry } = await admin.from("subjects").select("id, slug, name").eq("slug", slug).maybeSingle();
  return retry;
}

export async function ensureChapter(opts: {
  title: string | null;
  subjectSlug?: string | null;
  classLevel?: string | null;
}) {
  const title = (opts.title || "").trim();
  if (!title || isUuid(title)) return isUuid(title) ? title : null;

  const subject = await ensureSubject(opts.subjectSlug || "physics");
  if (!subject) return null;
  const admin = createAdminClient();

  const { data: rows } = await admin.from("chapters").select("id, title, subject_id").eq("subject_id", subject.id);
  const hit = (rows ?? []).find((c) => facultySlug(c.title) === facultySlug(title) || c.title.toLowerCase() === title.toLowerCase());
  if (hit) return hit.id;

  const row: Record<string, unknown> = {
    subject_id: subject.id,
    title,
    sort_order: (rows?.length ?? 0) + 1,
  };
  if (opts.classLevel === "11" || opts.classLevel === "12") row.class_level = opts.classLevel;

  let { data, error } = await admin.from("chapters").insert(row).select("id").single();
  if (error) {
    const { class_level: _c, ...base } = row;
    const retry = await admin.from("chapters").insert(base).select("id").single();
    data = retry.data;
    error = retry.error;
  }
  return data?.id ?? null;
}

export async function ensureFacultyTeacher(opts: { name: string | null; subject?: string | null }) {
  const name = (opts.name || "").trim();
  if (!name) return null;
  if (isUuid(name)) {
    const admin = createAdminClient();
    await admin.from("teachers").upsert({ id: name }, { onConflict: "id" });
    return name;
  }

  const admin = createAdminClient();
  const slug = facultySlug(name);
  const email = `faculty.${slug}@teachers.axiomprep.local`;
  const subject = facultySlug(opts.subject || "physics").replace(/-/g, "");

  const { data: named } = await admin.from("profiles").select("id, full_name, email").ilike("full_name", name).limit(5);
  let profileId =
    (named ?? []).find((p) => facultySlug(p.full_name || "") === slug)?.id ||
    (await admin.from("profiles").select("id").eq("email", email).maybeSingle()).data?.id ||
    null;

  if (!profileId) {
    const created = await admin.auth.admin.createUser({
      email,
      password: randomBytes(24).toString("hex"),
      email_confirm: true,
      user_metadata: { full_name: name, role: "teacher" },
    });
    if (created.error || !created.data.user) {
      const { data: users } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
      profileId = users?.users.find((u) => (u.email || "").toLowerCase() === email)?.id ?? null;
    } else {
      profileId = created.data.user.id;
    }
  }
  if (!profileId) return null;

  await admin.from("profiles").upsert(
    {
      id: profileId,
      email,
      full_name: name,
      role: "teacher",
    },
    { onConflict: "id" }
  );

  const teacherRow: Record<string, unknown> = {
    id: profileId,
    subjects: [subject || "physics"],
    is_featured: true,
    badge: "Faculty",
  };
  const upsert = await admin.from("teachers").upsert(teacherRow, { onConflict: "id" });
  if (upsert.error) {
    await admin.from("teachers").upsert({ id: profileId }, { onConflict: "id" });
  }
  return profileId;
}
