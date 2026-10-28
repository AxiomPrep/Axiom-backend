import { requireAdminAccess } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createSignedContentUrl } from "@/lib/content";
import { handleError, json } from "@/lib/http";
import { isSchemaError } from "@/lib/schema";
import { uploadContentBytes } from "@/lib/uploads";
import { ensureChapter, ensureFacultyTeacher } from "@/lib/faculty";
import { ApiError } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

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

function filenameWithExt(name: string, contentType?: string) {
  const raw = (name || "").trim() || "upload";
  if (/\.[a-z0-9]{2,8}$/i.test(raw)) return raw;
  if ((contentType || "").includes("spreadsheet") || (contentType || "").includes("excel")) return `${raw}.xlsx`;
  if ((contentType || "").includes("csv")) return `${raw}.csv`;
  return `${raw.replace(/\.+$/, "")}.pdf`;
}

type IncomingFile = {
  filename: string;
  bytes: ArrayBuffer;
  contentType?: string;
};

async function fileFromFormPart(value: FormDataEntryValue | null, fallbackName: string): Promise<IncomingFile | null> {
  if (!value || typeof value === "string") return null;
  const named = value as Blob & { name?: string; type?: string; arrayBuffer?: () => Promise<ArrayBuffer> };
  if (typeof named.arrayBuffer !== "function") return null;
  const bytes = await named.arrayBuffer();
  if (!bytes || bytes.byteLength === 0) return null;
  return {
    filename: (named.name && String(named.name).trim()) || fallbackName,
    bytes,
    contentType: named.type || undefined,
  };
}

function fileFromBase64(raw: unknown, filename: string, contentType?: string): IncomingFile | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const cleaned = raw.trim().replace(/^data:[^;]+;base64,/, "").replace(/\s/g, "");
  if (!cleaned) return null;
  const buf = Buffer.from(cleaned, "base64");
  if (!buf.length) return null;
  return {
    filename: filenameWithExt(filename || "upload", contentType),
    bytes: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    contentType: contentType || "application/pdf",
  };
}

function field(form: FormData, ...keys: string[]) {
  for (const key of keys) {
    const value = form.get(key);
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function fieldFromBody(body: Record<string, unknown>, ...keys: string[]) {
  for (const key of keys) {
    const value = body[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function payloadFromFields(
  get: (...keys: string[]) => string,
  file: IncomingFile | null,
  flags?: { published?: boolean; preview?: boolean }
) {
  return {
    title: get("title"),
    destination: get("destination", "destination_id"),
    moduleKey: get("module", "slot_id"),
    teacher: get("teacher") || null,
    subject_id: get("subject_id", "subject") || null,
    chapter_id: get("chapter_id", "chapter") || null,
    class_level: get("class_level", "class") || null,
    external_url: get("external_url", "youtube_url", "pdf_url", "link") || null,
    type: get("type") || null,
    description: get("description") || null,
    is_published: flags?.published ?? get("is_published") !== "false",
    is_free_preview: flags?.preview ?? get("is_free_preview") === "true",
    storage_path: get("storage_path") || null,
    file,
  };
}

async function payloadFromForm(form: FormData) {
  const fallbackName = filenameWithExt(field(form, "file_name", "filename") || "upload");
  const file =
    (await fileFromFormPart(form.get("file"), fallbackName)) ||
    (await fileFromFormPart(form.get("upload"), fallbackName)) ||
    (await fileFromFormPart(form.get("attachment"), fallbackName)) ||
    fileFromBase64(form.get("file_base64"), fallbackName, field(form, "file_content_type") || undefined);
  return payloadFromFields((...keys) => field(form, ...keys), file);
}

async function payloadFromJson(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const filename = filenameWithExt(
    String(body.file_name || body.filename || "upload"),
    body.file_content_type ? String(body.file_content_type) : undefined
  );
  return payloadFromFields(
    (...keys) => fieldFromBody(body, ...keys),
    fileFromBase64(body.file_base64 || body.file, filename, body.file_content_type ? String(body.file_content_type) : undefined),
    {
      published: body.is_published !== false,
      preview: body.is_free_preview === true,
    }
  );
}

function safeStoragePath(raw: string | null) {
  if (!raw) return null;
  const path = raw.replace(/\\/g, "/").replace(/^\/+/, "").trim();
  if (!path || path.includes("..")) return null;
  if (!path.startsWith("admin/") && !path.startsWith("teachers/")) return null;
  return path;
}

function usableLink(url: string | null) {
  if (!url) return null;
  const u = url.trim();
  if (!/^https?:\/\//i.test(u)) return null;
  if (u.includes("...")) return null;
  return u;
}

function titleFromFile(file: IncomingFile | null) {
  const name = (file?.filename || "").replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
  return name.length >= 2 ? name : "";
}

async function parsePayload(req: Request) {
  const url = new URL(req.url);
  const q = (key: string) => url.searchParams.get(key)?.trim() || "";
  const h = (key: string) => req.headers.get(key)?.trim() || "";
  const ctype = (req.headers.get("content-type") || "").toLowerCase();
  const copy = req.clone();
  const looksForm =
    ctype.includes("multipart/form-data") || ctype.includes("application/x-www-form-urlencoded");

  let parsed;
  if (looksForm) {
    try {
      parsed = await payloadFromForm(await req.formData());
    } catch (err) {
      console.error("[admin/contents] formdata_parse_failed", err);
      parsed = await payloadFromJson(copy);
    }
  } else {
    parsed = await payloadFromJson(req);
  }

  parsed.title =
    parsed.title ||
    q("title") ||
    h("x-admin-title") ||
    titleFromFile(parsed.file);
  parsed.destination = parsed.destination || q("destination") || h("x-admin-destination");
  parsed.moduleKey = parsed.moduleKey || q("module") || h("x-admin-module");
  parsed.teacher = parsed.teacher || q("teacher") || h("x-admin-teacher") || null;
  parsed.subject_id = parsed.subject_id || q("subject") || h("x-admin-subject") || null;
  parsed.chapter_id = parsed.chapter_id || q("chapter") || h("x-admin-chapter") || null;
  parsed.class_level = parsed.class_level || q("class_level") || h("x-admin-class") || null;
  parsed.external_url = usableLink(parsed.external_url || q("external_url") || q("pdf_url") || q("youtube_url"));
  return parsed;
}

export async function GET(req: Request) {
  try {
    await requireAdminAccess(req);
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
    const { profile } = await requireAdminAccess(req);
    let payload;
    try {
      payload = await parsePayload(req);
    } catch (err) {
      console.error("[admin/contents] body_parse_failed", err);
      throw new ApiError(
        400,
        "invalid_body",
        err instanceof Error ? err.message : "Could not read the upload body"
      );
    }
    if (!payload.title || payload.title.length < 2) {
      console.error("[admin/contents] title_required", {
        title: payload.title,
        filename: payload.file?.filename ?? null,
        destination: payload.destination,
      });
      throw new ApiError(400, "title_required", "title is required");
    }

    let storagePath = safeStoragePath(payload.storage_path);
    let fileUrl: string | null = null;
    if (payload.file) {
      const filename = filenameWithExt(payload.file.filename, payload.file.contentType);
      try {
        const uploaded = await uploadContentBytes({
          userId: profile.email || profile.id,
          filename,
          bytes: payload.file.bytes,
          contentType: payload.file.contentType,
          folder: `admin/${(profile.email || profile.id).replace(/[^a-zA-Z0-9._-]/g, "_")}`,
        });
        storagePath = uploaded.storage_path;
      } catch (err) {
        console.error("[admin/contents] invalid_extension_or_upload", {
          filename,
          contentType: payload.file.contentType,
          bytes: payload.file.bytes.byteLength,
          err,
        });
        throw err;
      }
    }
    if (storagePath) {
      const signed = await createSignedContentUrl(storagePath);
      fileUrl = signed.url;
    }

    const link = payload.external_url?.trim() || null;
    if (!storagePath && !link) {
      console.error("[admin/contents] file_required", {
        title: payload.title,
        filename: payload.file?.filename ?? null,
        has_file: Boolean(payload.file),
        has_link: Boolean(link),
      });
      throw new ApiError(400, "file_required", "Upload a PDF/Excel file or provide a YouTube/PDF link");
    }

    const ext = filenameWithExt(payload.file?.filename || "", payload.file?.contentType).split(".").pop()?.toLowerCase() || "";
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
    await requireAdminAccess(req);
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
