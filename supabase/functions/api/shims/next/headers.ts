import { getRequestContext } from "../../context.ts";

function parseCookieHeader(header: string | null): { name: string; value: string }[] {
  if (!header) return [];
  return header.split(";").flatMap((part) => {
    const idx = part.indexOf("=");
    if (idx === -1) return [];
    const name = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (!name) return [];
    return [{ name, value }];
  });
}

export async function headers() {
  return getRequestContext().request.headers;
}

export async function cookies() {
  const ctx = getRequestContext();
  const existing = parseCookieHeader(ctx.request.headers.get("cookie"));
  return {
    getAll() {
      return existing;
    },
    get(name: string) {
      return existing.find((c) => c.name === name);
    },
    set(name: string, value: string, options?: Record<string, unknown>) {
      ctx.cookiesToSet.push({ name, value, options: options ?? {} });
    },
    delete(name: string) {
      ctx.cookiesToSet.push({
        name,
        value: "",
        options: { path: "/", maxAge: 0 },
      });
    },
  };
}
