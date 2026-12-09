// Local static server for public/, with single-page fallback for the page routes.
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const publicDir = join(dirname(fileURLToPath(import.meta.url)), "..", "public");
const port = Number(process.env.PORT ?? 5173);
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".geojson": "application/geo+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

async function resolve(pathname) {
  const path = normalize(join(publicDir, decodeURIComponent(pathname)));
  if (!path.startsWith(publicDir)) return null;
  try {
    const info = await stat(path);
    return info.isFile() ? path : null;
  } catch {
    return null;
  }
}

createServer(async (request, response) => {
  const { pathname } = new URL(request.url, "http://localhost");
  let file = await resolve(pathname);
  // Page routes (no extension) fall back to the app shell; missing assets are 404s.
  if (!file && !extname(pathname)) file = join(publicDir, "index.html");
  if (!file) {
    response.writeHead(404, { "content-type": "text/plain" }).end("Not found");
    return;
  }
  response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
  response.end(await readFile(file));
}).listen(port, () => console.log(`Sargassum Outlook running at http://localhost:${port}`));
