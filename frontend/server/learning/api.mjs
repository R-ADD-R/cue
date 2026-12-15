import { resolve } from "node:path";
import { getLesson } from "./catalog.mjs";
import { LearningConflict, openLearningStore } from "./store.mjs";

const COOKIE = "zhixu_learning";
const MAX_JSON = 4096;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const SESSION_ID = /^[a-f0-9]{64}$/;
let localHandler;

export function learningRequest(request) {
  if (!localHandler) {
    const filename = process.env.ZHIXU_LEARNING_DB || ".local/learning.sqlite";
    localHandler = createLearningHandler(openLearningStore(filename === ":memory:" ? filename : resolve(filename)));
  }
  return localHandler(request);
}

export function createLearningHandler(store) {
  return async (request) => {
    const url = new URL(request.url);
    const match = /^\/api\/learning\/lessons\/([a-z0-9-]+)(?:\/(attempts|notes))?\/?$/.exec(url.pathname);
    const lesson = match && getLesson(match[1]);
    if (!lesson) return reply({ error: "未找到课程练习。" }, 404);
    const action = match[2];
    const method = action ? "POST" : "GET";
    if (request.method !== method) return reply({ error: "请求方式不支持。" }, 405, { Allow: method });
    const id = (request.headers.get("cookie") ?? "").split(";").map((part) => part.trim())
      .find((part) => part.startsWith(COOKIE + "="))?.slice(COOKIE.length + 1);
    const learner = id && SESSION_ID.test(id) && store.learnerExists(id) ? id : null;
    if (method === "GET") {
      const session = learner ?? store.createLearner();
      const headers = learner ? {} : {
        "Set-Cookie": `${COOKIE}=${session}; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000${url.protocol === "https:" ? "; Secure" : ""}`,
      };
      return reply(store.snapshot(session, lesson), 200, headers);
    }
    if (!learner) return reply({ error: "请先打开练习页面。" }, 401);
    const origin = request.headers.get("origin");
    if (origin && origin !== url.origin) return reply({ error: "练习请求需要来自当前页面。" }, 403);
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return reply({ error: "请求需要 JSON 格式。" }, 415);
    }
    if (Number(request.headers.get("content-length")) > MAX_JSON) {
      return reply({ error: "作答数据过长。" }, 413);
    }
    try {
      const body = await readJson(request);
      if (!body || typeof body !== "object" || Array.isArray(body)) throw new TypeError();
      if (action === "attempts") {
        const { requestId, questionId, derivative, nextX } = body;
        if (typeof requestId !== "string" || !UUID.test(requestId) || typeof questionId !== "string"
          || questionId.length > 80 || !Number.isFinite(derivative) || !Number.isFinite(nextX)) {
          return reply({ error: "请提交有效的题号、梯度和更新位置。" }, 400);
        }
        return reply(store.submit(learner, lesson, { requestId, questionId, derivative, nextX }));
      }
      if (!Number.isSafeInteger(body.attemptId) || body.attemptId < 1) {
        return reply({ error: "作答编号无效。" }, 400);
      }
      return reply(store.confirmNote(learner, lesson, body.attemptId));
    } catch (error) {
      if (error instanceof LearningConflict) return reply({ error: error.message }, 409);
      if (error instanceof RangeError) return reply({ error: "作答数据过长。" }, 413);
      if (error instanceof SyntaxError || error instanceof TypeError) return reply({ error: "作答格式无效。" }, 400);
      throw error;
    }
  };
}

async function readJson(request) {
  const reader = request.body?.getReader();
  if (!reader) throw new SyntaxError();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_JSON) {
        await reader.cancel();
        throw new RangeError();
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks, length).toString("utf8"));
  } finally {
    reader.releaseLock();
  }
}

function reply(body, status = 200, headers = {}) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}
