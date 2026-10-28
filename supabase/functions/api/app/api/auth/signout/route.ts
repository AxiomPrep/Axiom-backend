import { handleError, json } from "@/lib/http";
import { createAdminClient } from "@/lib/supabase/admin";
import { clearAuthSession } from "@/lib/supabase/server";

export async function POST(req: Request) {
  try {
    const header = req.headers.get("authorization");
    const token = header?.startsWith("Bearer ") ? header.slice(7) : null;
    if (token) {
      const admin = createAdminClient();
      await admin.auth.admin.signOut(token, "global");
    }
    await clearAuthSession().catch(() => undefined);
    return json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
