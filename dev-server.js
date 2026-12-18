// 手元で動かすためのサーバー（Vercel には上げない。公開では api/ の関数がそのまま動く）
//   npm run dev → http://localhost:3000
// .env に DIFY_API_KEY があれば本物の Dify に、なければ試しの返事（モック）につなぐ。
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { Readable } from "node:stream";

if (existsSync(".env")) process.loadEnvFile(".env");

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = join(import.meta.dirname, "public");
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
};

if (!process.env.DIFY_API_KEY) {
  const { installMockDify } = await import("./test/mock-dify.js");
  installMockDify();
  process.env.DIFY_API_KEY = "app-mock";
  console.log("⚠️  .env に DIFY_API_KEY がないので、試しの返事（モック）で動かします");
}

const routes = {
  "POST /api/chat": async () => (await import("./api/chat.js")).POST,
  "GET /api/parameters": async () => (await import("./api/parameters.js")).GET,
  "POST /api/stop": async () => (await import("./api/stop.js")).POST,
};

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const route = routes[`${req.method} ${url.pathname}`];
    if (route) {
      const handler = await route();
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const request = new Request(url, {
        method: req.method,
        headers: req.headers,
        body: req.method === "GET" ? undefined : Buffer.concat(chunks),
      });
      const response = await handler(request);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) Readable.fromWeb(response.body).pipe(res);
      else res.end();
      return;
    }
    if (url.pathname.startsWith("/api/")) {
      res.writeHead(404).end();
      return;
    }
    // それ以外は public/ のファイルを返す
    const path = normalize(join(PUBLIC_DIR, url.pathname === "/" ? "index.html" : url.pathname));
    if (!path.startsWith(PUBLIC_DIR)) {
      res.writeHead(403).end();
      return;
    }
    const file = await readFile(path).catch(() => null);
    if (!file) {
      res.writeHead(404).end("Not Found");
      return;
    }
    res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" });
    res.end(file);
  } catch (err) {
    console.error(err);
    res.writeHead(500).end();
  }
}).listen(PORT, () => console.log(`http://localhost:${PORT}`));
