"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/base/buttons/button";
import { Select, SelectItem } from "@/components/base/select/select";
import { Composer, type Attachment } from "@/components/zhixu/composer";
import { DiagramCard } from "@/components/zhixu/diagram-card";
import { Thread } from "@/components/zhixu/thread";
import { VizRenderer } from "@/components/zhixu/viz/renderer";
import { backend, type Chat, type Graph, type Reply, type Skill, type Space, type Transcript, type Turn } from "@/components/zhixu/backend-api";
import { ErrorNotice, useOperation } from "@/components/zhixu/connected-pages";
import { parseStudyCards, parseStudyReply } from "@/components/zhixu/study-card-format";
import type { Message, Mode } from "@/components/zhixu/types";

const lessonFunction = {
  type: "function", title: "参数 a 改变曲线", expression: "a*x^2",
  params: [{ name: "a", label: "系数 a", value: 1, min: -3, max: 3, step: 0.1 }],
  domain: { x: [-4, 4] as [number, number] },
} as const;

function GradientView() {
  const [rate, setRate] = useState(0.1);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(2);
  const [origin, setOrigin] = useState(2);
  const drawnPosition = useRef(2);
  useEffect(() => {
    if (!playing) return;
    if (step >= 8) { setPlaying(false); return; }
    const timer = window.setTimeout(() => setStep((old) => old + 1), 710);
    return () => window.clearTimeout(timer);
  }, [playing, step]);
  const x = 2 * (1 - 2 * rate) ** step;
  const limit = Math.max(3, Math.ceil(2 * Math.abs(1 - 2 * rate) ** 8));
  useEffect(() => {
    const from = step === 0 ? x : drawnPosition.current;
    setOrigin(from);
    if (step === 0 || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      drawnPosition.current = x;
      setPosition(x);
      return;
    }
    const start = performance.now();
    let frame = 0;
    function move(now: number) {
      const progress = Math.min(1, (now - start) / 425);
      drawnPosition.current = from + (x - from) * (1 - (1 - progress) ** 3);
      setPosition(drawnPosition.current);
      if (progress < 1) frame = requestAnimationFrame(move);
    }
    frame = requestAnimationFrame(move);
    return () => cancelAnimationFrame(frame);
  }, [step, x]);
  return <div className="zx-connected-demo zx-visual-frame">
    <VizRenderer spec={{ type: "function", title: "梯度下降的一次更新", expression: "x^2", params: [],
      domain: { x: [-limit, limit], y: [-0.25, limit ** 2 + 1] },
      annotations: [{ kind: "point", x: origin, label: "原位置", tone: "accent" },
        { kind: "point", x: position, label: "当前位置", tone: "review" }],
      caption: "当前目标函数 f(x) = x²，初始点为 x = 2。" }} />
    <div className="zx-connected-actions">
      <label>学习率 {rate.toFixed(2)} <input type="range" min={0.02} max={1.18} step={0.02} value={rate}
        onChange={(e) => { setRate(Number(e.currentTarget.value)); setPlaying(false); setStep(0); }}/></label>
      <Button size="xs" variant="secondary" disabled={step === 0} onClick={() => { setPlaying(false); setStep((old) => old - 1); }}>上一步</Button>
      <Button size="xs" variant="secondary" disabled={step >= 8} onClick={() => { setPlaying(false); setStep((old) => old + 1); }}>下一步</Button>
      <Button size="xs" variant="secondary" onClick={() => { if (step >= 8) setStep(0); setPlaying((old) => !old); }}>{playing ? "暂停" : step >= 8 ? "重播" : "播放"}</Button>
      <Button size="xs" variant="ghost" onClick={() => { setStep(0); setPlaying(false); }}>重置</Button>
    </div>
    <p aria-live="polite">第 {step} 步，当前位置 {x.toFixed(3)}，函数值 {(x * x).toFixed(3)}。</p>
  </div>;
}

function SortingView() {
  const [step, setStep] = useState(0);
  const [values, setValues] = useState([8, 3, 6, 4, 1, 7]);
  const working = [...values];
  const states = [{ values: [...working], compare: "起始序列" }];
  for (let last = working.length - 1; last > 0; last--) {
    for (let i = 0; i < last; i++) {
      const changed = working[i] > working[i + 1];
      if (changed) [working[i], working[i + 1]] = [working[i + 1], working[i]];
      states.push({ values: [...working], compare: "比较位置 " + (i + 1) + " 与 " + (i + 2) + (changed ? "，交换。" : "，保持原顺序。") });
    }
  }
  const stage = states[step];
  return <div className="zx-connected-demo">
    <VizRenderer spec={{ type: "chart", title: "冒泡排序", chart: "bar", series: [{ label: "当前序列", values: stage.values }] }} />
    <div className="zx-connected-actions"><Button size="xs" variant="secondary" disabled={step >= states.length - 1} onClick={() => setStep((old) => old + 1)}>下一次比较</Button>
      <Button size="xs" variant="ghost" onClick={() => { setValues([7, 2, 6, 5, 3, 1]); setStep(0); }}>换一组</Button></div>
    <p aria-live="polite">{stage.compare}</p>
  </div>;
}

function GraphView({ graph, topic, reply }: { graph?: Graph; topic: string; reply: Reply }) {
  const fallback: Graph = {
    nodes: [{ id: "topic", title: topic || "当前概念", detail: reply.reply || "" },
      ...(reply.sources || []).slice(0, 4).map((source, i) => ({ id: "source" + i, title: source.file_name || "资料片段", detail: source.quote })),
      { id: "check", title: "理解检查", detail: reply.check || "用自己的话解释这个概念。" }],
    edges: [],
  };
  fallback.edges = fallback.nodes.slice(1).map((node) => ({ from: "topic", to: node.id, label: "" }));
  const data = graph?.nodes.length ? graph : fallback;
  const ids = new Map(data.nodes.map((row, i) => [row.id, "n" + i]));
  const lines = ["flowchart " + (reply.visual === "flow" ? "LR" : "TD")];
  for (const node of data.nodes) {
    const title = node.title.replace(/["&<>;\x00-\x1f]/g, " ").slice(0, 80);
    lines.push(ids.get(node.id) + '["' + title + '"]');
  }
  for (const edge of data.edges) {
    if (ids.has(edge.from) && ids.has(edge.to)) lines.push(ids.get(edge.from) + " --> " + ids.get(edge.to));
  }
  return <DiagramCard title={reply.visual === "flow" ? "步骤关系" : "概念关系"} code={lines.join("\n")}
    steps={data.nodes.map((node, i) => ({ ...node, id: "n" + i }))}
    edges={data.edges.flatMap(({ from, to }) => {
      const start = ids.get(from);
      const end = ids.get(to);
      return start && end ? [{ from: start, to: end }] : [];
    })} />;
}

function Visual({ reply, topic }: { reply: Reply; topic: string }) {
  if (reply.visual === "gradient") return <GradientView />;
  if (reply.visual === "function") return <VizRenderer spec={{ ...lessonFunction, params: [...lessonFunction.params] }} />;
  if (reply.visual === "sort") return <SortingView />;
  if (["flow", "mindmap", "network"].includes(reply.visual || "")) return <GraphView graph={reply.graph} topic={topic} reply={reply} />;
  return null;
}

type LocalPending = { requestId: string; question: string; skill: string };

export function ConnectedChat({ space, chat, skills, onChange, onFork, onLibrary, onPractice }: {
  space: Space; chat: Chat; skills: Skill[]; onChange: (chat: Chat) => void;
  onFork: (chat: Chat) => void; onLibrary: () => void; onPractice: (topic: string) => void;
}) {
  const [history, setHistory] = useState<Transcript>();
  const [pending, setPending] = useState<LocalPending>();
  const [draft, setDraft] = useState("");
  const [skill, setSkill] = useState("study");
  const [page, setPage] = useState("");
  const [dx, setDx] = useState(0.68);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [saved, setSaved] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const task = useOperation();
  const endpoint = space.base_url + "/conversations/" + chat.id + "/";

  useEffect(() => {
    let current = true;
    void task.run(async () => {
      const view = await backend<Transcript>(endpoint);
      if (current) setHistory(view);
    });
    return () => { current = false; };
  // The workspace and chat IDs key this component.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endpoint]);

  async function refresh() {
    const view = await backend<Transcript>(endpoint);
    setHistory((previous) => {
      if (!previous?.turns.length || !view.turns.length) return view;
      const cutoff = view.turns[0].id;
      const older = previous.turns.filter((turn) => turn.id < cutoff);
      return older.length ? { ...view, turns: [...older, ...view.turns], older_before: previous.older_before } : view;
    });
    onChange(view.conversation);
    return view;
  }

  const hasPendingTurn = history?.turns.some((turn) => turn.status === "pending");
  useEffect(() => {
    if (!hasPendingTurn) return;
    const timer = window.setInterval(() => {
      void backend<Transcript>(endpoint).then(setHistory).catch(() => {});
    }, 1800);
    return () => window.clearInterval(timer);
  }, [endpoint, hasPendingTurn]);

  async function sendTurn() {
    if (typing || task.busy || hasPendingTurn || (!draft.trim() && !attachments.length)) return;
    const requestId = crypto.randomUUID();
    const file = attachments[0]?.file;
    const data = new FormData();
    data.set("question", draft.trim());
    data.set("skill", skill);
    data.set("request_id", requestId);
    if (file) {
      data.set("file", file);
      if (page && /\.(pdf|pptx)$/i.test(file.name)) data.set("page", page);
    }
    follow.current = true;
    setPending({ requestId, question: draft.trim() || file?.name || "已上传附件", skill });
    await task.run(async () => {
      try {
        await backend<Turn>(endpoint + "turns/", "POST", data);
        setDraft("");
        setAttachments([]);
        setPage("");
      } finally {
        const view = await refresh().finally(() => setPending(undefined));
        if (view.turns.some((turn) => turn.request_id === requestId)) {
          setDraft("");
          setAttachments([]);
          setPage("");
        }
      }
    });
  }

  const turns = history?.turns || [];
  const cardsByTurn = useMemo(() => new Map(history?.turns.map(turn => [turn.id, parseStudyCards(turn.response.cards)])), [history?.turns]);
  const chatRoot = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const lastScroll = useRef(0);
  const previous = useRef<Turn | null | undefined>(undefined);
  const [typing, setTyping] = useState<{ id: number; text: string }>();
  const latest = history?.turns.at(-1);
  useLayoutEffect(() => {
    const prior = previous.current;
    previous.current = history ? latest ?? null : undefined;
    const pane = chatRoot.current;
    if (prior === undefined) {
      if (pane) pane.scrollTop = pane.scrollHeight;
      return;
    }
    if (!latest || latest.status !== "complete" || !latest.response.reply ||
        (prior?.id === latest.id && prior.status === "complete") ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const chars = Array.from(latest.response.reply);
    let count = 0;
    setTyping({ id: latest.id, text: "" });
    const timer = window.setInterval(() => {
      count += Math.max(1, Math.ceil(chars.length / 60));
      if (count >= chars.length) {
        window.clearInterval(timer);
        setTyping(undefined);
      } else setTyping({ id: latest.id, text: chars.slice(0, count).join("") });
    }, 24);
    return () => { window.clearInterval(timer); setTyping(undefined); };
  }, [latest, history?.conversation.id]);

  // 只跟随新增内容，读者上翻时停止跟随。
  useLayoutEffect(() => {
    const pane = chatRoot.current;
    if (!pane || !follow.current) return;
    let frame = 0;
    function advance() {
      if (!pane || !follow.current) return;
      const gap = pane.scrollHeight - pane.clientHeight - pane.scrollTop;
      if (gap <= 1) return;
      pane.scrollTop += Math.min(14, Math.ceil(gap / 5));
      frame = requestAnimationFrame(advance);
    }
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [typing, pending, latest, notice]);

  const messages: Message[] = turns.flatMap((turn): Message[] => {
    const user: Message = { id: turn.request_id || "q-" + turn.id, role: "user", blocks: [{ kind: "text", text: turn.question }],
      attachments: turn.attachment.name ? [{ id: String(turn.id), name: turn.attachment.name, mime: "application/octet-stream", size: 0 }] : undefined };
    if (turn.status === "pending") return [user, { id: "a-" + turn.id, role: "assistant", blocks: [], streaming: true }];
    if (typing?.id === turn.id) return [user, { id: "a-" + turn.id, role: "assistant",
      blocks: parseStudyReply(typing.text, true), streaming: true }];
    const text = turn.status === "failed" ? turn.response.message || "这轮未完成，可以重试。" : turn.response.reply || "";
    return [user, { id: "a-" + turn.id, role: "assistant",
      blocks: [...parseStudyReply(text, false), ...(cardsByTurn.get(turn.id) ?? [])] }];
  });
  if (pending) {
    messages.push({ id: pending.requestId, role: "user", blocks: [{ kind: "text", text: pending.question }] },
      { id: pending.requestId + "-processing", role: "assistant", blocks: [], streaming: true });
  }

  function extra(messageId: string) {
    const turn = turns.find((item) => "a-" + item.id === messageId);
    if (!turn || typing?.id === turn.id) return null;
    if (turn.status === "failed") return <Button variant="secondary" size="xs" disabled={task.busy} onClick={() =>
      void task.run(async () => {
        try { await backend(endpoint + "turns/", "POST", { request_id: turn.request_id, retry: true }); }
        finally { await refresh(); }
      })}>重试此轮</Button>;
    if (turn.status !== "complete") return null;
    const reply = turn.response;
    return <div className="zx-connected-extra">
      <p className="zx-connected-muted">{skills.find((item) => item.id === turn.skill)?.label || turn.skill} · {
        reply.provider === "chatgpt" ? "ChatGPT 套餐" : reply.provider === "openai_api" ? "OpenAI API"
          : reply.provider === "deepseek" ? "DeepSeek" : reply.mode === "ai" ? "AI 教学" : "本地教学提示"
      }</p>
      {reply.hint && <p>提示 · {reply.hint}</p>}
      {reply.check && <p>理解检查 · {reply.check}</p>}
      {turn.attachment.text && <details><summary>查看附件识别内容</summary><blockquote>{turn.attachment.text}</blockquote></details>}
      {reply.sources?.map((source, i) => <details key={i}><summary>{source.file_name} · {source.locator}</summary><blockquote>{source.quote}</blockquote></details>)}
      {(reply.visual === "gradient" || !cardsByTurn.get(turn.id)?.some(({ card }) => card.type === "viz" || card.type === "flow")) &&
        <Visual reply={reply} topic={chat.topic} />}
      <Button variant="secondary" size="xs" disabled={task.busy} onClick={() =>
        void task.run(async () => onFork(await backend<Chat>(endpoint + "fork/", "POST", { through: turn.id })))}>从这一轮开分支</Button>
    </div>;
  }
  const waiting = task.busy || Boolean(hasPendingTurn) || Boolean(typing);
  const mappedMode: Mode = skill === "practice" ? "出题" : skill === "homework" ? "批改" : "讲解";

  return <div className="zx-connected-chat">
    <div ref={chatRoot} className="zx-chat-history" role="region" aria-label="对话记录"
      onWheel={event => { if (event.deltaY < 0) follow.current = false; }}
      onScroll={event => {
        const pane = event.currentTarget;
        if (pane.scrollTop < lastScroll.current) follow.current = false;
        else if (pane.scrollHeight - pane.clientHeight - pane.scrollTop < 24) follow.current = true;
        lastScroll.current = pane.scrollTop;
      }}>
      {history?.older_before && <Button variant="secondary" size="small" disabled={task.busy} onClick={() =>
        void task.run(async () => {
          const page = await backend<Transcript>(endpoint + "?before=" + history.older_before);
          setHistory({ ...page, turns: [...page.turns, ...history.turns] });
        })}>查看更早的对话</Button>}
      {history && !messages.length && <div className="zx-connected-empty zx-chat-start">
        <h1>{chat.topic || "开始学习对话"}</h1>
        <p className="zx-connected-muted">输入问题或上传课件，也可以从下面的提示开始。</p>
        {!chat.archived && <div className="zx-connected-actions">
          {["用生活中的例子解释", "帮我梳理核心概念", "一步步推导公式"].map(label =>
            <Button key={label} variant="secondary" size="small" onClick={() => setDraft(old =>
              [old, label + "：" + (chat.topic || "")].filter(Boolean).join("\n"))}>{label}</Button>)}
        </div>}
      </div>}
      <Thread messages={messages} dx={dx} onDxChange={setDx} renderAssistantExtra={extra}
        collectedIds={saved} onCollect={(id) => {
          const turn = turns.find((item) => "a-" + item.id === id && item.status === "complete");
          if (!turn) return;
          void task.run(async () => {
            const file = await backend<{ name: string }>(endpoint + "notes/", "POST", { turn_id: turn.id });
            setSaved((old) => [...old, id]);
            setNotice("已写入资料库 · " + file.name);
          });
        }} />
      {task.error && !turns.some(turn => turn.status === "failed" && turn.response.message === task.error) && <ErrorNotice message={task.error} />}
      {notice && <p className="zx-connected-muted" role="status">{notice}</p>}
    </div>
    {chat.archived ? <p className="zx-connected-muted">恢复对话后可继续学习。</p> : <div className="zx-connected-compose">
      <div className="zx-connected-actions zx-connected-chat-tools">
        <Select size="sm" aria-label="教学模式" selectedKey={skill} onSelectionChange={(key) => { if (typeof key === "string") setSkill(key); }}>
          {(skills.length ? skills : [{ id: "study", label: "引导学习" }]).map((row) =>
            <SelectItem key={row.id} id={row.id}>{row.label}</SelectItem>)}</Select>
        {attachments[0] && /\.(pdf|pptx)$/i.test(attachments[0].name) &&
          <label>课件页码 <input type="number" min={1} max={9999} value={page} onChange={(event) => setPage(event.target.value)} /></label>}
        {chat.topic && <Button variant="secondary" size="xs" onClick={() => onPractice(chat.topic)}>理解后练一组</Button>}
      </div>
      <Composer value={draft} onChange={setDraft} mode={mappedMode} onModeChange={(mode) =>
        setSkill(mode === "出题" ? "practice" : mode === "批改" ? "homework" : "study")}
        onSend={() => void sendTurn()} streaming={false} initializing={waiting}
        attachments={attachments} onAttachmentsChange={(value) => { setAttachments(value); setPage(""); }}
        showModes={false} directUpload placeholder="问一个问题，或输入 /study、/homework、/notes…" onOpenLibrary={onLibrary} />
    </div>}
  </div>;
}
