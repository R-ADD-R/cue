import type { OnboardingQuestion, UserProfile } from "@/components/zhixu/profile";

/**
 * 建档回答的本地「理解层」。
 *
 * 没有接模型时，这一层负责四件事：
 * 1. 识别「跳过 / 不想说 / 先做题」这类意图；
 * 2. 一句话里答了多个字段时（「大二计算机」）全部提取；
 * 3. 答非所问时，先把能提取的存下，再把当前问题问一遍；
 * 4. 完全听不懂（乱码、超长）时重问，而不是把垃圾存进档案。
 *
 * 接真模型后，这一层可以整体换成一个抽取调用，返回同样的结构。
 */

export type InterpretStatus = "ok" | "retry" | "skipAll";

export interface InterpretResult {
  status: InterpretStatus;
  values: Partial<UserProfile>;
  /** retry 时要对用户说的话；ok/skipAll 时为一句确认 */
  reply?: string;
}

const SKIP_ALL = /(先做题|直接开始|不建档|懒得|太麻烦|跳过建档|以后再说|别问了)/;
const SKIP_STEP = /^(跳过|不想说|不说|随便|你定|默认|保密|不填)/;
const ASK_WHY = /(为什么|干嘛|为啥|必要吗|要这个干嘛)/;

const EDUCATION_MAP: [RegExp, string][] = [
  [/(高中|普高)/, "高中"],
  [/(本科|大学|大一|大二|大三|大四)/, "本科"],
  [/(研究生|硕士|研一|研二|研三)/, "研究生"],
  [/(博士)/, "研究生"],
  [/(工作|上班|在职)/, "已工作"],
];

const GRADE_RE = /(高[一二三]|大[一二三四]|研[一二三]|博[一二三四])/;

const PREF_MAP: [RegExp, string][] = [
  [/(类比|生活|例子|直观)/, "生活类比"],
  [/(推导|严谨|证明|严格)/, "严谨推导"],
  [/(问我|提问|引导|苏格拉底)/, "先问我"],
];

const FOUNDATION_MAP: [RegExp, string][] = [
  [/(薄弱|很差|差|不好|零基础|忘光|不会)/, "薄弱"],
  [/(一般|还行|中等|凑合|普通)/, "一般"],
  [/(扎实|很好|好|强|不错|没问题)/, "扎实"],
];

function clean(text: string) {
  return text.replace(/[，。！？、,.!?~～\s]+$/g, "").trim();
}

function extractName(text: string): string | undefined {
  const value = clean(text.replace(/^(我叫|我是|叫我|名字叫|喊我)/, ""));
  if (!value || value.length > 16) return undefined;
  if (/^(嗯|啊|哦|哈+|随便|不知道)$/.test(value)) return undefined;
  return value;
}

function extractMajor(text: string): string | undefined {
  const value = clean(text.replace(/(我的?)?(专业|选科)(是|为)?/, "").replace(/(专业|方向)$/, ""));
  if (!value || value.length > 20) return undefined;
  if (GRADE_RE.test(value) || EDUCATION_MAP.some(([re]) => re.test(value))) return undefined;
  if (!/[\u4e00-\u9fa5A-Za-z]/.test(value)) return undefined;
  return value;
}

function matchFirst(map: [RegExp, string][], text: string): string | undefined {
  for (const [re, value] of map) if (re.test(text)) return value;
  return undefined;
}

/** 只有句子里明确提到「专业 / 选科 / 方向」时才从整句里抽专业，避免把「一般」当成专业 */
function extractMajorFromSentence(text: string): string | undefined {
  if (!/(专业|选科|方向|学的|读的)/.test(text)) return undefined;
  const cleaned = text
    .replace(GRADE_RE, "")
    .replace(/(专业|选科|方向|学的是|读的是|学的|读的|是|，|,)/g, "");
  return extractMajor(cleaned);
}

/** 从任意一句话里提取所有能识别的字段 */
export function extractFields(text: string): Partial<UserProfile> {
  const out: Partial<UserProfile> = {};

  const grade = text.match(GRADE_RE)?.[0];
  if (grade) out.grade = grade;

  const education = matchFirst(EDUCATION_MAP, text);
  if (education) out.education = education;

  const pref = matchFirst(PREF_MAP, text);
  if (pref) out.preference = pref;

  const foundation = matchFirst(FOUNDATION_MAP, text);
  if (foundation) out.foundation = foundation;

  const major = extractMajorFromSentence(text);
  if (major) out.major = major;

  return out;
}

const RETRY_HINT: Record<keyof UserProfile, string> = {
  name: "比如「小林」或「林同学」都行。",
  education: "选一个就行：高中 / 本科 / 研究生 / 已工作。",
  grade: "比如「高一」「大二」「研一」。",
  major: "比如「计算机」「物理」，或者你的选科组合。",
  preference: "选「生活类比」「严谨推导」「先问我」其中一个。",
  foundation: "大致判断就行：薄弱 / 一般 / 扎实。",
};

export function interpretAnswer(
  question: OnboardingQuestion,
  rawText: string,
  collected: Partial<UserProfile>,
): InterpretResult {
  const text = clean(rawText);

  if (SKIP_ALL.test(text)) {
    return { status: "skipAll", values: {} };
  }

  if (ASK_WHY.test(text)) {
    return {
      status: "retry",
      values: {},
      reply:
        "问这些是为了决定讲多深、举什么例子。不想答可以跳过这一步，或直接说「先跳过建档」。\n\n"
        + question.question,
    };
  }

  if (SKIP_STEP.test(text)) {
    const fallback = question.field === "foundation" ? "一般" : "未填写";
    return {
      status: "ok",
      values: { [question.field]: fallback },
      reply: "好，这条先记「未填写」，之后可以在设置里补。",
    };
  }

  // 先看整句话里能提取出什么
  const extracted = extractFields(text);
  const direct = extracted[question.field];

  // 当前字段是自由文本（称呼/专业）时采用原话。
  // 称呼要小心：如果这句话其实是在回答别的字段（比如「大二」），不要当名字。
  let currentValue: string | undefined = direct;
  if (!currentValue && question.field === "name") {
    const marked = /^(我叫|我是|叫我|名字叫|喊我)/.test(text);
    if (marked || Object.keys(extracted).length === 0) currentValue = extractName(text);
  }
  if (!currentValue && question.field === "major") currentValue = extractMajor(text);

  if (currentValue) {
    return {
      status: "ok",
      values: { ...extracted, [question.field]: currentValue },
    };
  }

  // 答了别的字段：先存下，再把当前问题问回去
  const others = Object.entries(extracted).filter(([key, value]) => key !== question.field && value) as [
    keyof UserProfile,
    string,
  ][];

  if (others.length > 0) {
    const saved = others.map(([key, value]) => `${fieldLabel(key)}「${value}」`).join("、");
    return {
      status: "retry",
      values: Object.fromEntries(others) as Partial<UserProfile>,
      reply: `先记下${saved}。回到刚才的问题：\n\n${question.question}\n\n${question.hint}`,
    };
  }

  // 完全听不懂：重问，不写入
  const tooLong = text.length > 40;
  return {
    status: "retry",
    values: {},
    reply:
      (tooLong ? "这段我没太抓住重点。" : "这个答案我还没对上号。")
      + `可以换一种说法，或者点下面的选项。${RETRY_HINT[question.field]}\n\n`
      + question.question,
  };
}

function fieldLabel(key: keyof UserProfile) {
  return (
    {
      name: "称呼",
      education: "学历",
      grade: "年级",
      major: "专业",
      preference: "讲解偏好",
      foundation: "知识功底",
    } as Record<keyof UserProfile, string>
  )[key];
}
