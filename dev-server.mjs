import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import * as api from "./api/db.js";

const PORT = Number(process.env.PORT) || 3000;

createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname === "/api/db") {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const request = new Request(url, {
        method: req.method,
        headers: req.headers,
        body: req.method === "GET" || req.method === "HEAD" ? undefined : Buffer.concat(chunks),
      });
      const handler = api[req.method];
      const response = handler ? await handler(request) : new Response("Method Not Allowed", { status: 405 });
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    if (url.pathname === "/" || url.pathname === "/index.html") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(await readFile(new URL("./index.html", import.meta.url)));
      return;
    }
    res.writeHead(404).end("Not found");
  } catch (e) {
    console.error(e);
    res.writeHead(500, { "content-type": "application/json" }).end(JSON.stringify({ error: String(e.message || e) }));
  }
}).listen(PORT, () => console.log(`FIM dev server on http://localhost:${PORT}`));
