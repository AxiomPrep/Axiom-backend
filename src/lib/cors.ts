import { NextResponse } from "next/server";

function allowedOrigins(): string[] {
  const extra = (process.env.FRONTEND_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return Array.from(
    new Set(
      [
        process.env.FRONTEND_ORIGIN,
        process.env.NEXT_PUBLIC_APP_URL,
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        ...extra,
      ].filter((v): v is string => Boolean(v))
    )
  );
}

export function pickCorsOrigin(origin: string | null): string {
  const allowed = allowedOrigins();
  if (origin && isAllowedOrigin(origin, allowed)) return origin;
  return allowed[0] || "http://localhost:3000";
}

function isAllowedOrigin(origin: string, allowed: string[]): boolean {
  if (allowed.includes(origin)) return true;
  try {
    const host = new URL(origin).hostname;
    if (host === "localhost" || host === "127.0.0.1") return true;
    if (host === "axiomprep.com" || host.endsWith(".axiomprep.com")) return true;
    if (/axiom/i.test(host) && (host.endsWith(".vercel.app") || host.endsWith(".netlify.app") || host.endsWith(".onrender.com"))) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function applyCors(res: NextResponse, origin: string | null) {
  res.headers.set("Access-Control-Allow-Origin", pickCorsOrigin(origin));
  res.headers.set("Access-Control-Allow-Credentials", "true");
  res.headers.set("Access-Control-Allow-Methods", "GET,POST,PATCH,PUT,DELETE,OPTIONS");
  res.headers.set(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, apikey, X-Requested-With, x-admin-email, x-admin-title, x-admin-destination, x-admin-teacher, x-admin-subject, x-admin-chapter, x-admin-class, x-admin-module"
  );
  res.headers.set("Access-Control-Expose-Headers", "Authorization");
  res.headers.set("Vary", "Origin");
  return res;
}
