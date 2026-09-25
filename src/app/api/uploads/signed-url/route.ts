import { z } from "zod";
import { requireAdminAccess, requireRole } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { createSignedUpload } from "@/lib/uploads";

const schema = z.object({
  filename: z.string().min(1).max(200),
  kind: z.enum(["content"]).default("content"),
  folder: z.string().min(1).max(200).optional(),
});

export async function POST(req: Request) {
  try {
    let userId = "";
    let folder: string | undefined;
    try {
      const seeded = await requireAdminAccess(req);
      userId = seeded.profile.email || seeded.profile.id;
      folder = `admin/${String(userId).replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    } catch {
      const { profile } = await requireRole(["teacher", "admin"]);
      userId = profile.id;
      folder = `teachers/${profile.id}`;
    }
    const body = schema.parse(await req.json());
    const upload = await createSignedUpload({
      kind: body.kind,
      userId,
      filename: body.filename,
      folder: body.folder || folder,
    });
    return json(upload);
  } catch (err) {
    return handleError(err);
  }
}
