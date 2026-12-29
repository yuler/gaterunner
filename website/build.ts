/**
 * 生产构建：
 * 1. Bun.build 以 index.html 为入口，拆包、压缩，文件名带哈希；
 * 2. 复制 public/ 到 dist 根目录，注入 manifest 链接；
 * 3. 从入口沿静态 import 找出首屏模块，注入 <link rel="modulepreload">；
 * 4. 统计首屏 gzip 体积，超过预算直接失败。
 */
import { cp, readdir, rm } from "node:fs/promises";
import { dirname, join, relative } from "node:path";

const ROOT = import.meta.dir;
const DIST = join(ROOT, "dist");
const BUDGET_KB = 250;

await rm(DIST, { recursive: true, force: true });

const result = await Bun.build({
  entrypoints: [join(ROOT, "index.html")],
  outdir: DIST,
  target: "browser",
  format: "esm",
  minify: true,
  splitting: true,
  sourcemap: "linked",
  naming: {
    entry: "[name].[ext]",
    chunk: "assets/[name]-[hash].[ext]",
    asset: "assets/[name]-[hash].[ext]",
  },
  define: { "process.env.NODE_ENV": '"production"' },
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

await cp(join(ROOT, "public"), DIST, { recursive: true });

const htmlPath = join(DIST, "index.html");
let html = await Bun.file(htmlPath).text();

const entryMatch = html.match(/<script[^>]+type="module"[^>]+src="([^"]+)"/);
if (!entryMatch?.[1]) throw new Error("build: module entry script not found in index.html");
const entry = join(DIST, entryMatch[1]);

/** 匹配静态 import / export-from，不匹配动态 import()。 */
const STATIC_IMPORT =
  /(?:^|[;\s}])(?:import|export)\s*(?:[\w$*{},\s]+?\s*from\s*)?["']([^"']+\.js)["']/g;

async function staticGraph(file: string, seen = new Set<string>()): Promise<Set<string>> {
  if (seen.has(file)) return seen;
  seen.add(file);
  const code = await Bun.file(file).text();
  for (const m of code.matchAll(STATIC_IMPORT)) {
    const spec = m[1] as string;
    if (!spec.startsWith(".")) continue;
    await staticGraph(join(dirname(file), spec), seen);
  }
  return seen;
}

const initial = await staticGraph(entry);
const preloads = [...initial]
  .map((f) => `<link rel="modulepreload" crossorigin href="./${relative(DIST, f)}" />`)
  .join("");
html = html.replace(
  "</head>",
  `<link rel="manifest" href="/manifest.webmanifest" />${preloads}</head>`,
);
await Bun.write(htmlPath, html);

// ---------- 体积报告 ----------
async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else out.push(p);
  }
  return out;
}

const gz = async (f: string) => Bun.gzipSync(await Bun.file(f).bytes(), { level: 9 }).length;
const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;

let initialGz = await gz(htmlPath);
const rows: string[] = [];
for (const f of (await walk(DIST)).sort()) {
  if (f.endsWith(".map")) continue;
  const raw = Bun.file(f).size;
  const z = await gz(f);
  const isInitial = initial.has(f);
  if (isInitial) initialGz += z;
  const tag = f === htmlPath || isInitial ? "首屏" : f.endsWith(".js") ? "按需" : "静态";
  rows.push(
    `  ${tag}  ${relative(DIST, f).padEnd(40)} ${kb(raw).padStart(10)}  gz ${kb(z).padStart(9)}`,
  );
}
console.log(rows.join("\n"));
console.log(`\n首屏 gzip 合计 ${kb(initialGz)} / 预算 ${BUDGET_KB} KB`);
if (initialGz > BUDGET_KB * 1024) {
  console.error(`✗ 首屏体积超出预算 ${kb(initialGz - BUDGET_KB * 1024)}`);
  process.exit(1);
}
console.log("✓ 构建完成 → website/dist");
