export function isSchemaError(error: { code?: string; message?: string } | null | undefined) {
  if (!error) return false;
  const code = String(error.code || "");
  const msg = String(error.message || "").toLowerCase();
  return (
    code === "42703" ||
    code === "42P01" ||
    code === "PGRST200" ||
    code === "PGRST204" ||
    code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("could not find a relationship") ||
    msg.includes("could not find the table") ||
    msg.includes("could not find the '") ||
    msg.includes("schema cache")
  );
}

export function rowsOrEmpty<T>(error: { code?: string; message?: string } | null, data: T[] | null): T[] {
  if (!error) return data ?? [];
  if (isSchemaError(error)) return [];
  throw error;
}
