import { AsyncLocalStorage } from "node:async_hooks";

export type CookieToSet = {
  name: string;
  value: string;
  options: Record<string, unknown>;
};

export type RequestContext = {
  request: Request;
  cookiesToSet: CookieToSet[];
};

const storage = new AsyncLocalStorage<RequestContext>();

export function getRequestContext() {
  const ctx = storage.getStore();
  if (!ctx) {
    throw new Error("Request context missing");
  }
  return ctx;
}

export function runWithRequestContext<T>(ctx: RequestContext, fn: () => T) {
  return storage.run(ctx, fn);
}

export function serializeCookie(cookie: CookieToSet) {
  const parts = [`${cookie.name}=${cookie.value}`];
  const opts = cookie.options || {};
  const path = typeof opts.path === "string" ? opts.path : "/";
  parts.push(`Path=${path}`);
  if (typeof opts.maxAge === "number") parts.push(`Max-Age=${opts.maxAge}`);
  if (opts.expires instanceof Date) parts.push(`Expires=${opts.expires.toUTCString()}`);
  if (opts.httpOnly) parts.push("HttpOnly");
  if (opts.secure) parts.push("Secure");
  if (opts.sameSite) parts.push(`SameSite=${String(opts.sameSite)}`);
  return parts.join("; ");
}
