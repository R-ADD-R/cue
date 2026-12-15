import type { NoteReference } from "@/components/zhixu/local-notes";
import { SAMPLE_PROGRESS } from "@/components/zhixu/study-metrics";
import type { StudyReplyPart } from "@/components/zhixu/study-card-format";

export type Mode = "讲解" | "出题" | "批改" | "画图";

export type Block =
  | { kind: "thinking"; body: string; ms: number }
  | StudyReplyPart
  | { kind: "math"; code: string; caption?: string }
  | { kind: "steps" }
  | { kind: "diagram"; title: string; code: string; caption?: string }
  | { kind: "quiz"; question: string; options: { id: string; label: string }[]; answer: string; explanation: string; hint?: string }
  | { kind: "choices"; options: string[] }
  | { kind: "userfile"; markdown: string }
  | {
      kind: "grade";
      problem: string;
      steps: { label: string; state: "ok" | "bad"; note?: string }[];
      verdict: string;
    }
  | { kind: "sources"; items: { label: string; book: string; page: number }[] };

export interface Message {
  id: string;
  role: "user" | "assistant";
  blocks: Block[];
  streaming?: boolean;
  reference?: NoteReference;
  /** 用户消息附带的图片/课件。 */
  attachments?: { id: string; name: string; dataUrl?: string; mime: string; size: number }[];
  branch?: { index: number; total: number };
}

export const MODES: Mode[] = ["讲解", "出题", "批改", "画图"];

export const PLACEHOLDER: Record<Mode, string> = {
  讲解: "问概念，或说「画给我看」…",
  出题: "说说想练哪个知识点，我按你的水平出 3 道…",
  批改: "贴出你的答案和过程，我帮你定位出错的步骤…",
  画图: "想画什么？函数、受力、还是算法过程…",
};

export const COURSES = [
  {
    id: "gaoshu",
    name: "高等数学",
    points: [
      { id: "3.1", name: "3.1 导数的概念", mastery: 81, state: "done" },
      { id: "3.2", name: "3.2 导数的几何意义", mastery: 62, state: "active" },
      { id: "2.4", name: "2.4 极限的运算法则", mastery: 74, state: "idle" },
    ],
  },
  {
    id: "xiandai",
    name: "线性代数",
    points: [{ id: "1.1", name: "1.1 矩阵与线性变换", mastery: 0, state: "idle" }],
  },
] as const;

const FLOW = `flowchart LR
  A["取 P、Q 两点"] --> B["求割线斜率 Δy / Δx"]
  B --> C{"Δx 是否趋于 0"}
  C -->|"还太大"| B
  C -->|"趋于稳定"| D["切线斜率 f′(x₀)"]
  D --> E["写成导数定义"]`;

export const INITIAL_MESSAGES: Message[] = [
  {
    id: "m1",
    role: "user",
    blocks: [{ kind: "text", text: "我还是不太懂导数为什么是切线斜率，能画给我看吗？" }],
  },
  {
    id: "m2",
    role: "assistant",
    branch: { index: 1, total: 2 },
    blocks: [
      {
        kind: "thinking",
        ms: 2400,
        body:
          "学生卡在「斜率」和「切线」的关系上。先用平均变化率搭桥，再让 Δx 趋近 0。\n"
          + "不直接给结论，先让他拖动滑块观察割线方向的变化。",
      },
      {
        kind: "text",
        text:
          "先把「平均变化率」画出来：在曲线上取两个点 $P$ 和 $Q$，它们连成的直线就是[[重点|割线]]。"
          + " $\\Delta x$ 越大，这条线越像一次「粗略的平均」；$\\Delta x$ 越小，它就越贴近 $P$ 点附近的变化。\n\n"
          + "当 $Q$ 沿着曲线滑向 $P$，割线的方向就会稳定下来。[[结论|这个极限位置就是切线]]，"
          + "而切线的斜率正是该点的导数 $f'(x_0)$。换句话说：导数描述的不是「整段路」，而是「此刻」的倾斜程度。",
      },
      {
        kind: "math",
        code: "f'(x_0)=\\lim_{\\Delta x\\to 0}\\frac{f(x_0+\\Delta x)-f(x_0)}{\\Delta x}",
        caption: "导数的定义：割线斜率的极限",
      },
      {
        kind: "card",
        card: { type: "progress", title: SAMPLE_PROGRESS.title, steps: SAMPLE_PROGRESS.steps },
      },
      { kind: "steps" },
      {
        kind: "card",
        card: {
          type: "viz",
          viz: {
            type: "function",
            title: "割线 → 切线：让 Q 滑向 P",
            expression: "x^2",
            domain: { x: [-3, 3], y: [-1, 9] },
            lockAspect: true,
            params: [
              { name: "x0", label: "切点 x₀", value: 1, min: -2, max: 2, step: 0.05 },
              { name: "dx", label: "间距 Δx", value: 1, min: 0.02, max: 2, step: 0.01 },
            ],
            annotations: [
              { kind: "tangent", at: "x0", label: "切线", tone: "review" },
              { kind: "secant", from: "x0", to: "x0+dx", triangle: true, label: "割线", tone: "accent" },
              { kind: "point", x: "x0", label: "P", tone: "accent" },
            ],
            question: "把 $\\Delta x$ 慢慢拖到 0，割线的斜率三角形怎么变？割线和切线最终重合吗？",
            caption: "割线由 $P$、$Q$ 两个点决定；$Q$ 越靠近 $P$，割线就越贴近切线。斜率三角形把「斜率 $=\\Delta y/\\Delta x$」画了出来。",
          },
        },
      },
      {
        kind: "diagram",
        title: "求切线斜率的流程",
        code: FLOW,
        caption: "每一步都能停下来问「为什么」——流程卡和上面的图是同一条推理线的两种画法。",
      },
      {
        kind: "quiz",
        question: "曲线 y = x² 在 x = 1 处的切线斜率是？",
        options: [
          { id: "a", label: "1" },
          { id: "b", label: "2" },
          { id: "c", label: "0.5" },
          { id: "d", label: "4" },
        ],
        answer: "b",
        hint: "先求 $f'(x)$，再把切点的横坐标代入。",
        explanation: "先求导得 f′(x) = 2x，代入 x = 1 得到 2。几何上，这就是点 (1, 1) 处切线的倾斜程度。",
      },
      {
        kind: "card",
        card: {
          type: "answer",
          variant: "short",
          question: "用一句话说明割线和切线的区别。",
          answer: "割线由曲线上的两个点决定；当第二个点趋近第一个点时，割线斜率的极限就是切线斜率。",
          explanation: "注意区分[[易错|沿曲线移动的第二个点]]与固定的切点。",
        },
      },
      {
        kind: "card",
        card: {
          type: "compare",
          title: "割线与切线",
          columns: ["概念", "由什么决定", "斜率表示什么"],
          rows: [
            ["割线", "曲线上两个不同的点", "一段区间的平均变化率"],
            ["切线", "割线在一点附近的极限位置", "该点的瞬时变化率"],
          ],
        },
      },
      {
        kind: "card",
        card: {
          type: "hints",
          title: "为什么要让间距趋近于零？",
          hints: [
            { title: "先观察", text: "两个点离得远的时候，割线斜率能代表每个位置的变化吗？" },
            { title: "再缩小间距", text: "固定 $P$，让 $Q$ 一点点靠近它，观察割线的方向是否趋于稳定。" },
            { title: "最后写成式子", text: "把两点的平均变化率写成差商，再取 $\\Delta x\\to 0$ 的极限。" },
          ],
        },
      },
      {
        kind: "grade",
        problem: "求曲线 y = x³ 在点 (2, 8) 处的切线方程",
        steps: [
          { label: "求导", state: "ok", note: "y′ = 3x²，没问题" },
          { label: "代点求斜率", state: "bad", note: "写成了 k = 3×2 = 6，应为 12——漏了平方" },
          { label: "写方程", state: "ok", note: "点斜式用得对，把斜率改对即可" },
        ],
        verdict: "只差一个平方。建议把「先求导、再代点」拆成两行写，别跳步。",
      },
      {
        kind: "sources",
        items: [
          { label: "教材原句", book: "人教版 · 选择性必修二", page: 72 },
          { label: "你的笔记", book: "10 月 12 日 · 导数复习", page: 3 },
        ],
      },
    ],
  },
];

export const STREAM_TEXT =
  "Δx 取负值时，Q 就跑到 P 的左边，割线方向反过来——但斜率的计算方式没变，仍然是 "
  + "$\\frac{f(x_0+\\Delta x)-f(x_0)}{\\Delta x}$。你可以把滑块拖到 0 的左侧试试，切线本身不会动。";
