import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, normalize, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const allowedRoots = ["examples", "benchmarks", "packages/chart/dist"].map((path) => resolve(repositoryRoot, path));
const mimeTypes = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".ts": "text/plain; charset=utf-8", ".md": "text/plain; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8" };

function safePath(urlPath) {
  let decoded;
  try { decoded = decodeURIComponent(urlPath); } catch { return null; }
  const segments = decoded.split("/").filter(Boolean);
  if (segments.some((segment) => segment === "." || segment === ".." || segment.startsWith("."))) return null;
  const route = decoded.startsWith("/lib/") ? `/packages/chart/dist/${decoded.slice("/lib/".length)}` : decoded;
  const candidate = resolve(repositoryRoot, normalize(route).replace(/^[/\\]+/, ""));
  return allowedRoots.some((root) => candidate === root || relative(root, candidate) && !relative(root, candidate).startsWith("..")) ? candidate : null;
}

const server = createServer((request, response) => {
  const target = safePath(new URL(request.url ?? "/", "http://127.0.0.1").pathname);
  if (!target || !existsSync(target) || !statSync(target).isFile()) { response.writeHead(404); response.end("Not found"); return; }
  response.writeHead(200, { "content-type": mimeTypes[extname(target)] ?? "application/octet-stream", "cache-control": "no-store" });
  createReadStream(target).pipe(response);
});

const port = Number(process.env.EXAMPLES_PORT ?? 3000);
server.on("error", (error) => {
  if (error.code === "EADDRINUSE" && port === 3000) {
    console.error("port 3000 in use — stop the other server or set EXAMPLES_PORT");
  } else {
    console.error(`examples server failed: ${error.message}`);
  }
  process.exitCode = 1;
});
server.listen(port, "127.0.0.1", () => console.log(`examples server: http://127.0.0.1:${port}/examples/vanilla-js.html`));
