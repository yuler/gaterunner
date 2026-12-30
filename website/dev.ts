/**
 * 本地开发服务器：Bun 直接加载 index.html（自动打包 TS，支持 HMR），
 * /api/* 转发给 Go 服务（mise 任务 api:dev 用 air 热重载）。
 */
import { networkInterfaces } from "node:os";
import index from "./index.html";

const API_ORIGIN = process.env.API_ORIGIN ?? "http://127.0.0.1:8080";
const PORT = Number(process.env.WEB_PORT ?? 5173);
const HOST = process.env.WEB_HOST ?? "0.0.0.0";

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

function isAddrInUse(err: unknown): boolean {
  return typeof err === "object" && err !== null && "code" in err && err.code === "EADDRINUSE";
}

const MAX_PORT_TRIES = 20;

function startServer(preferredPort: number) {
  const serve = (port: number) =>
    Bun.serve({
      port,
      // 监听所有网卡，方便同一 Wi-Fi 下用手机/平板真机测试。
      hostname: HOST,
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

  if (preferredPort === 0) return serve(0);

  for (let i = 0; i < MAX_PORT_TRIES; i++) {
    const port = preferredPort + i;
    if (port > 65535) break;
    try {
      return serve(port);
    } catch (err) {
      if (!isAddrInUse(err)) throw err;
    }
  }
  return serve(0);
}

const server = startServer(PORT);

/** 本机的局域网 IPv4 地址。 */
function lanAddresses(): string[] {
  const out: string[] = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family === "IPv4" && !a.internal) out.push(a.address);
    }
  }
  return out;
}

if (PORT !== 0 && server.port !== PORT) {
  console.log(`port ${PORT} 已被占用，自动切换至 ${server.port}`);
}
console.log(`website dev: http://localhost:${server.port}/  (api → ${API_ORIGIN})`);
if (HOST === "0.0.0.0") {
  for (const ip of lanAddresses()) console.log(`  局域网: http://${ip}:${server.port}/`);
}
