/**
 * 本地开发服务器：Bun 直接加载 index.html（自动打包 TS，支持 HMR），
 * /api/* 转发给 Go 服务（mise 任务 api:dev 用 air 热重载）。
 */
import index from "./index.html";

const API_ORIGIN = process.env.API_ORIGIN ?? "http://127.0.0.1:8080";
const PORT = Number(process.env.WEB_PORT ?? 5173);

/** 逐跳头部，不能原样转发。 */
const HOP = ["connection", "keep-alive", "transfer-encoding", "upgrade", "host", "content-length"];

async function proxy(req: Request, server: Bun.Server<undefined>): Promise<Response> {
  const url = new URL(req.url);
  const target = new URL(url.pathname + url.search, API_ORIGIN);
  const headers = new Headers(req.headers);
  for (const h of HOP) headers.delete(h);
  const ip = server.requestIP(req)?.address;
  if (ip) headers.set("x-forwarded-for", ip);
  try {
    const res = await fetch(target, {
      method: req.method,
      headers,
      body: req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer(),
      redirect: "manual",
    });
    const out = new Headers(res.headers);
    out.delete("content-encoding");
    out.delete("content-length");
    return new Response(res.body, { status: res.status, headers: out });
  } catch {
    return Response.json({ error: `api unavailable at ${API_ORIGIN}` }, { status: 502 });
  }
}

const PUBLIC_DIR = `${import.meta.dir}/public`;

/** public/ 下的文件按原路径从站点根目录提供（和生产构建一致）。 */
async function publicFile(pathname: string): Promise<Response | null> {
  const rel = decodeURIComponent(pathname).replace(/^\/+/, "");
  if (!rel || rel.split("/").some((p) => p === ".." || p.startsWith("."))) return null;
  const file = Bun.file(`${PUBLIC_DIR}/${rel}`);
  return (await file.exists()) ? new Response(file) : null;
}

const server = Bun.serve({
  port: PORT,
  development: { hmr: true, console: true },
  routes: {
    "/": index,
    "/api/*": proxy,
  },
  async fetch(req) {
    const res = await publicFile(new URL(req.url).pathname);
    return res ?? new Response("not found", { status: 404 });
  },
});

console.log(`website dev: ${server.url}  (api → ${API_ORIGIN})`);
