import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function walk(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, acc);
    else acc.push(full);
  }
  return acc;
}

function relRoutes(base) {
  return walk(base)
    .filter((f) => f.endsWith(`${path.sep}route.ts`) || f.endsWith("/route.ts"))
    .map((f) => path.relative(base, path.dirname(f)).split(path.sep).join("/"))
    .sort();
}

const orig = relRoutes(path.join(root, "src", "app", "api"));
const dest = relRoutes(path.join(root, "supabase", "functions", "api", "app", "api"));
const missing = orig.filter((x) => !dest.includes(x));
const extra = dest.filter((x) => !orig.includes(x));

const noMethods = orig.filter((p) => {
  const text = fs.readFileSync(path.join(root, "src", "app", "api", p, "route.ts"), "utf8");
  return ![...text.matchAll(/export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)\b/g)].length;
});

const specs = new Set();
for (const file of walk(path.join(root, "supabase", "functions", "api")).filter((f) => f.endsWith(".ts"))) {
  const text = fs.readFileSync(file, "utf8");
  for (const m of text.matchAll(/from\s+["']([^"']+)["']/g)) specs.add(m[1]);
  for (const m of text.matchAll(/import\(\s*["']([^"']+)["']\s*\)/g)) specs.add(m[1]);
}

const deno = JSON.parse(fs.readFileSync(path.join(root, "supabase", "functions", "api", "deno.json"), "utf8"));
const mapped = new Set(Object.keys(deno.imports || {}));
const unresolved = [...specs].filter((s) => {
  if (s.startsWith(".") || s.startsWith("node:") || s.startsWith("npm:")) return false;
  if (mapped.has(s)) return false;
  if (s.startsWith("@/") && mapped.has(s)) return false;
  return true;
});

console.log(JSON.stringify({
  orig: orig.length,
  dest: dest.length,
  missing,
  extra,
  noMethods,
  unresolved,
  specs: [...specs].filter((s) => !s.startsWith(".")).sort(),
}, null, 2));

if (missing.length || extra.length || noMethods.length || unresolved.length) {
  process.exitCode = 1;
}
