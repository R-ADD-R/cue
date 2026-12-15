/**
 * 可视化坐标系内核。
 *
 * 所有渲染器共用这一份：视口（world 坐标范围）→ 像素的映射、刻度步长的
 * 自适应计算、网格主次判定。plot.tsx 早期把 X_DOMAIN / Y_DOMAIN 写成模块级
 * 常量，导致坐标轴不能动、参数变化时曲线振幅和轴范围对不上；这里把视口做成
 * 可传入、可修改的状态，由渲染器决定初值并响应 pan / zoom。
 *
 * 约定：
 * - world 坐标是数学坐标系（x 向右、y 向上），像素坐标是 SVG 坐标系（y 向下）；
 * - 视口用 {xMin, xMax, yMin, yMax} 表达，渲染器持有它，交互只改它；
 * - 刻度步长走「1 / 2 / 5 × 10^n」序列，这样缩放时刻度不会跳成 0.333 这种数；
 * - 像素比例（每 1 个 world 单位多少像素）两个轴分别算，不假设等比 —— 函数图
 *   经常需要 x、y 比例不同才能看清，但斜率类图形要等比，交给渲染器用
 *   `lockAspect` 表达。
 */

export interface Viewport {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

export interface Padding {
  l: number;
  r: number;
  t: number;
  b: number;
}

export interface Size {
  w: number;
  h: number;
}

/** 画布内实际绘图区（去掉四周留白）的像素尺寸。 */
export function plotSize(size: Size, pad: Padding): Size {
  return { w: Math.max(1, size.w - pad.l - pad.r), h: Math.max(1, size.h - pad.t - pad.b) };
}

/**
 * 视口 → 映射函数。返回一个把 world 坐标换成 SVG 像素坐标的转换器。
 * 抽成函数而不是每次算比例，是为了让渲染器在一次重绘里复用同一份映射。
 */
export function createMapper(view: Viewport, size: Size, pad: Padding) {
  const inner = plotSize(size, pad);
  const xSpan = view.xMax - view.xMin || 1;
  const ySpan = view.yMax - view.yMin || 1;

  const x = (value: number) => pad.l + ((value - view.xMin) / xSpan) * inner.w;
  const y = (value: number) => size.h - pad.b - ((value - view.yMin) / ySpan) * inner.h;
  /** 像素 → world，pan 时用。 */
  const invertX = (px: number) => view.xMin + ((px - pad.l) / inner.w) * xSpan;
  const invertY = (py: number) => view.yMin + ((size.h - pad.b - py) / inner.h) * ySpan;
  /** 每 1 个 world 单位对应多少像素，用于判断线宽、点半径是否要随缩放变化。 */
  const unitX = inner.w / xSpan;
  const unitY = inner.h / ySpan;

  return { x, y, invertX, invertY, unitX, unitY, inner };
}

/* ------------------------------------------------------------------ 刻度 */

/**
 * 「好看」的步长：在 1 / 2 / 5 × 10^n 里挑一个让刻度数量落在 target 附近的。
 * 缩放时步长会沿这个序列连续变化（…0.05 → 0.1 → 0.2 → 0.5 → 1…），
 * 不会出现 0.333 这种让人别扭的数。
 */
export function niceStep(span: number, target = 6): number {
  if (!(span > 0) || !Number.isFinite(span)) return 1;
  const raw = span / Math.max(1, target);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalized = raw / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return step * magnitude;
}

/**
 * 落在 [min, max] 内的刻度值。浮点误差用 epsilon 兜住，
 * 否则 0.1 步长累加会出现 0.30000000000000004 这种刻度标签。
 */
export function ticks(min: number, max: number, step: number): number[] {
  if (!(step > 0) || !Number.isFinite(step)) return [];
  const out: number[] = [];
  const first = Math.ceil(min / step - 1e-9);
  const last = Math.floor(max / step + 1e-9);
  // 刻度数量上限保护：极端缩放时避免生成上万个 DOM 节点
  if (last - first > 400) return [];
  for (let i = first; i <= last; i++) {
    const value = i * step;
    out.push(Math.abs(value) < step * 1e-9 ? 0 : Number(value.toPrecision(12)));
  }
  return out;
}

/**
 * 主刻度 + 次刻度。次刻度固定是主刻度的 1/5 或 1/2，
 * 这样网格密度随缩放平滑变化，而不是突然多出一倍线。
 */
export function gridTicks(view: Viewport, size: Size, pad: Padding, target = 6) {
  const inner = plotSize(size, pad);
  const stepX = niceStep(view.xMax - view.xMin, target);
  const stepY = niceStep(view.yMax - view.yMin, Math.max(2, Math.round((target * inner.h) / inner.w)));
  const minorFactor = 5;
  return {
    majorX: ticks(view.xMin, view.xMax, stepX),
    majorY: ticks(view.yMin, view.yMax, stepY),
    minorX: ticks(view.xMin, view.xMax, stepX / minorFactor),
    minorY: ticks(view.yMin, view.yMax, stepY / minorFactor),
    stepX,
    stepY,
  };
}

/** 刻度标签：整数不带小数点，小数最多两位，去掉 -0。 */
export function tickLabel(value: number, step: number): string {
  if (Object.is(value, -0) || value === 0) return "0";
  const decimals = step >= 1 ? 0 : Math.min(4, Math.ceil(-Math.log10(step)));
  const text = value.toFixed(decimals);
  return text === "-0" ? "0" : text;
}

/* ------------------------------------------------------------ 视口操作 */

/** 视口中心与跨度，zoom / pan 都基于它做变换。 */
export function viewCenter(view: Viewport) {
  return {
    cx: (view.xMin + view.xMax) / 2,
    cy: (view.yMin + view.yMax) / 2,
    spanX: view.xMax - view.xMin,
    spanY: view.yMax - view.yMin,
  };
}

/**
 * 以 world 坐标 (cx, cy) 为锚点缩放。factor < 1 放大（看得更细），
 * factor > 1 缩小。锚点保持不动 —— 鼠标指着的那个点不会跑。
 */
export function zoomAt(view: Viewport, cx: number, cy: number, factor: number, limits?: ViewportLimits): Viewport {
  const { spanX, spanY } = viewCenter(view);
  const nextX = clampSpan(spanX * factor, limits?.minSpanX, limits?.maxSpanX);
  const nextY = clampSpan(spanY * factor, limits?.minSpanY, limits?.maxSpanY);
  // 锚点在视口里的相对位置（0~1）保持不变
  const rx = spanX === 0 ? 0.5 : (cx - view.xMin) / spanX;
  const ry = spanY === 0 ? 0.5 : (cy - view.yMin) / spanY;
  return {
    xMin: cx - rx * nextX,
    xMax: cx + (1 - rx) * nextX,
    yMin: cy - ry * nextY,
    yMax: cy + (1 - ry) * nextY,
  };
}

export interface ViewportLimits {
  /** 跨度下限，防止无限放大到全是数值噪声。 */
  minSpanX?: number;
  minSpanY?: number;
  /** 跨度上限，防止缩小到曲线变成一个点。 */
  maxSpanX?: number;
  maxSpanY?: number;
}

function clampSpan(span: number, min?: number, max?: number) {
  let next = span;
  if (min !== undefined) next = Math.max(next, min);
  if (max !== undefined) next = Math.min(next, max);
  return next;
}

/** 按像素位移平移视口。dxPx / dyPx 是鼠标移动的像素量。 */
export function panByPixels(view: Viewport, dxPx: number, dyPx: number, size: Size, pad: Padding): Viewport {
  const inner = plotSize(size, pad);
  const { spanX, spanY } = viewCenter(view);
  const shiftX = (dxPx / inner.w) * spanX;
  const shiftY = (dyPx / inner.h) * spanY;
  return {
    xMin: view.xMin - shiftX,
    xMax: view.xMax - shiftX,
    // 像素向下为正，world 向上为正，所以符号要反
    yMin: view.yMin + shiftY,
    yMax: view.yMax + shiftY,
  };
}

/**
 * 把视口调成「两个轴每单位像素数相等」。
 *
 * 讲斜率、切线、几何意义时必须等比，否则 y = x 在图上不是 45°，
 * 「斜率 = 2」看起来也不像两倍陡 —— 视觉和数学对不上。
 *
 * 做法：保留 x 范围（它决定看多宽），按 x 的像素比例反推 y 范围，
 * 并保持 y 的中心点不动，这样等比化不会让曲线跳走。
 */
export function enforceAspect(view: Viewport, size: Size, pad: Padding): Viewport {
  const inner = plotSize(size, pad);
  const spanX = view.xMax - view.xMin;
  const spanY = view.yMax - view.yMin;
  if (spanX <= 0 || spanY <= 0) return view;
  // 每 1 个 x 单位多少像素；y 要达到同样比例需要的跨度
  const targetSpanY = (spanX / inner.w) * inner.h;
  const { cy } = viewCenter(view);
  return {
    xMin: view.xMin,
    xMax: view.xMax,
    yMin: cy - targetSpanY / 2,
    yMax: cy + targetSpanY / 2,
  };
}

/**
 * 让视口在给定范围内留出 margin 比例的余量。
 * 用于「y 轴跟随参数」：算出一组采样值的极值后，把轴范围撑到刚好装下。
 */
export function fitRange(min: number, max: number, margin = 0.15): [number, number] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [-1, 1];
  if (min === max) {
    const bump = Math.abs(min) > 0 ? Math.abs(min) * 0.5 : 1;
    return [min - bump, max + bump];
  }
  const pad = (max - min) * margin;
  return [min - pad, max + pad];
}

/**
 * 视口是否「装得下」一个值。用来裁掉画到屏外的线段，
 * 避免 tan(x) 这类函数在奇点处画出一条贯穿全屏的竖线。
 */
export function inside(view: Viewport, x: number, y: number, tolerance = 0) {
  return (
    x >= view.xMin - tolerance &&
    x <= view.xMax + tolerance &&
    y >= view.yMin - tolerance &&
    y <= view.yMax + tolerance
  );
}
