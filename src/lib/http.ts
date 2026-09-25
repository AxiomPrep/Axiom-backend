import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { ApiError } from "@/lib/types";
import { ZodError } from "zod";
import { applyCors } from "@/lib/cors";

async function withCors(res: NextResponse) {
  const origin = (await headers()).get("origin");
  return applyCors(res, origin);
}

export async function json<T>(data: T, status = 200) {
  return withCors(NextResponse.json(data, { status }));
}

export async function handleError(err: unknown) {
  if (err instanceof ApiError) {
    return json({ error: err.code, message: err.message }, err.status);
  }
  if (err instanceof ZodError) {
    return json({ error: "validation_error", message: err.flatten() }, 400);
  }
  const pg = err as { message?: string; code?: string };
  if (pg?.message) {
    console.error(err);
    return json({ error: pg.code || "db_error", message: pg.message }, 400);
  }
  console.error(err);
  return json({ error: "internal_error", message: "Unexpected server error" }, 500);
}
