import { requireAdminAccess } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createSignedContentUrl } from "@/lib/content";
import { handleError, json } from "@/lib/http";
import { isSchemaError } from "@/lib/schema";
import { uploadContentBytes } from "@/lib/uploads";
import { ensureChapter, ensureFacultyTeacher } from "@/lib/faculty";
import { ApiError } from "@/lib/types";

const MODULES = new Set([
  "lectures",
  "problem_solving",
  "pyqs_solving",
  "one_shots",
  "revision",
  "notes_pdf",
  "important_pdfs",
]);

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function mapModule(raw: string | null): string | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (MODULES.has(v)) return v;
  if (v.includes("lecture") || v.includes("teacher") || v.includes("youtube") || v === "top_teachers") {
    return "lectures";
  }
  if (v.includes("important")) return "important_pdfs";
  if (v.includes("note") || v.includes("pdf") || v.includes("excel") || v.includes("sheet")) return "notes_pdf";
  if (v.includes("pyq")) return "pyqs_solving";
  if (v.includes("one")) return "one_shots";
  if (v.includes("revision")) return "revision";
  if (v.includes("problem") || v.includes("practice")) return "problem_solving";
  return null;
}

function looksLikeYoutube(url: string) {
  return /youtube\.com|youtu\.be/i.test(url);
}

async function parsePayload(req: Request) {
  const ctype = req.headers.get("content-type") || "";
  if (ctype.includes("multipart/form-data")) {
    const form = await req.formData();
    const file = form.get("file");
    return {
      title: String(form.get("title") || "").trim(),
      destination: String(form.get("destination") || form.get("destination_id") || "").trim(),
      moduleKey: String(form.get("module") || form.get("slot_id") || "").trim(),
      teacher: String(form.get("teacher") || "").trim() || null,
      subject_id: String(form.get("subject_id") || form.get("subject") || "").trim() || null,
      chapter_id: String(form.get("chapter_id") || form.get("chapter") || "").trim() || null,
      class_level: String(form.get("class_level") || form.get("class") || "").trim() || null,
      external_url:
        String(
          form.get("external_url") || form.get("youtube_url") || form.get("pdf_url") || form.get("link") || ""
        ).trim() || null,
      type: String(form.get("type") || "").trim() || null,
      description: String(form.get("description") || "").trim() || null,
      is_published: String(form.get("is_published") || "true") !== "false",
      is_free_preview: String(form.get("is_free_preview") || "false") === "true",
      file: file instanceof File && file.size > 0 ? file : null,
    };
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  return {
    title: String(body.title || "").trim(),
    destination: String(body.destination || body.destination_id || "").trim(),
    moduleKey: String(body.module || body.slot_id || "").trim(),
    teacher: body.teacher ? String(body.teacher) : null,
    subject_id: body.subject_id ? String(body.subject_id) : body.subject ? String(body.subject) : null,
    chapter_id: body.chapter_id ? String(body.chapter_id) : body.chapter ? String(body.chapter) : null,
    class_level: body.class_level ? String(body.class_level) : body.class ? String(body.class) : null,
    external_url: body.external_url
      ? String(body.external_url)
      : body.youtube_url
        ? String(body.youtube_url)
        : body.pdf_url
          ? String(body.pdf_url)
          : body.link
            ? String(body.link)
            : null,
    type: body.type ? String(body.type) : null,
    description: body.description ? String(body.description) : null,
    is_published: body.is_published !== false,
    is_free_preview: body.is_free_preview === true,
    file: null as File | null,
  };
}

export async function GET() {
  try {
    await requireAdminAccess();
    const admin = createAdminClient();
    const { data, error } = await admin.from("contents").select("*").order("created_at", { ascending: false });
    if (error) throw error;
    return json({ contents: data ?? [] });
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    const { profile } = await requireAdminAccess();
    const payload = await parsePayload(req);
    if (!payload.title || payload.title.length < 2) {
      throw new ApiError(400, "title_required", "title is required");
    }

    let storagePath: string | null = null;
    let fileUrl: string | null = null;
    if (payload.file) {
      const bytes = await payload.file.arrayBuffer();
      const uploaded = await uploadContentBytes({
        userId: profile.email || profile.id,
        filename: payload.file.name || "upload.bin",
        bytes,
        contentType: payload.file.type || undefined,
        folder: `admin/${(profile.email || profile.id).replace(/[^a-zA-Z0-9._-]/g, "_")}`,
      });
      storagePath = uploaded.storage_path;
      const signed = await createSignedContentUrl(storagePath);
      fileUrl = signed.url;
    }

    const link = payload.external_url?.trim() || null;
    if (!storagePath && !link) {
      throw new ApiError(400, "file_required", "Upload a PDF/Excel file or provide a YouTube/PDF link");
    }

    const ext = payload.file?.name.split(".").pop()?.toLowerCase() || "";
    const type =
      payload.type === "video" || payload.type === "note_pdf" || payload.type === "original"
        ? payload.type
        : link && looksLikeYoutube(link)
          ? "video"
          : ext === "pdf" || ext === "xls" || ext === "xlsx" || ext === "csv" || payload.destination.toLowerCase().includes("pdf")
            ? "note_pdf"
            : link
              ? "video"
              : "note_pdf";

    const notes: string[] = [];
    if (payload.description) notes.push(payload.description);
    if (payload.destination) notes.push(`destination:${payload.destination}`);
    if (payload.teacher) notes.push(`teacher:${payload.teacher}`);
    if (payload.subject_id && !UUID.test(payload.subject_id)) notes.push(`subject:${payload.subject_id}`);
    if (payload.chapter_id && !UUID.test(payload.chapter_id)) notes.push(`chapter:${payload.chapter_id}`);

    const contentModule =
      mapModule(payload.moduleKey) || mapModule(payload.destination) || mapModule(payload.chapter_id);
    const classLevel = payload.class_level === "11" || payload.class_level === "12" ? payload.class_level : null;
    const teacherId =
      (await ensureFacultyTeacher({
        name: payload.teacher,
        subject: payload.subject_id,
      })) ||
      (UUID.test(profile.id) && profile.id !== "00000000-0000-0000-0000-000000000000" ? profile.id : null);
    const chapterId =
      (payload.chapter_id && UUID.test(payload.chapter_id) ? payload.chapter_id : null) ||
      (await ensureChapter({
        title: payload.chapter_id,
        subjectSlug: payload.subject_id,
        classLevel,
      }));
    const freePreview =
      payload.is_free_preview || /teacher/i.test(payload.destination) || payload.destination === "top-teachers";

    const admin = createAdminClient();

    const row: Record<string, unknown> = {
      title: payload.title,
      type,
      description: notes.join("\n") || null,
      storage_path: storagePath,
      external_url: link,
      chapter_id: chapterId,
      teacher_id: teacherId,
      module: contentModule,
      class_level: classLevel,
      is_published: payload.is_published,
      is_free_preview: freePreview,
    };

    let { data, error } = await admin.from("contents").insert(row).select("*").single();
    if (error && isSchemaError(error)) {
      const base = { ...row };
      delete base.module;
      delete base.class_level;
      const retry = await admin.from("contents").insert(base).select("*").single();
      data = retry.data;
      error = retry.error;
    }
    if (error && teacherId && /teacher/i.test(error.message || "")) {
      const { teacher_id: _t, ...withoutTeacher } = row;
      const retry = await admin.from("contents").insert(withoutTeacher).select("*").single();
      data = retry.data;
      error = retry.error;
    }
    if (error || !data) throw error || new ApiError(500, "insert_failed", "Could not save content");

    return json(
      {
        content: data,
        file_url: fileUrl,
        uploaded_by: { id: profile.id, email: profile.email, full_name: profile.full_name },
      },
      201
    );
  } catch (err) {
    return handleError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    await requireAdminAccess();
    const id = new URL(req.url).searchParams.get("id");
    if (!id || !UUID.test(id)) {
      throw new ApiError(400, "id_required", "id must be a content uuid");
    }
    const admin = createAdminClient();
    const { data: existing, error: findErr } = await admin
      .from("contents")
      .select("id, storage_path")
      .eq("id", id)
      .maybeSingle();
    if (findErr) throw findErr;
    if (!existing) throw new ApiError(404, "not_found", "Content not found");

    if (existing.storage_path) {
      const bucket = process.env.CONTENT_BUCKET || "axiom-content";
      await admin.storage.from(bucket).remove([existing.storage_path]);
    }

    const { error } = await admin.from("contents").delete().eq("id", id);
    if (error) throw error;
    return json({ deleted: true, id });
  } catch (err) {
    return handleError(err);
  }
}
