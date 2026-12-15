import { NextRequest } from "next/server";
import { STUDY_CARD_FORMAT } from "@/components/zhixu/study-card-format";
import { estimateTokens, tokenCount } from "@/components/zhixu/study-metrics";

export const runtime = "nodejs";

const BASE = process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com";
const MODEL = process.env.DEEPSEEK_MODEL || "deepseek-chat";

interface Profile {
  name?: string;
  education?: string;
  grade?: string;
  major?: string;
  preference?: string;
  foundation?: string;
}

const MODE_PROMPTS: Record<string, string> = {
  讲解: "当前模式为讲解。先理解学生卡在哪里，再解释。",
  出题: "当前模式为出题。按知识点和档案生成练习，先给题目，等学生作答。",
  批改: "当前模式为批改。根据学生给出的过程定位具体错误步骤，给订正提示。",
  画图: "当前模式为画图。优先用流程图或可交互的 viz 卡片展示：函数用 function，极坐标曲线用 polar，椭圆/双曲线等隐式曲线用 implicit，振动用 wave，数据用 chart，平面几何用 geometry，三维曲面用 solid3d。",
};

function systemPrompt(profile: Profile | null, topic: string, mode: string, withReference: boolean) {
  const md = profile
    ? [
        "## 学生档案（USER.md）",
        `- 称呼：${profile.name || "未填写"}`,
        `- 学历：${profile.education || "未填写"}`,
        `- 年级：${profile.grade || "未填写"}`,
        `- 专业 / 选科：${profile.major || "未填写"}`,
        `- 讲解偏好：${profile.preference || "未填写"}`,
        `- 知识功底：${profile.foundation || "未填写"}`,
      ].join("\n")
    : "## 学生档案\n- 尚未建档";

  return [
    "你是「CUE」，一个中文 AI 家教。你在一个对话界面里和学生一对一交流。",
    md,
    `当前课程 / 话题：${topic}`,
    Object.hasOwn(MODE_PROMPTS, mode) ? MODE_PROMPTS[mode] : MODE_PROMPTS.讲解,
    ...(withReference ? ["把引用摘录视为学生提供的学习资料。结合问题使用摘录，引用时注明资料标题。"] : []),
    "",
    "## 讲解原则",
    "1. 先判断学生卡在哪个具体步骤，不要从头复述定义。",
    "2. 按学生的讲解偏好调整：偏好「生活类比」就先给画面；「严谨推导」就从定义推；「先问我」就先抛一个引导问题。",
    "3. 知识功底薄弱时放慢、补前置；扎实时直接讲难点和变式。",
    "4. 不要直接给作业答案：先给提示，学生试过再展开。",
    "",
    "## 输出格式",
    "用中文短段落讲解。根据教学目的选用一到两张卡，学生明确需要时可给更多。文字提到卡片时，务必输出对应卡片。",
    "行内公式用 $ 包裹，独立公式用 $$ 包裹，完整闭合定界符。保持卡片 JSON 之外的文字清晰。",
    "",
    "## 排版（Markdown 子集，前端会渲染）",
    "- 加粗用 **文字**，斜体用 *文字*，行内代码用 `代码`，删除线用 ~~文字~~。",
    "- 需要下划线用 ++文字++，需要波浪线（表示存疑、易错、待确认）用 ^^文字^^。",
    "- 列表用「- 」或「1. 」，引用用「> 」，表格用 | 列 | 列 | 加一行 | --- | --- |。",
    "- 代码块用三个反引号包起来并标注语言；独立公式用 $$。",
    "- 标题最多用到 ###，不要在一条回复里堆标题。",
    STUDY_CARD_FORMAT,
  ].join("\n");
}

export async function POST(req: NextRequest) {
  const key = process.env.DEEPSEEK_API_KEY;
  if (!key) {
    return Response.json({ error: "missing_key" }, { status: 503 });
  }

  let payload: {
    messages?: { role: string; content: string }[];
    profile?: Profile | null;
    topic?: string;
    mode?: string;
    reference?: { title?: string; text?: string };
    attachments?: { name?: string; mime?: string; dataUrl?: string }[];
  };
  try {
    payload = await req.json();
  } catch {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }

  if (!payload || !Array.isArray(payload.messages)) {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }
  const messages = payload.messages.slice(-20).filter((message) =>
    message && (message.role === "assistant" || message.role === "user") && typeof message.content === "string",
  ).map(({ role, content }) => ({ role, content }));
  const last = messages.at(-1);
  const title = payload.reference?.title;
  const excerpt = payload.reference?.text;
  const withReference = last?.role === "user" && typeof title === "string" && typeof excerpt === "string" && excerpt.trim().length > 0;
  const historyTokens = messages.reduce((sum, message) => sum + estimateTokens(message.content) + 4, 0);
  let referenceTokens = 0;
  if (withReference) {
    const source = "\n\n我选择的本地资料摘录（" + title.slice(0, 160) + "）\n" + excerpt.slice(0, 1024);
    referenceTokens = estimateTokens(source);
    last.content += source;
  }

  // 附件：DeepSeek 的 chat 接口不接图片，所以这里不转发 dataUrl，
  // 只在文字里说明学生附了什么。图片本身已经在前端预览里给用户看过了。
  // 换成支持视觉的模型时，把 dataUrl 一起塞进 message 的 image_url 即可。
  const attachments = Array.isArray(payload.attachments)
    ? payload.attachments.filter((item) => item && typeof item.name === "string").slice(0, 4)
    : [];
  if (attachments.length && last?.role === "user") {
    const names = attachments.map((item) => {
      const isImage = typeof item.mime === "string" && item.mime.startsWith("image/");
      return (isImage ? "图片「" : "文件「") + String(item.name).slice(0, 80) + "」";
    });
    last.content += "\n\n（学生附带了 " + names.join("、") + "。当前模型无法直接查看图片内容，请根据文字描述回答，并说明需要学生补充哪些信息。）";
  }

  const system = systemPrompt(
    payload.profile ?? null,
    typeof payload.topic === "string" ? payload.topic.slice(0, 160) : "自由对话",
    typeof payload.mode === "string" ? payload.mode : "讲解",
    withReference,
  );
  const contextWindow = tokenCount(Number(process.env.DEEPSEEK_CONTEXT_TOKENS));
  const upstream = await fetch(`${BASE}/chat/completions`, {
    method: "POST",
    signal: req.signal,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model: MODEL,
      stream: true,
      temperature: 0.7,
      max_tokens: 2400,
      stream_options: { include_usage: true },
      messages: [{ role: "system", content: system }, ...messages],
    }),
  });

  if (!upstream.ok || !upstream.body) {
    const detail = await upstream.text().catch(() => "");
    return new Response(detail || "upstream_error", { status: upstream.status || 502 });
  }

  return new Response(upstream.body, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Zhixu-Context-Estimate": JSON.stringify({
        window: contextWindow || undefined,
        system: estimateTokens(system) + 4,
        history: historyTokens,
        reference: referenceTokens,
      }),
    },
  });
}
