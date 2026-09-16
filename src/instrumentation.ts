export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.AUTO_REPAIR === "false") return;
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return;

  try {
    const { repairCatalog } = await import("@/lib/repair");
    const result = await repairCatalog();
    console.info("[repair]", result.ok ? "ok" : "failed", result.notes.join(", "));
  } catch (err) {
    console.error("[repair] skipped", err instanceof Error ? err.message : err);
  }
}
