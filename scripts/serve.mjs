import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../dist/", import.meta.url));
const PORT = Number(process.env.PORT || 4173);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
};

const notFound = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Not found — S2 Signal</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#07090b;color:#f4f8f4;font-family:system-ui,sans-serif;padding:24px}
  .box{max-width:520px;border:1px solid #223039;border-radius:18px;background:#0d1215;padding:32px}
  p{color:#c3d0cb;line-height:1.6}
  .tag{font-family:ui-monospace,monospace;font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:#c8ff3d}
  a{display:inline-flex;margin-top:14px;min-height:44px;align-items:center;padding:0 18px;border-radius:999px;background:#c8ff3d;color:#0a1000;text-decoration:none;font-family:ui-monospace,monospace;font-size:11px;letter-spacing:.06em;text-transform:uppercase}
</style></head>
<body><main class="box"><p class="tag">404 / signal lost</p><h1>That page is not built.</h1><p>The address resolved to a file that is not in <code>dist/</code>. Try the answer page or the game index.</p><a href="/">Open the answer</a></main></body></html>`;

const server = createServer(async (request, response) => {
  const started = Date.now();
  let pathname = "/";
  try {
    const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
    pathname = decodeURIComponent(url.pathname);

    if (pathname.includes("\0")) throw new Error("Null byte in path");

    const safePath = normalize(pathname).replace(new RegExp(`^\\.\\.(?:\\${sep}|\\/)+`), "");
    let filePath = join(ROOT, safePath);

    if (!filePath.startsWith(ROOT)) {
      response.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Forbidden");
      return;
    }

    let info = await stat(filePath).catch(() => null);

    if (info && info.isDirectory() && !pathname.endsWith("/")) {
      response.writeHead(301, { Location: `${pathname}/${url.search}` });
      response.end();
      return;
    }

    if (info && info.isDirectory()) {
      filePath = join(filePath, "index.html");
      info = await stat(filePath).catch(() => null);
    }

    if (!info || !info.isFile()) {
      response.writeHead(404, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
      response.end(notFound);
      return;
    }

    const body = await readFile(filePath);
    const extension = extname(filePath).toLowerCase();
    const isHashedAsset = pathname.startsWith("/assets/");
    const isHtml = extension === ".html";

    response.writeHead(200, {
      "Content-Type": MIME[extension] || "application/octet-stream",
      "Content-Length": body.byteLength,
      "Cache-Control": isHashedAsset ? "public, max-age=31536000, immutable" : isHtml ? "no-cache" : "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
    });
    if (request.method === "HEAD") response.end();
    else response.end(body);
  } catch (error) {
    response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    response.end(`Server error: ${error.message}`);
  } finally {
    if (process.env.LOG !== "0") {
      console.log(`${request.method} ${pathname} ${Date.now() - started}ms`);
    }
  }
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(`Port ${PORT} is already in use. Set PORT to another value.`);
  } else {
    console.error(error);
  }
  process.exitCode = 1;
});

server.listen(PORT, () => {
  console.log(`S2 Signal serving dist/ at http://localhost:${PORT}/`);
  console.log("Trailing slashes are handled: /games redirects to /games/, which serves games/index.html.");
});

const shutdown = () => server.close(() => process.exit(0));
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
