import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL(process.argv.includes("--preview") ? "../.preview/" : "../dist/", import.meta.url));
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
  ".mp4": "video/mp4",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
};

const notFound = await readFile(join(ROOT, "404.html"), "utf8").catch(() => "Not found. Run npm run build first.");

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
  console.log(`SwitchHack serving dist/ at http://localhost:${PORT}/`);
  console.log("Trailing slashes are handled: /games redirects to /games/, which serves games/index.html.");
});

const shutdown = () => server.close(() => process.exit(0));
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
