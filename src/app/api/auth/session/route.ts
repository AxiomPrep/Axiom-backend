import { z } from "zod";
import { handleError, json } from "@/lib/http";
import { ApiError } from "@/lib/types";
import { authSessionJson, createPublicAuthClient } from "@/lib/supabase/public";
import { persistAuthSession } from "@/lib/supabase/server";

const schema = z.object({
  access_token: z.string().min(20),
  refresh_token: z.string().min(10),
});

/** Frontend Google/email callback: send tokens so later API calls can use cookies or the same Bearer. */
export async function POST(req: Request) {
  try {
    const body = schema.parse(await req.json());
    const supabase = createPublicAuthClient();
    const { data, error } = await supabase.auth.setSession({
      access_token: body.access_token,
      refresh_token: body.refresh_token,
    });
    if (error || !data.session || !data.user) {
      throw new ApiError(401, "invalid_token", error?.message || "Invalid session");
    }
    await persistAuthSession(data.session);
    return json(authSessionJson(data));
  } catch (err) {
    return handleError(err);
  }
}
