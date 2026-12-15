import { NextRequest } from "next/server";

export const runtime = "nodejs";

const BASE = process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com";
const MODEL = process.env.DEEPSEEK_MODEL || "deepseek-chat";

const FIELDS = ["name", "education", "grade", "major", "preference", "foundation"] as const;

const SYSTEM = `你是「CUE」的建档助手，正在通过自然对话了解一名新学生，最后生成 USER.md。

要收集 6 个字段（按顺序但不强制）：
1. name：称呼
2. education：学历（高中 / 本科 / 研究生 / 已工作）
3. grade：年级（高一…大四 / 研一…）
4. major：专业或选科
5. preference：讲解偏好（生活类比 / 严谨推导 / 先问我）
6. foundation：知识功底（薄弱 / 一般 / 扎实）

对话规则：
- 每次只问一个还没收集到的字段，问题要短、自然，像真人聊天。
- 学生答非所问时：先用一句话回应他说的内容，然后回到缺失字段。
- 学生说「跳过 / 不想说 / 保密」：把该字段记为空字符串，继续问下一个。
- 学生说「先做题 / 不建档 / 直接开始」：立刻把 complete 设为 true，reply 里说可以先用默认档案开始。
- 学生反问「为什么问这个」：用一句话解释（为了决定讲解深度和例子），再把问题问回去。
- 不要编造学生的信息；没提到的字段保持空字符串。
- reply 不超过 60 个汉字，不要用 Markdown。

只输出 JSON，结构固定：
{
  "reply": "对用户说的话",
  "options": ["可点击的快捷选项，0-4 个，没有就空数组"],
  "profile": {"name": "", "education": "", "grade": "", "major": "", "preference": "", "foundation": ""},
  "complete": false
}
profile 中要返回你目前掌握的完整字段值（包括之前轮次已经确认的）。`;

interface Body {
  profile?: Record<string, string>;
  history?: { role: "user" | "assistant"; content: string }[];
}

function normalize(raw: unknown, previous: Record<string, string>) {
  const out: Record<string, string> = { ...previous };
  const obj = (raw ?? {}) as Record<string, unknown>;
  const profile = (obj.profile ?? {}) as Record<string, unknown>;

  for (const f of FIELDS) {
    const value = profile[f];
    if (typeof value === "string" && value.trim()) out[f] = value.trim().slice(0, 40);
  }

  const options = Array.isArray(obj.options)
    ? obj.options.filter((o): o is string => typeof o === "string").slice(0, 4)
    : [];

  return {
    reply: typeof obj.reply === "string" ? obj.reply.trim().slice(0, 500) : "",
    options,
    profile: out,
    complete: obj.complete === true || FIELDS.every((f) => out[f]),
  };
}

export async function POST(req: NextRequest) {
  const key = process.env.DEEPSEEK_API_KEY;
  if (!key) return Response.json({ error: "missing_key" }, { status: 503 });

  let body: Body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }

  const previous = body.profile ?? {};
  const history = (body.history ?? []).slice(-16);

  const upstream = await fetch(`${BASE}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: MODEL,
      temperature: 0.4,
      max_tokens: 500,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM },
        {
          role: "user",
          content: `已收集的字段：${JSON.stringify(previous)}\n\n对话历史：\n${
            history.length
              ? history.map((m) => `${m.role === "user" ? "学生" : "CUE"}：${m.content}`).join("\n")
              : "（这是第一轮，请先问候并问称呼）"
          }`,
        },
      ],
    }),
  });

  if (!upstream.ok) {
    return Response.json({ error: "upstream_error" }, { status: upstream.status || 502 });
  }

  const data = (await upstream.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const content = data.choices?.[0]?.message?.content ?? "";

  try {
    return Response.json(normalize(JSON.parse(content), previous));
  } catch {
    return Response.json({ error: "parse_error", raw: content.slice(0, 300) }, { status: 502 });
  }
}
