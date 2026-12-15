import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const endpoint = "/api/learning/lessons/gradient-descent";
const entry = fileURLToPath(new URL("./local-server.mjs", import.meta.url));

async function start(filename) {
  const child = spawn(process.execPath, [entry], {
    env: { ...process.env, ZHIXU_LEARNING_PORT: "0", ZHIXU_LEARNING_DB: filename },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  const closed = once(child, "exit");
  const output = await Promise.race([
    once(child.stdout, "data").then(([chunk]) => chunk.toString()),
    closed.then(([code]) => { throw new Error(`学习服务启动失败：${code}`); }),
  ]);
  const address = /http:\/\/127\.0\.0\.1:\d+/.exec(output)?.[0];
  assert.ok(address, output);
  return { address, async stop() { child.kill(); await closed; } };
}

test("HTTP 学习流程、补练、确认归档和重启后的隔离记录", { timeout: 15000 }, async () => {
  const scratch = resolve(".local");
  mkdirSync(scratch, { recursive: true });
  const directory = mkdtempSync(join(scratch, "test-"));
  const filename = join(directory, "learn.sqlite");
  let server;
  let cookie;
  async function call(path = "", body, session = cookie, headers = {}) {
    return fetch(server.address + endpoint + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { ...(session ? { Cookie: session } : {}), ...(body ? { "Content-Type": "application/json" } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }
  async function submit(questionId, derivative, nextX, requestId = randomUUID()) {
    const res = await call("/attempts", { questionId, derivative, nextX, requestId });
    assert.equal(res.status, 200);
    return res.json();
  }
  try {
    server = await start(filename);
    const page = await fetch(server.address + "/learning-demo/index.html");
    assert.equal(page.status, 200);
    assert.match(await page.text(), /学习率与梯度下降/);
    const initial = await call();
    const setCookie = initial.headers.get("set-cookie");
    assert.match(setCookie, /HttpOnly; SameSite=Strict/);
    cookie = setCookie.split(";")[0];
    const state = await initial.json();
    assert.equal(state.question.id, "gd-first");
    assert.equal(state.lesson.source.page, 16);
    assert.equal(state.question.answer, undefined);
    const requestId = randomUUID();
    const wrong = await submit("gd-first", 2, 1.8, requestId);
    assert.equal(wrong.attempt.step, "计算梯度");
    assert.equal(wrong.stage, "review");
    assert.deepEqual(wrong.notes, []);
    const duplicate = await submit("gd-first", 2, 1.8, requestId);
    assert.equal(duplicate.attempt.id, wrong.attempt.id);
    assert.equal(duplicate.attempts.length, 1);
    assert.equal((await call("/attempts", { questionId: "gd-first", derivative: 4, nextX: 1.6, requestId })).status, 409);
    assert.equal((await call("/notes", { attemptId: wrong.attempt.id })).status, 409);
    const signError = await submit("gd-review", 6, 3.6);
    assert.equal(signError.attempt.step, "更新位置");
    const review = await submit("gd-review", 6, 2.4);
    assert.equal(review.stage, "variant");
    assert.equal(review.attempts.find((a) => a.id === wrong.attempt.id).canArchive, true);
    const passed = await submit("gd-variant", 4, -0.4);
    assert.equal(passed.stage, "passed");
    const other = await call("", undefined, "");
    const otherCookie = other.headers.get("set-cookie").split(";")[0];
    assert.equal((await other.json()).stage, "initial");
    assert.equal((await call("/notes", { attemptId: wrong.attempt.id }, otherCookie)).status, 409);
    assert.equal((await call("/notes", { attemptId: wrong.attempt.id }, cookie, { Origin: "http://example.invalid" })).status, 403);
    const saved = await call("/notes", { attemptId: wrong.attempt.id });
    assert.equal(saved.status, 200);
    assert.deepEqual((await saved.json()).notes[0].correction, { questionId: "gd-review", derivative: 6, nextX: 2.4 });
    const repeated = await call("/notes", { attemptId: wrong.attempt.id });
    assert.equal((await repeated.json()).notes.length, 1);
    await server.stop();
    server = await start(filename);
    const restored = await (await call()).json();
    assert.equal(restored.stage, "passed");
    assert.equal(restored.attempts.length, 4);
    assert.equal(restored.notes.length, 1);
    assert.deepEqual((await (await call("", undefined, otherCookie)).json()).attempts, []);
  } finally {
    if (server) await server.stop();
    for (const suffix of ["", "-wal", "-shm"]) rmSync(filename + suffix, { force: true });
    rmdirSync(directory);
  }
});
