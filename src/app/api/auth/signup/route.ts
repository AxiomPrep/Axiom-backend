import { z } from "zod";
import { handleError, json } from "@/lib/http";
import { ApiError } from "@/lib/types";
import { authSessionJson, createPublicAuthClient } from "@/lib/supabase/public";

const schema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(72),
  full_name: z.string().min(1).max(120).optional(),
  exam_track: z.enum(["jee", "neet", "both"]).optional(),
});

export async function POST(req: Request) {
  try {
    const body = schema.parse(await req.json());
    const supabase = createPublicAuthClient();
    const origin = process.env.NEXT_PUBLIC_APP_URL || process.env.FRONTEND_ORIGIN;

    const { data, error } = await supabase.auth.signUp({
      email: body.email,
      password: body.password,
      options: {
        emailRedirectTo: origin || undefined,
        data: {
          full_name: body.full_name ?? body.email.split("@")[0],
          exam_track: body.exam_track ?? "both",
        },
      },
    });

    if (error) {
      throw new ApiError(400, "signup_failed", error.message);
    }

    if (data.session) {
      const { persistAuthSession } = await import("@/lib/supabase/server");
      await persistAuthSession(data.session);
    }

    return json(authSessionJson(data), data.session ? 201 : 200);
  } catch (err) {
    return handleError(err);
  }
}
