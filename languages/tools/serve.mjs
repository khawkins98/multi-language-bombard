// Serves dist/ to this Mac and its Wi-Fi network. Usage: node tools/serve.mjs [port] [address]
import { createReadStream, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".webp": "image/webp", ".txt": "text/plain; charset=utf-8" };
const port = Number(process.argv[2] ?? 8138);

const handle = (request, response) => {
    const name = request.url.split("?")[0].slice(1) || "index.html";
    // Only files that are directly in dist/, so a request cannot reach anything else.
    if (request.method !== "GET" || !readdirSync(dist).includes(name)) return response.writeHead(404).end();
    response.writeHead(200, { "content-type": types[extname(name)] ?? "application/octet-stream", "cache-control": "no-store" });
    createReadStream(join(dist, name)).pipe(response);
};
// Wi-Fi only: other interfaces can be VPNs. Pass an address as the second argument to use another one.
const wifi = process.argv[3] ?? networkInterfaces().en0?.find((i) => i.family === "IPv4")?.address;
for (const host of new Set(["127.0.0.1", wifi].filter(Boolean))) createServer(handle).listen(port, host, () => console.log(`http://${host}:${port}/`));
