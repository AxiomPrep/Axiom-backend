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

const methodsOf = (file) =>
  [...fs.readFileSync(file, "utf8").matchAll(/export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)\b/g)].map(
    (m) => m[1]
  );

const orig = {};
for (const file of walk(path.join(root, "src", "app", "api")).filter((f) => f.endsWith("route.ts"))) {
  const rel = path.relative(path.join(root, "src", "app", "api"), path.dirname(file)).split(path.sep).join("/");
  orig[rel] = methodsOf(file).sort().join(",");
}

const gen = fs.readFileSync(path.join(root, "supabase", "functions", "api", "routes.gen.ts"), "utf8");
const mismatches = [];
for (const [rel, methods] of Object.entries(orig)) {
  const pattern = rel.replace(/\[(.+?)\]/g, ":$1");
  const re = new RegExp(
    `pattern: "${pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[\\s\\S]*?methods: \\[([^\\]]*)\\]`,
    "m"
  );
  const m = gen.match(re);
  if (!m) {
    mismatches.push({ rel, pattern, issue: "missing in routes.gen.ts" });
    continue;
  }
  const listed = JSON.parse(`[${m[1]}]`).sort().join(",");
  if (listed !== methods) {
    mismatches.push({ rel, pattern, src: methods, gen: listed });
  }
}

console.log(JSON.stringify({ routes: Object.keys(orig).length, mismatches }, null, 2));
if (mismatches.length) process.exitCode = 1;
