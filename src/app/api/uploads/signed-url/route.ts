import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { createSignedUpload } from "@/lib/uploads";

const schema = z.object({
  filename: z.string().min(1).max(200),
  kind: z.enum(["content"]).default("content"),
  folder: z.string().min(1).max(200).optional(),
});

export async function POST(req: Request) {
  try {
    const { profile } = await requireRole(["teacher", "admin"]);
    const body = schema.parse(await req.json());
    const upload = await createSignedUpload({
      kind: body.kind,
      userId: profile.id,
      filename: body.filename,
      folder: body.folder || `teachers/${profile.id}`,
    });
    return json(upload);
  } catch (err) {
    return handleError(err);
  }
}
