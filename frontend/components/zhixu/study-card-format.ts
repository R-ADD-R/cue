import { z } from "zod";
import { vizSpecSchema, VIZ_SPEC_FORMAT } from "@/components/zhixu/viz/spec";

const title = z.string().trim().min(1).max(90);
const line = z.string().trim().min(1).max(350);
const content = z.string().trim().min(1).max(2700);

function isImageUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

const cardSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("formula"), latex: content, caption: line.optional() }),
  z.object({
    type: z.literal("flow"),
    title,
    nodes: z.array(title).min(2).max(12),
    edges: z.array(z.tuple([z.number().int().min(1), z.number().int().min(1)])).min(1).max(24),
    caption: line.optional(),
  }).refine(({ nodes, edges }) => edges.every(([a, b]) => a <= nodes.length && b <= nodes.length)),
  z.object({
    type: z.literal("choice"),
    question: line,
    options: z.array(line).min(2).max(6),
    answer: z.number().int().min(1),
    explanation: content,
    hint: line.optional(),
  }).refine(({ options, answer }) => answer <= options.length),
  z.object({
    type: z.literal("answer"),
    variant: z.enum(["fill", "short"]),
    question: line,
    answer: content,
    alternatives: z.array(line).max(5).optional(),
    explanation: content.optional(),
  }),
  z.object({ type: z.literal("progress"), title, steps: z.array(title).min(2).max(10) }),
  z.object({
    type: z.literal("image"),
    title,
    url: z.string().trim().max(1600).refine(isImageUrl),
    alt: line,
    caption: line.optional(),
  }),
  z.object({ type: z.literal("paper"), title, text: content, source: line.optional() }),
  z.object({
    type: z.literal("hints"),
    title,
    hints: z.array(z.object({ title, text: content })).min(2).max(5),
  }),
  z.object({
    type: z.literal("compare"),
    title,
    columns: z.array(title).min(2).max(4),
    rows: z.array(z.array(line).min(2).max(4)).min(1).max(8),
  }).refine(({ columns, rows }) => rows.every((row) => row.length === columns.length)),
  // 可视化：模型只给 spec，具体怎么画由前端渲染器决定（见 viz/spec.ts）
  z.object({
    type: z.literal("viz"),
    viz: vizSpecSchema,
  }),
]);

export type StudyCard = z.infer<typeof cardSchema>;

export type StudyReplyPart =
  | { kind: "text"; text: string }
  | { kind: "card"; card: StudyCard }
  | { kind: "card-error"; raw?: string; reason?: string };

const CARD_LANGUAGE = "study-card";

export function parseStudyCards(value: unknown): Extract<StudyReplyPart, { kind: "card" }>[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 8).flatMap((item) => {
    const parsed = cardSchema.safeParse(item);
    return parsed.success ? [{ kind: "card", card: parsed.data }] : [];
  });
}

function decodeCard(body: string): StudyReplyPart {
  if (body.length > 10_000) {
    return { kind: "card-error", reason: "卡片内容过长（超过 10000 字符）" };
  }

  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return { kind: "card-error", raw: body.slice(0, 1800), reason: "JSON 解析失败，可能被截断" };
  }

  const result = cardSchema.safeParse(json);
  if (result.success) return { kind: "card", card: result.data };

  const issue = result.error.issues[0];
  const path = issue?.path.join(".");
  if (typeof console !== "undefined") {
    console.warn("[study-card] 校验失败", path, issue?.message, body.slice(0, 300));
  }
  return {
    kind: "card-error",
    raw: body.slice(0, 1800),
    reason: issue ? `${path ? path + " · " : ""}${issue.message}` : "字段格式不符合 schema",
  };
}

export function parseStudyReply(text: string, streaming: boolean): StudyReplyPart[] {
  const parts: StudyReplyPart[] = [];
  let cursor = 0;
  let open: { marker: string; start: number; body: number; isCard: boolean } | undefined;

  function addText(end: number) {
    const value = text.slice(cursor, end);
    if (value.trim()) parts.push({ kind: "text", text: value });
  }

  // 跳过普通代码围栏里的示例，按块处理独立成行的卡片。
  for (const match of text.matchAll(/^ {0,3}(\x60{3,}|~{3,})([^\r\n]*)\r?(?:\n|$)/gm)) {
    const [, marker, suffix] = match;
    const label = suffix.trim();
    const next = match.index + match[0].length;
    if (open) {
      if (open.isCard && label === CARD_LANGUAGE) {
        addText(open.start);
        parts.push(decodeCard(text.slice(open.body, match.index)));
        cursor = match.index;
        open = { marker, start: match.index, body: next, isCard: true };
        continue;
      }
      if (label || marker[0] !== open.marker[0] || marker.length < open.marker.length) continue;
      if (open.isCard) {
        if (streaming && !match[0].endsWith("\n")) break;
        addText(open.start);
        parts.push(decodeCard(text.slice(open.body, match.index)));
        cursor = next;
      }
      open = undefined;
    } else {
      const possibleCard = streaming && next === text.length && !match[0].endsWith("\n") && CARD_LANGUAGE.startsWith(label);
      open = { marker, start: match.index, body: next, isCard: label === CARD_LANGUAGE || possibleCard };
    }
  }

  if (open?.isCard) {
    addText(open.start);
    if (!streaming) parts.push(decodeCard(text.slice(open.body)));
  } else {
    addText(text.length);
  }

  return parts;
}

export function studyCardText(card: StudyCard): string {
  switch (card.type) {
    case "formula":
      return ["$$\n" + card.latex + "\n$$", card.caption].filter(Boolean).join("\n");
    case "flow":
      return [card.title, ...card.edges.map(([start, end]) => card.nodes[start - 1] + " → " + card.nodes[end - 1]), card.caption].filter(Boolean).join("\n");
    case "image":
      return [card.title, card.type === "image" && card.alt, card.caption].filter(Boolean).join("\n");
    case "choice":
      return [card.question, ...card.options, "参考答案 " + card.options[card.answer - 1], card.explanation].join("\n");
    case "answer":
      return [card.question, "参考答案 " + card.answer, card.explanation].filter(Boolean).join("\n");
    case "progress":
      return [card.title, ...card.steps.map((step) => "- " + step)].join("\n");
    case "paper":
      return [card.title, card.text, card.source].filter(Boolean).join("\n\n");
    case "hints":
      return [card.title, ...card.hints.map(({ title, text }) => title + "：" + text)].join("\n");
    case "compare":
      return [card.title, card.columns.join(" ｜ "), ...card.rows.map((row) => row.join(" ｜ "))].join("\n");
    case "viz": {
      // 可视化没有可打印的文本形式，按类型退回表达式 / 数据 / 几何要素
      const viz = card.viz;
      if (viz.type === "chart") {
        return [
          viz.title,
          ...viz.series.map((series) => `${series.label}：${series.values.join("，")}`),
          viz.caption,
        ]
          .filter(Boolean)
          .join("\n");
      }
      if (viz.type === "geometry") {
        return [
          viz.title,
          ...viz.points.map((point) => `${point.label ?? point.id}(${point.x}, ${point.y})`),
          viz.caption,
        ]
          .filter(Boolean)
          .join("\n");
      }
      return [
        viz.title,
        viz.expression,
        ...viz.params.map((p) => `${p.label}：${p.min} ~ ${p.max}，当前 ${p.value}`),
        viz.caption,
      ]
        .filter(Boolean)
        .join("\n");
    }
  }
}

export const STUDY_CARD_FORMAT = [
  "按需要使用教学卡片。每张卡片独占一个代码围栏，开头一行是三个反引号紧接 study-card，中间只放一个合法 JSON 对象，结尾一行是三个反引号。可以在卡片前后写自然语言。字符串中的反斜杠和换行按 JSON 转义。",
  "以下是 JSON 字段。type 的值必须与列出的值一致，带「可选」的字段可以省略。序号从 1 开始。",
  'formula：{"type":"formula","latex":"LaTeX","caption":"可选说明"}',
  'flow：{"type":"flow","title":"流程名称","nodes":["起点","下一步"],"edges":[[1,2]],"caption":"可选说明"}',
  'choice：{"type":"choice","question":"题干","options":["选项一","选项二"],"answer":2,"explanation":"解析","hint":"可选提示"}',
  'answer：{"type":"answer","variant":"fill","question":"留白题或问答题","answer":"参考答案","explanation":"可选解析"}。variant 为 fill 或 short，填空的等价答案可用 alternatives 字符串数组提供。',
  'progress：{"type":"progress","title":"学习目标","steps":["掌握一个概念","完成一道练习"]}。步骤留给学生主动勾选。',
  'image：{"type":"image","title":"图片名称","url":"已知的 HTTPS 图片地址","alt":"描述画面","caption":"可选图注"}。只使用用户给出或已经确认的真实图片地址。',
  'paper：{"type":"paper","title":"篇名","text":"阅读正文","source":"出处已知时填写"}。可放原文、材料或可打印的阅读段落。',
  'hints：{"type":"hints","title":"提示标题","hints":[{"title":"先观察","text":"轻提示"},{"title":"推进一步","text":"下一步线索"}]}',
  'compare：{"type":"compare","title":"概念对照","columns":["概念","含义"],"rows":[["割线","两个点决定"],["切线","割线的极限位置"]]}',
  "讲解时用 [[重点|关键词]]、[[易错|容易忽略的条件]]、[[结论|一句结论]] 标记少量关键短语。每处标记保持在一行，行内公式也可放在标记中。",
  "",
  "## 可视化卡片（viz）",
  VIZ_SPEC_FORMAT,
].join("\n");
