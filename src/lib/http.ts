import { NextResponse } from "next/server";
import { ApiError } from "@/lib/types";
import { ZodError } from "zod";

export function json<T>(data: T, status = 200) {
  return NextResponse.json(data, { status });
}

export function handleError(err: unknown) {
  if (err instanceof ApiError) {
    return json({ error: err.code, message: err.message }, err.status);
  }
  if (err instanceof ZodError) {
    return json(
      { error: "validation_error", message: err.flatten() },
      400
    );
  }
  console.error(err);
  return json({ error: "internal_error", message: "Unexpected server error" }, 500);
}
