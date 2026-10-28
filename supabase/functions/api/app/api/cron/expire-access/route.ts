import { assertCronSecret } from "@/lib/cron";
import { createAdminClient } from "@/lib/supabase/admin";
import { handleError, json } from "@/lib/http";

async function run(req: Request) {
  assertCronSecret(req);
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("expire_access");
  const { repairCatalog } = await import("@/lib/repair");
  const repair = await repairCatalog().catch((err: unknown) => ({
    ok: false,
    notes: [err instanceof Error ? err.message : "repair_failed"],
  }));
  return json({
    ok: true,
    expire: error ? { error: error.message } : data,
    repair,
  });
}

export async function GET(req: Request) {
  try {
    return await run(req);
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    return await run(req);
  } catch (err) {
    return handleError(err);
  }
}
