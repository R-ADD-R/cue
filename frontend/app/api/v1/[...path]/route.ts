import type { NextRequest } from "next/server";

export const runtime = "nodejs";

const forwardedHeaders = ["accept", "content-type", "cookie", "origin", "referer", "x-csrftoken"];
const returnedHeaders = ["cache-control", "content-disposition", "content-type", "location", "vary"];

type Context = { params: Promise<{ path: string[] }> };

async function proxy(request: NextRequest, context: Context) {
  const { path } = await context.params;
  const base = process.env.CUE_API_ORIGIN || process.env.ZHIXU_API_ORIGIN || "http://127.0.0.1:8010";
  const target = new URL("/api/v1/" + path.map(encodeURIComponent).join("/") + "/", base);
  target.search = request.nextUrl.search;
  const headers = new Headers({ Connection: "close" });
  for (const name of forwardedHeaders) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  const init: RequestInit = {
    method: request.method, headers, redirect: "manual", signal: request.signal, cache: "no-store",
  };
  try {
    // Local Django serves WSGI and expects an explicit length for uploads.
    if (request.body && request.method !== "GET" && request.method !== "HEAD") {
      init.body = await request.arrayBuffer();
    }
    const response = await fetch(target, init);
    const resultHeaders = new Headers();
    for (const name of returnedHeaders) {
      const value = response.headers.get(name);
      if (value !== null) resultHeaders.set(name, value);
    }
    for (const cookie of response.headers.getSetCookie()) resultHeaders.append("set-cookie", cookie);
    return new Response(response.body, { status: response.status, headers: resultHeaders });
  } catch (error) {
    if (request.signal.aborted) throw error;
    return Response.json({ error: "backend_unavailable", message: "无法连接 Django 服务，请稍后重试。" }, { status: 502 });
  }
}

export { proxy as GET, proxy as POST, proxy as PATCH, proxy as DELETE, proxy as HEAD };

