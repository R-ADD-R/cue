const endpoint = "/api/learning/lessons/gradient-descent";
const $ = (id) => document.getElementById(id);
const form = $("attempt");
const rate = $("rate");
const chart = $("chart");
let state;
let pending;
let busy = false;

function draw() {
  const eta = rate.valueAsNumber;
  const values = Array.from({ length: 11 }, (_, i) => 2 * (1 - 2 * eta) ** i);
  const limit = Math.max(2.25, ...values.map(Math.abs)) * 1.05;
  const points = values.map((x, i) => [50 + i * 44, 100 - x * 78 / limit]);
  $("rate-value").value = eta.toFixed(2);
  chart.innerHTML = `
    <path d="M50 16 V184 H490 M50 100 H490" fill="none" stroke="#969891" />
    <text x="9" y="23" fill="#515f50" font-size="12">位置</text>
    <text x="28" y="104" fill="#515f50" font-size="12">0</text>
    <text x="423" y="207" fill="#515f50" font-size="12">迭代次数</text>
    <polyline points="${points.map((p) => p.join(",")).join(" ")}" fill="none" stroke="#365e47" stroke-width="2.5" />
    ${points.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4" fill="#365e47" />`).join("")}
  `;
  const description = eta === 0 ? "位置不变" : eta < 0.5 ? "从同一侧接近 0" : eta === 0.5 ? "一步到 0"
    : eta < 1 ? "交替越过 0，幅度逐步减小" : eta === 1 ? "交替越过 0，幅度不变" : "交替越过 0，幅度越来越大";
  $("behavior").textContent = `${description}。第 10 步 x₁₀ ≈ ${Number(values.at(-1).toFixed(4))}。`;
  chart.setAttribute("aria-label", `学习率 ${eta}，${description}`);
}

async function request(path = "", body) {
  const res = await fetch(endpoint + path, body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const result = await res.json();
  if (!res.ok) throw new Error(result.error);
  return result;
}

function renderState(result) {
  state = result;
  $("status").textContent = state.status;
  const q = state.question;
  $("question").textContent = q
    ? `${q.title}。当 f(x) = x²、x₀ = ${q.x0}、学习率为 ${q.rate} 时，请计算梯度和第一步更新后的位置。`
    : "本节练习已通过。可以回看作答并归档已经订正的错步。";
  form.hidden = !q;
  const { title, page, section, takeaway } = state.lesson.source;
  $("source").textContent = `依据：《${title}》第 ${page} 页，${section}。${takeaway}`;
  const last = state.attempts[0];
  $("feedback").textContent = last ? last.correct ? last.hint : `首个错步 · ${last.step}。${last.hint}` : "";
  $("history").replaceChildren(...(state.attempts.length ? state.attempts.map(historyItem) : [item("还没有作答。")]));
  $("notes").replaceChildren(...(state.notes.length ? state.notes.map((note) => {
    const el = item(`${note.step} · ${note.hint}`);
    const correction = document.createElement("p");
    correction.textContent = `订正验证：梯度 ${note.correction.derivative}，新位置 ${note.correction.nextX}。`;
    el.append(correction);
    return el;
  }) : [item("完成订正后，可确认保存错步。")]));
}

function item(text) {
  const li = document.createElement("li");
  li.textContent = text;
  return li;
}

function historyItem(attempt) {
  const el = item(`${attempt.correct ? "通过" : attempt.step + "待订正"} · 梯度 ${attempt.derivative}，新位置 ${attempt.nextX}`);
  if (attempt.canArchive) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "确认存入错题本";
    button.addEventListener("click", () => run(() => request("/notes", { attemptId: attempt.id })));
    el.append(" ", button);
  }
  return el;
}

async function run(operation) {
  if (busy) return;
  busy = true;
  $("error").textContent = "";
  document.querySelectorAll("button").forEach((button) => { button.disabled = true; });
  try {
    renderState(await operation());
  } catch (error) {
    $("error").textContent = error.message || "无法读取学习记录，请刷新后重试。";
  } finally {
    document.querySelectorAll("button").forEach((button) => { button.disabled = false; });
    busy = false;
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!state?.question || busy) return;
  const answer = {
    questionId: state.question.id,
    derivative: $("derivative").valueAsNumber,
    nextX: $("next-x").valueAsNumber,
  };
  const serialized = JSON.stringify(answer);
  if (pending?.serialized !== serialized) pending = { serialized, requestId: crypto.randomUUID() };
  void run(async () => {
    const response = await request("/attempts", { ...answer, requestId: pending.requestId });
    pending = undefined;
    form.reset();
    return response;
  });
});
rate.addEventListener("input", draw);
draw();
void run(() => request());
