/** 用户画像：首次登录时由对话逐题收集，最终整理成 USER.md */
export interface UserProfile {
  name: string;
  education: string;
  grade: string;
  major: string;
  preference: string;
  foundation: string;
}

export const EMPTY_PROFILE: UserProfile = {
  name: "",
  education: "",
  grade: "",
  major: "",
  preference: "",
  foundation: "",
};

export interface OnboardingQuestion {
  field: keyof UserProfile;
  question: string;
  hint: string;
  options: string[];
}

export const ONBOARDING_QUESTIONS: OnboardingQuestion[] = [
  {
    field: "name",
    question: "先认识一下：我该怎么称呼你？",
    hint: "只用在对话里，不会上传到任何地方。",
    options: [],
  },
  {
    field: "education",
    question: "你现在处于哪个阶段？",
    hint: "这决定我用什么方式讲前置知识。",
    options: ["高中", "本科", "研究生", "已工作"],
  },
  {
    field: "grade",
    question: "几年级？",
    hint: "年级不同，讲到什么深度会差很多。",
    options: ["高一", "高二", "高三", "大一", "大二", "大三", "大四", "研一"],
  },
  {
    field: "major",
    question: "你的专业或选科是？",
    hint: "我会尽量用你熟悉的领域举例。",
    options: ["计算机", "电子信息", "数学", "物理", "其他"],
  },
  {
    field: "preference",
    question: "你更喜欢哪种讲法？",
    hint: "之后随时可以在设置里改。",
    options: ["生活类比", "严谨推导", "先问我"],
  },
  {
    field: "foundation",
    question: "这门课你现在的底子如何？",
    hint: "薄弱也没关系，我会放慢并补前置。",
    options: ["薄弱", "一般", "扎实"],
  },
];

const STRATEGY: Record<string, string> = {
  生活类比: "先给画面和类比，再补形式化定义；每个概念配一张图。",
  严谨推导: "从定义出发逐步推导，少用类比；证明过程不跳步。",
  先问我: "先抛引导性问题，等学生回应后再展开；不直接给结论。",
  薄弱: "小步拆解，先补前置概念；每个知识点后加 1 道巩固题。",
  一般: "正常节奏，重点放在易错点与变式。",
  扎实: "直接切入核心推导与变式，减少重复讲解。",
};

/** 生成 USER.md：给模型读的格式化档案 */
export function buildUserMd(p: UserProfile, date = "2026-12-09"): string {
  const strategy = [STRATEGY[p.preference], STRATEGY[p.foundation]].filter(Boolean).join(" ");

  return [
    "# USER.md",
    "",
    `> 由CUE在 ${date} 的首次对话中整理。可在「设置 → 学习档案」里修改。`,
    "",
    "## 基本信息",
    "",
    "| 字段 | 内容 |",
    "| --- | --- |",
    `| 称呼 | ${p.name || "未填写"} |`,
    `| 学历 | ${p.education || "未填写"} |`,
    `| 年级 | ${p.grade || "未填写"} |`,
    `| 专业 / 选科 | ${p.major || "未填写"} |`,
    "",
    "## 学习偏好",
    "",
    `- 讲解风格：${p.preference || "未填写"}`,
    `- 知识功底：${p.foundation || "未填写"}`,
    "",
    "## 教学策略",
    "",
    `- ${strategy || "按默认节奏讲解。"}`,
    "- 每讲完一个知识点，先问一句「这一步跟得上吗」再继续。",
    "- 出错时先定位到具体步骤，不直接给答案。",
    "",
  ].join("\n");
}

export const PROFILE_STORAGE_KEY = "zhixu:profile";

export function loadProfile(): UserProfile | null {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserProfile;
    return parsed?.name ? parsed : null;
  } catch {
    return null;
  }
}

export function saveProfile(p: UserProfile) {
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(p));
  } catch {
    /* 隐私模式忽略 */
  }
}
