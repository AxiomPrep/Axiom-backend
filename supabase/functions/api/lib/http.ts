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
  console.error(err);
  const message =
    err instanceof Error
      ? err.message
      : typeof err === "object" && err && "message" in err && typeof (err as { message: unknown }).message === "string"
        ? (err as { message: string }).message
        : "Unexpected server error";
  return json({ error: "internal_error", message }, 500);
}
