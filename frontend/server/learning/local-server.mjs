import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { learningRequest } from "./api.mjs";

const assets = new Map([
  ["/learning-demo/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/learning-demo/demo.css", ["demo.css", "text/css; charset=utf-8"]],
  ["/learning-demo/demo.js", ["demo.js", "text/javascript; charset=utf-8"]],
]);
const port = Number(process.env.ZHIXU_LEARNING_PORT ?? 3210);
const server = createServer(async (incoming, outgoing) => {
  const actualPort = server.address().port;
  const host = incoming.headers.host;
  if (host !== `127.0.0.1:${actualPort}` && host !== `localhost:${actualPort}`) {
    outgoing.writeHead(403).end();
    return;
  }
  try {
    const url = new URL(`http://${host}${incoming.url}`);
    if (["/", "/learning-demo", "/learning-demo/"].includes(url.pathname) && incoming.method === "GET") {
      outgoing.writeHead(302, { Location: "/learning-demo/index.html" }).end();
      return;
    }
    const asset = assets.get(url.pathname);
    if (asset && incoming.method === "GET") {
      const content = await readFile(new URL(`../../public/learning-demo/${asset[0]}`, import.meta.url));
      outgoing.writeHead(200, { "Content-Type": asset[1], "Cache-Control": "no-store" }).end(content);
      return;
    }
    if (!url.pathname.startsWith("/api/learning/")) {
      outgoing.writeHead(404).end();
      return;
    }
    const request = new Request(url, {
      method: incoming.method,
      headers: incoming.headers,
      ...(incoming.method === "POST" ? { body: Readable.toWeb(incoming), duplex: "half" } : {}),
    });
    const response = await learningRequest(request);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) await pipeline(Readable.fromWeb(response.body), outgoing);
    else outgoing.end();
  } catch (error) {
    console.error(error);
    if (!outgoing.headersSent) outgoing.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
    outgoing.end(JSON.stringify({ error: "本地学习服务遇到错误。" }));
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`CUE练习 http://127.0.0.1:${server.address().port}/learning-demo/index.html`);
});
