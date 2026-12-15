import { z } from "zod";

/**
 * 可视化 spec 协议。
 *
 * 这是「让大模型驱动可视化」的核心：模型只输出这个 JSON，前端按 type
 * 选渲染器。调研报告 4.3 的三条硬规则在这里落地：
 *
 * 1. 白名单 + 注册表 —— type 只能是列出的几种，参数走 schema 校验，
 *    表达式交给 expr.ts 的解析器（不执行任意 JS）；
 * 2. 三级降级 —— 渲染器失败退回静态 SVG，再退回文字；
 * 3. 交互回传 —— 用户拖滑块 / 平移视图以结构化事件回传给模型。
 *
 * 字段设计考虑模型的实际行为：
 * - expression 接受 LaTeX 或朴素写法（模型两种都会吐）；
 * - params 带 min/max/step，区间由模型按知识点给，前端不猜；
 * - domain 可选，省略时按表达式和参数自动推断；
 * - annotations 是「图上的标记」，让模型能说「标出这条切线」「标出这个点」。
 */

const short = z.string().trim().min(1).max(120);
const expr = z.string().trim().min(1).max(400);

/** 滑块参数。区间必须合法且跨度够小，避免出现「拖了没反应」。 */
const paramSchema = z
  .object({
    /** 参数名，要和 expression 里出现的变量名一致。 */
    name: z.string().trim().regex(/^[a-zA-Z_][a-zA-Z0-9_]{0,15}$/, "参数名只能由字母数字下划线组成"),
    /** 滑块上显示的标签。 */
    label: short,
    value: z.number().finite(),
    min: z.number().finite(),
    max: z.number().finite(),
    step: z.number().finite().positive(),
    /** 可选单位，例如「rad」「px」。 */
    unit: z.string().trim().max(12).optional(),
  })
  .refine((p) => p.max > p.min, { message: "max 必须大于 min" })
  .refine((p) => p.value >= p.min && p.value <= p.max, { message: "value 必须落在 [min, max] 内" })
  .refine((p) => p.step <= (p.max - p.min) / 4, {
    message: "step 相对区间过大，拖动时会跳变",
  });

/** 图上的标记：点、竖线、水平线、切线。 */
const annotationSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("point"),
    /** 横坐标；可以引用参数名，例如 "x0"。 */
    x: z.union([z.number().finite(), z.string().trim().max(24)]),
    /** 纵坐标。省略时取该点函数值。 */
    y: z.union([z.number().finite(), z.string().trim().max(24)]).optional(),
    label: short.optional(),
    tone: z.enum(["accent", "positive", "review"]).optional(),
  }),
  z.object({
    kind: z.literal("vline"),
    x: z.union([z.number().finite(), z.string().trim().max(24)]),
    label: short.optional(),
    tone: z.enum(["accent", "positive", "review"]).optional(),
  }),
  z.object({
    kind: z.literal("hline"),
    y: z.union([z.number().finite(), z.string().trim().max(24)]),
    label: short.optional(),
    tone: z.enum(["accent", "positive", "review"]).optional(),
  }),
  z.object({
    kind: z.literal("tangent"),
    /** 切点横坐标。 */
    at: z.union([z.number().finite(), z.string().trim().max(24)]),
    label: short.optional(),
    tone: z.enum(["accent", "positive", "review"]).optional(),
  }),
  z.object({
    kind: z.literal("secant"),
    /** 第一个点（切点）。 */
    from: z.union([z.number().finite(), z.string().trim().max(24)]),
    /** 第二个点（割线上的另一点）。 */
    to: z.union([z.number().finite(), z.string().trim().max(24)]),
    /** 是否画出 Δx / Δy 斜率三角形。 */
    triangle: z.boolean().optional(),
    label: short.optional(),
    tone: z.enum(["accent", "positive", "review"]).optional(),
  }),
  z.object({
    kind: z.literal("area"),
    /** 积分区间左端。 */
    from: z.union([z.number().finite(), z.string().trim().max(24)]),
    to: z.union([z.number().finite(), z.string().trim().max(24)]),
    label: short.optional(),
    tone: z.enum(["accent", "positive", "review"]).optional(),
  }),
]);

/** 视口初始范围。两个轴分别给，渲染器据此决定初始缩放。 */
const domainSchema = z
  .object({
    x: z.tuple([z.number().finite(), z.number().finite()]).optional(),
    y: z.tuple([z.number().finite(), z.number().finite()]).optional(),
  })
  .refine((d) => !d.x || d.x[1] > d.x[0], { message: "x 范围上界必须大于下界" })
  .refine((d) => !d.y || d.y[1] > d.y[0], { message: "y 范围上界必须大于下界" });

/** 曲线样式。multiple 允许画多条（对比函数族）。 */
const curveSchema = z.object({
  expression: expr,
  /** 曲线名，显示在图例里。 */
  label: short.optional(),
  tone: z.enum(["accent", "positive", "review", "muted"]).optional(),
  /** 虚线，用于「参考线」「原函数」这类辅助曲线。 */
  dashed: z.boolean().optional(),
});

/**
 * 函数图 spec。
 *
 * 最小可用形式：
 *   { "type": "function", "title": "振幅与周期",
 *     "expression": "a\\sin(bx)",
 *     "params": [{ "name": "a", "label": "振幅 a", "value": 1, "min": 0.1, "max": 3, "step": 0.1 }] }
 */
const functionSpecSchema = z.object({
  type: z.literal("function"),
  title: short,
  /** 主曲线。 */
  expression: expr,
  /** 附加曲线（对比用），最多 3 条。 */
  curves: z.array(curveSchema).max(3).optional(),
  /** 可调参数，最多 4 个（再多滑块会挤爆卡片）。 */
  params: z.array(paramSchema).max(4).default([]),
  /** 初始视口。省略时自动推断。 */
  domain: domainSchema.optional(),
  /** y 轴是否跟随参数自动缩放。默认 true —— 这正是旧版最大的问题。 */
  autoScaleY: z.boolean().optional(),
  /** 两个轴是否等比。斜率类图形要 true，纯函数图像可以 false。 */
  lockAspect: z.boolean().optional(),
  annotations: z.array(annotationSchema).max(8).optional(),
  /** 给学生的观察任务，显示在图下方。 */
  question: z.string().trim().max(300).optional(),
  /** 图注。 */
  caption: z.string().trim().max(300).optional(),
  /** 是否允许拖拽平移和滚轮缩放。默认 true。 */
  interactive: z.boolean().optional(),
});

/** 波形图：把表达式当作时间轴上的信号，可播放/暂停 */
const waveSpecSchema = z.object({
  type: z.literal("wave"),
  title: short,
  expression: expr,
  params: z.array(paramSchema).max(4).default([]),
  domain: z
    .object({ x: z.tuple([z.number().finite(), z.number().finite()]).optional() })
    .optional(),
  /** 默认 true：打开卡片就开始播放 */
  animate: z.boolean().optional(),
  caption: z.string().trim().max(300).optional(),
  question: z.string().trim().max(300).optional(),
});

/** 折线 / 柱状 / 散点图：模型直接给数据序列，不需要表达式 */
const chartSpecSchema = z.object({
  type: z.literal("chart"),
  title: short,
  chart: z.enum(["line", "bar", "scatter"]).default("line"),
  series: z
    .array(
      z.object({
        label: short,
        values: z.array(z.number().finite()).min(2).max(60),
        tone: z.enum(["accent", "positive", "review", "muted"]).optional(),
      }),
    )
    .min(1)
    .max(4),
  xLabels: z.array(short).max(60).optional(),
  yLabel: short.optional(),
  caption: z.string().trim().max(300).optional(),
  question: z.string().trim().max(300).optional(),
});

/** 欧氏几何板：点、线段、圆、多边形、角、直角标记，点可拖动 */
const geometrySpecSchema = z.object({
  type: z.literal("geometry"),
  title: short,
  points: z
    .array(
      z.object({
        id: z.string().trim().regex(/^[A-Za-z][A-Za-z0-9]{0,3}$/, "点名用字母开头，最多 4 个字符"),
        label: short.optional(),
        x: z.number().finite(),
        y: z.number().finite(),
        fixed: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(14),
  segments: z.array(z.tuple([z.string(), z.string()])).max(20).optional(),
  circles: z
    .array(
      z.object({
        // 圆心可以引用点名，也可以直接给坐标（模型两种都会写）
        center: z.union([
          z.string().trim().min(1).max(8),
          z.tuple([z.number().finite(), z.number().finite()]),
          z.object({ x: z.number().finite(), y: z.number().finite() }),
        ]),
        radius: z.number().finite().positive().optional(),
        through: z.string().optional(),
        label: short.optional(),
      }),
    )
    .max(6)
    .optional(),
  polygons: z.array(z.array(z.string()).min(3).max(8)).max(4).optional(),
  angles: z
    .array(z.object({ at: z.string(), from: z.string(), to: z.string(), label: short.optional() }))
    .max(8)
    .optional(),
  rightAngles: z.array(z.object({ at: z.string(), from: z.string(), to: z.string() })).max(6).optional(),
  grid: z.boolean().optional(),
  caption: z.string().trim().max(300).optional(),
  question: z.string().trim().max(300).optional(),
});

/** 三维曲面：z = f(x, y)，拖动旋转 */
const solid3dSpecSchema = z.object({
  type: z.literal("solid3d"),
  title: short,
  expression: expr,
  params: z.array(paramSchema).max(3).default([]),
  domain: z
    .object({
      x: z.tuple([z.number().finite(), z.number().finite()]).optional(),
      y: z.tuple([z.number().finite(), z.number().finite()]).optional(),
    })
    .optional(),
  yaw: z.number().finite().optional(),
  pitch: z.number().finite().optional(),
  caption: z.string().trim().max(300).optional(),
  question: z.string().trim().max(300).optional(),
});

export type VizParam = z.infer<typeof paramSchema>;
export type VizAnnotation = z.infer<typeof annotationSchema>;
export type VizCurve = z.infer<typeof curveSchema>;
/** 极坐标：r = f(θ)，表达式里的自变量写 x（代表 θ，弧度） */
const polarSpecSchema = z.object({
  type: z.literal("polar"),
  title: short,
  expression: expr,
  params: z.array(paramSchema).max(4).default([]),
  /** θ 的范围（弧度），默认 [0, 2π] */
  theta: z.tuple([z.number().finite(), z.number().finite()]).optional(),
  caption: z.string().trim().max(300).optional(),
  question: z.string().trim().max(300).optional(),
});

/** 隐式曲线：F(x, y) = 0，用 marching squares 提取等值线 */
const implicitSpecSchema = z.object({
  type: z.literal("implicit"),
  title: short,
  expression: expr,
  params: z.array(paramSchema).max(4).default([]),
  domain: z
    .object({
      x: z.tuple([z.number().finite(), z.number().finite()]).optional(),
      y: z.tuple([z.number().finite(), z.number().finite()]).optional(),
    })
    .optional(),
  /** 采样网格密度，越大越平滑也越慢 */
  grid: z.number().int().min(40).max(180).optional(),
  caption: z.string().trim().max(300).optional(),
  question: z.string().trim().max(300).optional(),
});

export type FunctionVizSpec = z.infer<typeof functionSpecSchema>;
export type PolarVizSpec = z.infer<typeof polarSpecSchema>;
export type ImplicitVizSpec = z.infer<typeof implicitSpecSchema>;
export type WaveVizSpec = z.infer<typeof waveSpecSchema>;
export type ChartVizSpec = z.infer<typeof chartSpecSchema>;
export type GeometryVizSpec = z.infer<typeof geometrySpecSchema>;
export type Solid3dVizSpec = z.infer<typeof solid3dSpecSchema>;
export type VizSpec =
  | FunctionVizSpec
  | PolarVizSpec
  | ImplicitVizSpec
  | WaveVizSpec
  | ChartVizSpec
  | GeometryVizSpec
  | Solid3dVizSpec;

/** 渲染器白名单。加新图类型时在这里加一项，并在 viz/renderer.tsx 里注册。 */
export const VIZ_TYPES = [
  "function",
  "polar",
  "implicit",
  "wave",
  "chart",
  "geometry",
  "solid3d",
] as const;

export const vizSpecSchema = z.discriminatedUnion("type", [
  functionSpecSchema,
  polarSpecSchema,
  implicitSpecSchema,
  waveSpecSchema,
  chartSpecSchema,
  geometrySpecSchema,
  solid3dSpecSchema,
]);

/** 校验失败时的降级信息：把 spec 原文和错误一起交给渲染器显示。 */
export interface VizParseResult {
  ok: boolean;
  spec?: VizSpec;
  error?: string;
}

export function parseVizSpec(input: unknown): VizParseResult {
  const result = vizSpecSchema.safeParse(input);
  if (result.success) return { ok: true, spec: result.data };
  const first = result.error.issues[0];
  const path = first?.path.join(".");
  return {
    ok: false,
    error: path ? `${path}: ${first.message}` : (first?.message ?? "spec 格式不正确"),
  };
}

/**
 * 写进 system prompt 的协议说明。
 *
 * 这一段直接决定模型能不能正确输出 spec，所以写得比较啰嗦：
 * 给出最小示例、参数区间怎么定、常见错误。
 */
export const VIZ_SPEC_FORMAT = [
  "可视化卡片用 study-card 围栏，type 为 viz，viz 字段里放一个 JSON 对象。",
  '最小形式：{"type":"viz","viz":{"type":"function","title":"振幅与周期","expression":"a\\\\sin(bx)","params":[{"name":"a","label":"振幅 a","value":1,"min":0.1,"max":3,"step":0.1},{"name":"b","label":"频率 b","value":1,"min":0.5,"max":4,"step":0.1}]}}',
  "",
  "viz.type 可选：function（函数图）、wave（波形）、chart（折线/柱状/散点）、geometry（欧氏几何）、solid3d（三维曲面）。",
  "",
  "## function：y = f(x)，带滑块",
  "",
  "expression：y 关于 x 的表达式，LaTeX 和朴素写法都接受。",
  "  可用变量：x（自变量）和 params 里声明的参数名。",
  "  可用函数：sin cos tan asin acos atan sinh cosh tanh exp ln log sqrt abs floor ceil round sign min max pow。",
  "  可用常量：pi e。",
  "  支持隐式乘法（2x、2(x+1)）、乘方（x^2）、绝对值（|x|）、分式（\\frac{a}{b}）。",
  "  不要写 y= 前缀，不要写定义域外的分段函数。",
  "",
  "params：可调参数，最多 4 个，每个都要给 name / label / value / min / max / step。",
  "  name 必须和 expression 里的变量名完全一致。",
  "  区间要能看出变化：跨度至少让函数图像明显变形，step 取跨度的 1/20 到 1/50。",
  "  典型区间：振幅 0.1~3，频率 0.5~4，偏移 -3~3，相位 -3.14~3.14。",
  "  不要给无意义的区间（比如 a 从 0.99 到 1.01）。",
  "",
  "domain：初始视口，可选。{\"x\":[-6,6],\"y\":[-4,4]}。省略时前端按表达式自动推断，",
  "  优先省略——自动推断能保证曲线始终在视野内。",
  "",
  "curves：附加对比曲线，最多 3 条，{\"expression\":\"x\",\"label\":\"y=x\",\"tone\":\"muted\",\"dashed\":true}。",
  "",
  "annotations：图上的标记，最多 8 个。kind 取值：",
  '  point —— {"kind":"point","x":"x0","label":"P"}，y 省略时取函数值',
  '  tangent —— {"kind":"tangent","at":"x0"}，画出该点切线',
  '  secant —— {"kind":"secant","from":"x0","to":"x1","triangle":true}，画割线和 Δx/Δy 三角形',
  '  vline / hline —— {"kind":"vline","x":0}，竖线 / 水平线',
  '  area —— {"kind":"area","from":0,"to":2}，给区间涂色（积分示意）',
  "  x / from / to / at 可以写数字，也可以写参数名（加引号），会跟随滑块联动。",
  "",
  "lockAspect：两个轴是否等比。讲斜率、切线、几何意义时设 true，纯函数图像可以不写。",
  "question：一句观察任务，例如「b 变大时，周期怎么变？」。",
  "caption：图注，一句话说明这张图在讲什么。",
  "",
  "## wave：波形 / 振动 / 交流电，可播放",
  '{"type":"viz","viz":{"type":"wave","title":"y = A sin(ωt + φ)","expression":"A\\\\sin(omega x + phi)","params":[{"name":"A","label":"振幅 A","value":1,"min":0.2,"max":3,"step":0.1},{"name":"omega","label":"角频率 ω","value":2,"min":0.5,"max":6,"step":0.1},{"name":"phi","label":"初相 φ","value":0,"min":-3.14,"max":3.14,"step":0.05}],"domain":{"x":[0,12.56]},"caption":"拖动参数看波形怎么变"}}',
  "别用 wave 画普通函数图像，那种用 function。",
  "",
  "## chart：折线 / 柱状 / 散点，模型直接给数据",
  '{"type":"viz","viz":{"type":"chart","chart":"line","title":"每周练习时长","series":[{"label":"本周","values":[30,45,20,60,50,0,40]},{"label":"上周","values":[20,30,25,40,35,10,30],"tone":"muted"}],"xLabels":["一","二","三","四","五","六","日"],"yLabel":"分钟","caption":"周四最高"}}',
  "chart 取值：line（折线）、bar（柱状）、scatter（散点）。数据序列 2~60 个点，最多 4 条。",
  "",
  "## geometry：欧氏几何板",
  '{"type":"viz","viz":{"type":"geometry","title":"中点与中位线","points":[{"id":"A","x":0,"y":0},{"id":"B","x":4,"y":0},{"id":"C","x":1,"y":3}],"segments":[["A","B"],["B","C"],["C","A"]],"polygons":[["A","B","C"]],"angles":[{"at":"A","from":"B","to":"C","label":"∠A"}],"rightAngles":[{"at":"B","from":"A","to":"C"}],"grid":false}}',
  "points 最多 14 个，默认可以拖动；固定点加 \"fixed\":true。circles 可给 radius 或通过 through 指定圆上一点。",
  "讲三角形、圆、角、垂直、相似这些内容用 geometry，不要用 function。",
  "",
  "## solid3d：三维曲面 z = f(x, y)",
  '{"type":"viz","viz":{"type":"solid3d","title":"z = a sin(x) cos(y)","expression":"a\\\\sin(x)\\\\cos(y)","params":[{"name":"a","label":"高度 a","value":1,"min":0.2,"max":2,"step":0.1}],"domain":{"x":[-3,3],"y":[-3,3]},"caption":"拖动旋转视角"}}',
  "expression 里的变量是 x 和 y，其余名字必须在 params 里。讲二重积分、马鞍面、极值用 solid3d。",
  "",
  "## polar：极坐标曲线 r = f(θ)",
  '{"type":"viz","viz":{"type":"polar","title":"三叶玫瑰线 r = a cos(3θ)","expression":"a\\\\cos(3x)","params":[{"name":"a","label":"半径 a","value":2,"min":0.5,"max":4,"step":0.1}],"theta":[0,6.28],"caption":"θ 用 x 表示，单位是弧度"}}',
  "expression 里的自变量写 x，代表 θ（弧度）。theta 是 θ 的范围，默认 [0, 2π]。",
  "心形线、玫瑰线、阿基米德螺线、双纽线都用 polar，不要用 function。",
  "",
  "## implicit：隐式曲线 F(x, y) = 0",
  '{"type":"viz","viz":{"type":"implicit","title":"椭圆 x²/a² + y²/b² = 1","expression":"x^2/a^2+y^2/b^2-1","params":[{"name":"a","label":"长半轴 a","value":3,"min":0.5,"max":5,"step":0.1},{"name":"b","label":"短半轴 b","value":2,"min":0.5,"max":5,"step":0.1}],"domain":{"x":[-6,6],"y":[-6,6]}}}',
  "expression 是 F(x, y)，前端画 F = 0 的等值线；可以写 x^2/a^2+y^2/b^2-1，也可以写 x^2/a^2+y^2/b^2=1（前端会把等号两边相减）。",
  "椭圆、双曲线、圆（非函数形式）、隐函数切线问题用 implicit；y = f(x) 能写出来的才用 function。",
  "",
  "## 什么时候该用 viz：",
  "  学生说「画给我看」「可视化一下」，或讲函数图像、参数影响、导数几何意义、",
  "  积分面积、周期振幅这类「参数一改、图像就变」的内容。",
  "  流程、关系、步骤用 flow 卡片，不要用 viz。",
].join("\n");
