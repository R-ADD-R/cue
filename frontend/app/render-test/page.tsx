"use client";

import { MarkdownText } from "@/components/zhixu/markdown";
import { VizRenderer } from "@/components/zhixu/viz/renderer";
import type { VizSpec } from "@/components/zhixu/viz/spec";

const SAMPLE = `## 导数的几何意义

**导数**就是切线斜率，记作 $f'(x_0)$。它描述的不是「整段路」，而是「此刻」的倾斜程度。

### 三个要点

- **割线**：两个点决定，斜率是 $\\frac{\\Delta y}{\\Delta x}$
- **切线**：割线的极限位置
- **可导**：左右导数相等，曲线没有「尖角」

> 反过来想：如果曲线在某点有一个尖角，切线就画不出来——这就是 **不可导**。

| 概念 | 直观 | 代数 |
| --- | --- | --- |
| 割线 | 两点连线 | $\\frac{f(x_0+\\Delta x)-f(x_0)}{\\Delta x}$ |
| 切线 | 极限位置 | $f'(x_0)$ |

需要特别注意的地方用 ++下划线++，存疑或易错用 ^^波浪线^^；也可以用 [[重点|高亮]]、[[易错|波折]] 标记。

行内混排公式：由 $$\\frac{|PA|}{|PB|}=k\\quad(k\\neq 1)$$ 可知，这个轨迹是一个圆，**圆心在两个定点的连线上**。

\`\`\`python
def slope(f, x0, dx):
    return (f(x0 + dx) - f(x0)) / dx
\`\`\`

\`\`\`cpp
#include <iostream>
#include <vector>
using namespace std;

// 数值求导
double slope(double (*f)(double), double x0, double dx) {
    return (f(x0 + dx) - f(x0)) / dx;
}
\`\`\`

独立公式：

$$
f'(x_0)=\\lim_{\\Delta x\\to0}\\frac{f(x_0+\\Delta x)-f(x_0)}{\\Delta x}
$$
`;

const SPECS: VizSpec[] = [
  {
    type: "function",
    title: "Beta 分布的密度曲线",
    expression: "pow(x,a-1)*pow(1-x,b-1)/B(a,b)",
    params: [
      { name: "a", label: "α", value: 2, min: 0.5, max: 6, step: 0.1 },
      { name: "b", label: "β", value: 5, min: 0.5, max: 6, step: 0.1 },
    ],
    domain: { x: [0, 1], y: [0, 4] },
    annotations: [{ kind: "point", x: 0.4, label: "P" }],
    caption: "α 像「正面次数 +1」，β 像「反面次数 +1」",
  },
  {
    type: "wave",
    title: "y = A sin(ωx + φ)",
    expression: "A\\sin(omega x + phi)",
    params: [
      { name: "A", label: "振幅 A", value: 1, min: 0.2, max: 3, step: 0.1 },
      { name: "omega", label: "角频率 ω", value: 2, min: 0.5, max: 6, step: 0.1 },
      { name: "phi", label: "初相 φ", value: 0, min: -3.14, max: 3.14, step: 0.05 },
    ],
    domain: { x: [0, 12.56] },
    caption: "播放后曲线向左流动",
  },
  {
    type: "chart",
    title: "每周练习时长",
    chart: "line",
    series: [
      { label: "本周", values: [30, 45, 20, 60, 50, 0, 40] },
      { label: "上周", values: [20, 30, 25, 40, 35, 10, 30], tone: "muted" },
    ],
    xLabels: ["一", "二", "三", "四", "五", "六", "日"],
    yLabel: "分钟",
    caption: "周四最高",
  },
  {
    type: "geometry",
    title: "中点与中位线",
    points: [
      { id: "A", x: 0, y: 0 },
      { id: "B", x: 5, y: 0 },
      { id: "C", x: 1.4, y: 3.4 },
      { id: "M", x: 2.5, y: 0 },
      { id: "N", x: 3.2, y: 1.7 },
    ],
    segments: [
      ["A", "B"],
      ["B", "C"],
      ["C", "A"],
      ["M", "N"],
    ],
    polygons: [["A", "B", "C"]],
    circles: [{ center: [2.5, 1.7], radius: 2.4, label: "⊙N" }],
    angles: [{ at: "A", from: "B", to: "C", label: "∠A" }],
    rightAngles: [],
    grid: true,
    caption: "拖动 A/B/C，中点 M、N 会跟着动",
  },
  {
    type: "polar",
    title: "三叶玫瑰线 r = a cos(3θ)",
    expression: "a\\cos(3x)",
    params: [{ name: "a", label: "半径 a", value: 2, min: 0.5, max: 4, step: 0.1 }],
    theta: [0, 6.28],
    caption: "θ 用 x 表示，单位是弧度",
  },
  {
    type: "implicit",
    title: "椭圆 x²/a² + y²/b² = 1",
    expression: "x^2/a^2+y^2/b^2=1",
    params: [
      { name: "a", label: "长半轴 a", value: 3, min: 0.5, max: 5, step: 0.1 },
      { name: "b", label: "短半轴 b", value: 2, min: 0.5, max: 5, step: 0.1 },
    ],
    domain: { x: [-6, 6], y: [-6, 6] },
    caption: "等号两边会相减后取 F = 0 的等值线",
  },
  {
    type: "implicit",
    title: "双曲线 x²/a² − y²/b² = 1",
    expression: "x^2/a^2-y^2/b^2-1",
    params: [
      { name: "a", label: "实半轴 a", value: 2, min: 0.5, max: 5, step: 0.1 },
      { name: "b", label: "虚半轴 b", value: 1.5, min: 0.5, max: 5, step: 0.1 },
    ],
    domain: { x: [-6, 6], y: [-6, 6] },
    caption: "隐式曲线也能画",
  },
  {
    type: "solid3d",
    title: "z = a sin(x) cos(y)",
    expression: "a\\sin(x)\\cos(y)",
    params: [{ name: "a", label: "高度 a", value: 1, min: 0.2, max: 2, step: 0.1 }],
    domain: { x: [-3, 3], y: [-3, 3] },
    caption: "拖动旋转视角",
  },
];

export default function RenderTestPage() {
  return (
    <main className="mx-auto flex max-w-[900px] flex-col gap-6 px-6 py-10">
      <section className="rounded-[var(--zx-radius-card)] border border-[var(--zx-line)] bg-[var(--zx-panel)] p-6">
        <MarkdownText text={SAMPLE} />
      </section>

      {SPECS.map((spec, index) => (
        <VizRenderer key={index} spec={spec} />
      ))}
    </main>
  );
}
