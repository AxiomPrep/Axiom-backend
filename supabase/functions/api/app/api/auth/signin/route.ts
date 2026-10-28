import { z } from "zod";
import { handleError, json } from "@/lib/http";
import { ApiError } from "@/lib/types";
import { authSessionJson, createPublicAuthClient } from "@/lib/supabase/public";

const schema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(72),
});

export async function POST(req: Request) {
  try {
    const body = schema.parse(await req.json());
    const supabase = createPublicAuthClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: body.email,
      password: body.password,
    });

    if (error || !data.session) {
      throw new ApiError(401, "invalid_credentials", error?.message || "Invalid email or password");
    }

    const { persistAuthSession } = await import("@/lib/supabase/server");
    await persistAuthSession(data.session);
    return json(authSessionJson(data));
  } catch (err) {
    return handleError(err);
  }
}
