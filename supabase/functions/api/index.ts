import { Buffer } from "node:buffer";
import { applyCors } from "./lib/cors.ts";
import { NextResponse } from "./shims/next/server.ts";
import { runWithRequestContext, serializeCookie } from "./context.ts";
import { routes } from "./routes.gen.ts";

declare const Deno: {
  env: { toObject: () => Record<string, string> };
  serve: (handler: (req: Request) => Response | Promise<Response>) => void;
};

// Edge runtime forbids writing Deno.env / process.env. Use a plain copy instead.
(globalThis as { process?: { env: Record<string, string> } }).process = {
  env: { ...Deno.env.toObject() },
};
(globalThis as { Buffer?: typeof Buffer }).Buffer = Buffer;

type RouteHandler = (
  req: Request,
  ctx: { params: Promise<Record<string, string>> }
) => Promise<Response> | Response;

function apiPath(url: string) {
  const pathname = new URL(url).pathname.replace(/\/+$/, "") || "/";
  const stripped = pathname
    .replace(/^\/functions\/v1\/api(?:\/|$)/, "/")
    .replace(/^\/api(?:\/|$)/, "/");
  return stripped.replace(/^\/+/, "");
}

function matchRoute(path: string) {
  for (const route of routes) {
    const match = path.match(route.regex);
    if (!match) continue;
    const params: Record<string, string> = {};
    route.paramNames.forEach((name, i) => {
      params[name] = decodeURIComponent(match[i + 1] || "");
    });
    return { route, params };
  }
  return null;
}

function withCookies(res: Response, cookies: { name: string; value: string; options: Record<string, unknown> }[]) {
  const headers = new Headers(res.headers);
  for (const cookie of cookies) {
    headers.append("Set-Cookie", serializeCookie(cookie));
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

async function maybeRepair() {
  const g = globalThis as { __axiomRepaired?: boolean };
  if (g.__axiomRepaired) return;
  g.__axiomRepaired = true;
  try {
    const { repairCatalog } = await import("./lib/repair.ts");
    const result = await repairCatalog();
    console.info("[edge-repair]", result.ok ? "ok" : "failed", (result.notes || []).join(", "));
  } catch (err) {
    console.error("[edge-repair]", err instanceof Error ? err.message : err);
  }
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    return applyCors(new NextResponse(null, { status: 204 }), origin);
  }

  void maybeRepair();

  const path = apiPath(req.url);
  if (path === "health" || path === "") {
    return applyCors(
      NextResponse.json({
        ok: true,
        runtime: "supabase-edge",
        routes: routes.length,
      }),
      origin
    );
  }
  const matched = matchRoute(path);
  if (!matched) {
    return applyCors(
      NextResponse.json(
        { error: "not_found", message: `No API route for /api/${path}` },
        { status: 404 }
      ),
      origin
    );
  }

  const method = req.method.toUpperCase();
  const ctx = { request: req, cookiesToSet: [] as { name: string; value: string; options: Record<string, unknown> }[] };

  try {
    const mod = (await matched.route.load()) as Record<string, RouteHandler | undefined>;
    const handler = mod[method];
    if (typeof handler !== "function") {
      return applyCors(
        NextResponse.json(
          { error: "method_not_allowed", message: `${method} not allowed on /api/${path}` },
          { status: 405 }
        ),
        origin
      );
    }

    const res = await runWithRequestContext(ctx, () =>
      handler(req, { params: Promise.resolve(matched.params) })
    );
    return applyCors(withCookies(res, ctx.cookiesToSet), origin);
  } catch (err) {
    console.error("[api]", path, err);
    const message = err instanceof Error ? err.message : "Unexpected server error";
    return applyCors(
      NextResponse.json({ error: "internal_error", message }, { status: 500 }),
      origin
    );
  }
});
