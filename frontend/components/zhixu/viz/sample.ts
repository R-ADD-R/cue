/**
 * 曲线采样。
 *
 * 旧版 function-card 用固定 97 个点 + type="linear" 连线，指数函数在边界
 * 曲率很大时会看出折线；plot.tsx 的 curvePath 也是固定 240 点。另一个更严重
 * 的问题是 tan(x)、1/x 这类有奇点的函数，采样点跨过奇点时会连出一条贯穿
 * 全屏的竖线。
 *
 * 这里做三件事：
 * 1. 按像素密度采样（每 2px 一个点），点数跟着画布宽度走，不是固定常数；
 * 2. 检测断点：相邻两点 y 差值远超局部斜率预期时断开路径，不连线；
 * 3. 超出视口的点裁掉，但保留一格余量，避免曲线在边界"缩回去"。
 */

import type { Viewport } from "./coord";

export interface SamplePoint {
  x: number;
  y: number;
}

export interface SampleResult {
  /** 已经分成段的折线，每段是一个 SVG path 片段。 */
  segments: string[];
  /** 曲线是否至少有一段可见。 */
  visible: boolean;
  /** 采样过程中发现的极值（用于 autoScaleY）。 */
  yMin: number;
  yMax: number;
}

/**
 * 在视口 x 范围内采样一条曲线。
 *
 * @param fn      求值函数，NaN / Infinity 表示该点无定义
 * @param view    当前视口
 * @param mapX    world x → 像素 x
 * @param mapY    world y → 像素 y
 * @param width   绘图区像素宽度，决定采样密度
 */
export function sampleCurve(
  fn: (x: number) => number,
  view: Viewport,
  mapX: (x: number) => number,
  mapY: (y: number) => number,
  width: number,
): SampleResult {
  const span = view.xMax - view.xMin;
  // 每 2 像素一个采样点。曲线再陡也够平滑，canvas 宽 700 时约 350 点。
  const count = Math.max(64, Math.min(1200, Math.round(width / 2)));
  const step = span / count;

  const segments: string[] = [];
  let current: string[] = [];
  let yMin = Infinity;
  let yMax = -Infinity;
  let prevY: number | null = null;
  let prevSlope: number | null = null;

  // 视口上下各留一格，让曲线穿出边界而不是在边界处突然消失
  const ySlack = (view.yMax - view.yMin) * 0.6;

  for (let i = 0; i <= count; i++) {
    const x = view.xMin + step * i;
    const y = fn(x);

    const defined = Number.isFinite(y);
    if (!defined) {
      // 奇点：断开当前段
      if (current.length > 1) segments.push(current.join(" "));
      current = [];
      prevY = null;
      prevSlope = null;
      continue;
    }

    // 记录极值（只看视口内的点，避免 1/x 在边界把范围撑爆）
    if (y >= view.yMin - ySlack && y <= view.yMax + ySlack) {
      if (y < yMin) yMin = y;
      if (y > yMax) yMax = y;
    }

    // 断点判定：当前点与上一点的 y 差，相对 x 步长而言过于陡峭，
    // 且方向和上一段的斜率明显不一致 —— 说明跨过了奇点或竖直渐近线。
    let shouldBreak = false;
    if (prevY !== null) {
      const dy = y - prevY;
      const slope = dy / step;
      if (prevSlope !== null && Math.abs(slope) > 1e6 && Math.abs(prevSlope) < 1e3) {
        shouldBreak = true;
      }
      // 超出视口太远的点也不连线（tan 在奇点附近会冲到 ±1e15）
      const out = y < view.yMin - ySlack || y > view.yMax + ySlack;
      if (out && prevY !== null && (prevY < view.yMin - ySlack || prevY > view.yMax + ySlack)) {
        shouldBreak = true;
      }
    }

    if (shouldBreak) {
      if (current.length > 1) segments.push(current.join(" "));
      current = [];
    }

    current.push(`${i === 0 || current.length === 0 ? "M" : "L"}${mapX(x).toFixed(2)},${mapY(y).toFixed(2)}`);
    prevSlope = prevY === null ? null : (y - prevY) / step;
    prevY = y;
  }

  if (current.length > 1) segments.push(current.join(" "));

  return {
    segments,
    visible: segments.length > 0,
    yMin: Number.isFinite(yMin) ? yMin : view.yMin,
    yMax: Number.isFinite(yMax) ? yMax : view.yMax,
  };
}

/**
 * 数值求导（中心差分），用于切线、割线斜率和「斜率读数」。
 * h 取视口跨度的 1e-4 量级，兼顾精度和浮点误差。
 */
export function derivative(fn: (x: number) => number, x: number, span: number): number {
  const h = Math.max(1e-7, Math.abs(span) * 1e-5);
  const up = fn(x + h);
  const down = fn(x - h);
  if (!Number.isFinite(up) || !Number.isFinite(down)) {
    // 边界处退化成单侧差分
    const forward = fn(x + h);
    const backward = fn(x - h);
    if (Number.isFinite(forward) && Number.isFinite(fn(x))) return (forward - fn(x)) / h;
    if (Number.isFinite(backward) && Number.isFinite(fn(x))) return (fn(x) - backward) / h;
    return NaN;
  }
  return (up - down) / (2 * h);
}

/**
 * 推断初始视口的 y 范围。
 *
 * 这是修掉「参数区间太短、变化不明显」的关键：旧版 yLimit 是静态常数，
 * 指数函数 a=0.1 时曲线振幅只有 0.12，在 ±40 的轴上完全看不出变化。
 * 这里按当前参数实际算一遍极值，让轴范围跟着参数走。
 */
export function inferYRange(
  fn: (x: number) => number,
  xMin: number,
  xMax: number,
  margin = 0.15,
): [number, number] {
  const n = 200;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i <= n; i++) {
    const y = fn(xMin + ((xMax - xMin) * i) / n);
    if (!Number.isFinite(y)) continue;
    if (y < lo) lo = y;
    if (y > hi) hi = y;
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [-5, 5];
  // 夹住极端值：1/x 在边界会冲到 1e15，不能让轴范围跟着爆
  const limit = 1e4;
  lo = Math.max(lo, -limit);
  hi = Math.min(hi, limit);
  if (lo === hi) {
    const bump = Math.abs(lo) > 0 ? Math.abs(lo) * 0.5 : 1;
    return [lo - bump, hi + bump];
  }
  const pad = (hi - lo) * margin;
  return [lo - pad, hi + pad];
}

/**
 * 让 y 范围平滑过渡到新目标。
 *
 * 拖滑块时如果轴范围直接跳变，曲线会「抖」—— 这一点比范围不准更伤体验。
 * 用指数平滑逼近，每帧只走一部分，视觉上像轴在「跟着」曲线。
 */
export function easeRange(current: [number, number], target: [number, number], factor = 0.35): [number, number] {
  const blend = (from: number, to: number) => from + (to - from) * factor;
  return [blend(current[0], target[0]), blend(current[1], target[1])];
}

/** 两个范围是否已经足够接近，可以停止缓动。 */
export function rangeSettled(current: [number, number], target: [number, number], tolerance = 1e-3): boolean {
  const scale = Math.max(Math.abs(target[1] - target[0]), 1e-9);
  return (
    Math.abs(current[0] - target[0]) / scale < tolerance &&
    Math.abs(current[1] - target[1]) / scale < tolerance
  );
}
