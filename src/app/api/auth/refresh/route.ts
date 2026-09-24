import { z } from "zod";
import { handleError, json } from "@/lib/http";
import { ApiError } from "@/lib/types";
import { authSessionJson, createPublicAuthClient } from "@/lib/supabase/public";

const schema = z.object({
  refresh_token: z.string().min(10),
});

export async function POST(req: Request) {
  try {
    const body = schema.parse(await req.json());
    const supabase = createPublicAuthClient();
    const { data, error } = await supabase.auth.refreshSession({
      refresh_token: body.refresh_token,
    });

    if (error || !data.session) {
      throw new ApiError(401, "refresh_failed", error?.message || "Could not refresh session");
    }

    const { persistAuthSession } = await import("@/lib/supabase/server");
    await persistAuthSession(data.session);
    return json(authSessionJson(data));
  } catch (err) {
    return handleError(err);
  }
}
