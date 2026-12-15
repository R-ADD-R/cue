export interface TokenUsage {
  input: number;
  output: number;
}

export interface ContextEstimate {
  window?: number;
  system: number;
  history: number;
  reference: number;
}

export interface ContextUsage {
  estimate?: ContextEstimate;
  usage?: TokenUsage;
}

export interface StudyDay extends TokenUsage {
  turns: number;
  attempts: number;
  reported: number;
}

export type StudyActivity = Record<string, StudyDay>;

export const REFERENCE_CONTEXT_WINDOW = 128_000;
export const EMPTY_STUDY_DAY: StudyDay = { input: 0, output: 0, turns: 0, attempts: 0, reported: 0 };

export function tokenCount(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

export function estimateTokens(text: string) {
  // 汉字和日、韩字符按字符数计，其余文本用四个字符约一个 token 的近似。
  const wide = text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu)?.length ?? 0;
  return wide + Math.ceil((text.length - wide) / 4);
}

export function dayKey(date: Date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

export function daysBefore(date: Date, days: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - days, 12);
}

export function updateActivity(activity: StudyActivity, date: Date, update: Partial<StudyDay>) {
  const key = dayKey(date);
  const day = activity[key] ?? EMPTY_STUDY_DAY;
  return {
    ...activity,
    [key]: {
      input: day.input + (update.input ?? 0),
      output: day.output + (update.output ?? 0),
      turns: day.turns + (update.turns ?? 0),
      attempts: day.attempts + (update.attempts ?? 0),
      reported: day.reported + (update.reported ?? 0),
    },
  };
}

export function sampleActivity(today: Date): StudyActivity {
  const usage = [3200, 5400, 4100, 7600, 2100, 8800, 12480];
  return Object.fromEntries(Array.from({ length: 112 }, (_, index) => {
    const date = daysBefore(today, index);
    const variation = (((index * 39 + 17) ^ (index * 7)) % 23) / 23;
    const turns = index < 7 ? 3 + (6 - index) : Math.max(0, Math.ceil((variation - 0.43) * 7));
    const total = usage[6 - index] ?? turns * Math.round(180 + variation * 660);
    const input = Math.round(total * 0.657);
    return [dayKey(date), { input, output: total - input, turns, attempts: index < 8 ? 2 : 0, reported: turns }];
  }));
}

export interface StudyProgress {
  title: string;
  steps: string[];
  completed: readonly number[];
  sample?: boolean;
}

export const SAMPLE_PROGRESS: StudyProgress = {
  title: "高等数学 · 导数",
  steps: ["平均变化率", "割线的斜率", "极限的直觉", "导数的定义", "切线斜率的几何意义", "导数的运算法则", "复合函数求导", "高阶导数与小结"],
  completed: [0, 1, 2, 3, 4],
  sample: true,
};

const number = new Intl.NumberFormat("zh-CN");
const compact = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 });

export function formatTokens(value: number) {
  return number.format(value);
}

export function compactTokens(value: number) {
  return value < 1000 ? number.format(value) : compact.format(value / 1000) + "k";
}
