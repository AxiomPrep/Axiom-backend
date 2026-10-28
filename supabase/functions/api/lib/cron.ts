import { ApiError } from "@/lib/types";

export function assertCronSecret(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    throw new ApiError(503, "cron_unconfigured", "CRON_SECRET is not set");
  }
  const header = req.headers.get("authorization");
  const bearer = header?.startsWith("Bearer ") ? header.slice(7) : null;
  const provided = bearer || req.headers.get("x-cron-secret");
  if (provided !== secret) {
    throw new ApiError(401, "unauthorized", "Invalid cron secret");
  }
}
