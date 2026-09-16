import { assertCronSecret } from "@/lib/cron";
import { handleError, json } from "@/lib/http";
import { repairCatalog } from "@/lib/repair";

async function run(req: Request) {
  assertCronSecret(req);
  const result = await repairCatalog();
  return json(result);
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
