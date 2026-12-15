"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";

import { Slider } from "@/components/base/slider/slider";
import { Tex, MathText } from "@/components/zhixu/math";
import { compileExpr, usedParams } from "@/components/zhixu/viz/expr";
import {
  createMapper,
  enforceAspect,
  gridTicks,
  panByPixels,
  tickLabel,
  viewCenter,
  zoomAt,
  type Padding,
  type Viewport,
} from "@/components/zhixu/viz/coord";
import { derivative, easeRange, inferYRange, rangeSettled, sampleCurve } from "@/components/zhixu/viz/sample";
import { AxisLabel, SvgTex } from "@/components/zhixu/viz/svg-tex";
import type { FunctionVizSpec, VizAnnotation, VizParam } from "@/components/zhixu/viz/spec";
import { cx } from "@/utils/cx";

/**
 * 函数图渲染器。
 *
 * 修掉的三个问题（都是旧版 function-card.tsx / plot.tsx 的实际缺陷）：
 *
 * 1. 「参数区间太短、变化不明显」—— 旧版 yLimit 是静态常数，指数函数 a=0.1
 *    时曲线振幅只有 0.12，在 ±40 的轴上是一条贴地直线。这里按当前参数实时
 *    算极值，轴范围缓动跟随（autoScaleY）。
 *
 * 2. 「坐标轴不能移动」—— 旧版 X_DOMAIN / Y_DOMAIN 是模块级常量。这里视口是
 *    state，拖拽平移、滚轮缩放、双击复位都有。
 *
 * 3. 「该用 LaTeX 的地方没用」—— 轴标签、刻度、Δx/Δy、斜率读数全部走 KaTeX。
 *
 * 另外采样从固定 97 点改成按像素密度自适应，并做了奇点断线处理。
 */

const W = 720;
const H = 264;
const PAD: Padding = { l: 44, r: 22, t: 22, b: 36 };

const TONE: Record<string, string> = {
  accent: "var(--zx-accent)",
  positive: "var(--zx-positive)",
  review: "var(--zx-review)",
  muted: "var(--zx-ink-3)",
};

export interface VizInteraction {
  /** 参数当前值。 */
  params: Record<string, number>;
  /** 当前视口。 */
  view: Viewport;
  /** 悬停点的 world 坐标。 */
  hover?: { x: number; y: number } | null;
}

/**
 * 解析 annotation 里的坐标。
 *
 * 支持三种写法：
 * - 数字：直接用；
 * - 参数名（"x0"）：查当前参数值，拖滑块时联动；
 * - 含参数的算式（"x0+dx"、"2*x0"）：编译后求值，这样「Q 在 P 右边 dx 处」
 *   才能真正跟着两个滑块联动 —— 这是割线→切线演示的核心。
 */
function resolve(
  value: number | string,
  params: Record<string, number>,
  paramNames: string[],
): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const direct = params[value];
  if (direct !== undefined) return direct;
  const asNumber = Number(value);
  if (Number.isFinite(asNumber)) return asNumber;
  // 算式：走安全解析器，参数表用当前值
  const compiled = compileExpr(value, paramNames);
  if (!compiled) return null;
  const result = compiled.fn(0, params);
  return Number.isFinite(result) ? result : null;
}

export function FunctionPlot({
  spec,
  onInteract,
  className,
}: {
  spec: FunctionVizSpec;
  /** 交互回传：用户拖滑块 / 平移 / 缩放时通知外部（可回传给模型）。 */
  onInteract?: (state: VizInteraction) => void;
  className?: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const svgRef = useRef<SVGSVGElement>(null);

  // 参数初值来自 spec
  const [params, setParams] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = {};
    for (const p of spec.params) initial[p.name] = p.value;
    return initial;
  });

  // 编译主表达式和附加曲线。参数名列表决定哪些标识符算变量。
  const paramNames = useMemo(() => spec.params.map((p) => p.name), [spec.params]);
  const compiled = useMemo(() => compileExpr(spec.expression, paramNames), [spec.expression, paramNames]);
  const extraCurves = useMemo(
    () =>
      (spec.curves ?? [])
        .map((curve) => ({ ...curve, fn: compileExpr(curve.expression, paramNames)?.fn }))
        .filter((curve): curve is typeof curve & { fn: NonNullable<typeof curve.fn> } => curve.fn !== undefined),
    [spec.curves, paramNames],
  );

  const fn = useCallback(
    (x: number) => (compiled ? compiled.fn(x, params) : NaN),
    [compiled, params],
  );

  // 推断 y 范围时用「参数取 spec 初值」的函数，避免参数变化导致初始视口跟着抖
  const fnAtInitial = useCallback(
    (x: number) => {
      if (!compiled) return NaN;
      const initial: Record<string, number> = {};
      for (const p of spec.params) initial[p.name] = p.value;
      return compiled.fn(x, initial);
    },
    [compiled, spec.params],
  );

  // 声明了但既不在表达式里、也没被标注引用的参数：提示模型，别让滑块拖了没反应。
  // annotation 里的 from/to/at/x 可以写参数名或含参数的算式（"x0+dx"），
  // 所以用标识符扫描把引用到的参数名都捞出来，而不是精确匹配字符串。
  const unusedParams = useMemo(() => {
    if (!compiled) return [];
    const used = new Set(usedParams(compiled.ast));
    for (const annotation of spec.annotations ?? []) {
      for (const value of Object.values(annotation)) {
        if (typeof value !== "string") continue;
        for (const name of spec.params) {
          if (new RegExp(`(^|[^a-zA-Z0-9_])${name.name}(?![a-zA-Z0-9_])`).test(value)) used.add(name.name);
        }
      }
    }
    return spec.params.filter((p) => !used.has(p.name)).map((p) => p.name);
  }, [compiled, spec.params, spec.annotations]);

  // 初始视口：x 用 spec.domain 或默认，y 按表达式实际推断。
  // lockAspect 时再把两个轴调成等比 —— 讲斜率/切线必须等比，
  // 否则 y = x 在图上不是 45°，视觉和数学对不上。
  const initialView = useMemo<Viewport>(() => {
    const xMin = spec.domain?.x?.[0] ?? -6;
    const xMax = spec.domain?.x?.[1] ?? 6;
    let next: Viewport;
    if (spec.domain?.y) {
      next = { xMin, xMax, yMin: spec.domain.y[0], yMax: spec.domain.y[1] };
    } else if (!compiled) {
      next = { xMin, xMax, yMin: -5, yMax: 5 };
    } else {
      const [yMin, yMax] = inferYRange(fnAtInitial, xMin, xMax);
      next = { xMin, xMax, yMin, yMax };
    }
    return spec.lockAspect ? enforceAspect(next, { w: W, h: H }, PAD) : next;
    // 只在 spec 变化时重算，参数变化由下面的 autoScaleY 处理
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec.expression, spec.domain, spec.lockAspect, compiled]);

  const [view, setView] = useState<Viewport>(initialView);
  const [autoY, setAutoY] = useState(spec.autoScaleY !== false);
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  /**
   * 曲线入场动画只播一次。
   * 播完就置 true 并摘掉 class —— 否则拖滑块时每次重渲染都会重新触发动画，
   * 曲线会一直闪。
   */
  const [curveShown, setCurveShown] = useState(false);

  useEffect(() => {
    if (curveShown) return;
    // 1100ms 是 zx-curve-reveal 的时长，留一点余量
    const timer = window.setTimeout(() => setCurveShown(true), 1200);
    return () => window.clearTimeout(timer);
  }, [curveShown]);

  // spec 换了（模型出了新卡片）就重置参数和视口
  useEffect(() => {
    const initial: Record<string, number> = {};
    for (const p of spec.params) initial[p.name] = p.value;
    setParams(initial);
    setView(initialView);
    setAutoY(spec.autoScaleY !== false);
    // 新卡片重新播一次曲线入场
    setCurveShown(false);
  }, [spec, initialView]);

  // autoScaleY：参数变了就重算 y 范围，缓动逼近目标
  // 用 rAF 做指数平滑，轴范围「跟着」曲线而不是跳变。
  // lockAspect 时必须关掉 —— 自动跟随会破坏两个轴的等比关系。
  useEffect(() => {
    if (!autoY || !compiled || spec.domain?.y || spec.lockAspect) return;
    const target = inferYRange(fn, view.xMin, view.xMax);
    let frame = 0;
    let current: [number, number] = [view.yMin, view.yMax];
    let alive = true;

    const tick = () => {
      if (!alive) return;
      current = easeRange(current, target, 0.35);
      if (rangeSettled(current, target)) {
        setView((prev) => ({ ...prev, yMin: target[0], yMax: target[1] }));
        return;
      }
      setView((prev) => ({ ...prev, yMin: current[0], yMax: current[1] }));
      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
    };
    // x 范围变化时也要重算（平移后新区域可能有更大极值）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, autoY, compiled, view.xMin, view.xMax]);

  const map = useMemo(() => createMapper(view, { w: W, h: H }, PAD), [view]);
  const grid = useMemo(() => gridTicks(view, { w: W, h: H }, PAD), [view]);

  // 曲线采样
  const main = useMemo(
    () => sampleCurve(fn, view, map.x, map.y, map.inner.w),
    [fn, view, map],
  );
  const extras = useMemo(
    () =>
      extraCurves.map((curve) => ({
        ...curve,
        // 附加曲线同样要绑定当前参数值，否则拖滑块时对比线不动
        sample: sampleCurve((x: number) => curve.fn(x, params), view, map.x, map.y, map.inner.w),
      })),
    [extraCurves, params, view, map],
  );

  // 交互回传
  useEffect(() => {
    onInteract?.({ params, view, hover });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, view, hover]);

  /* ---------------------------------------------------------- pan / zoom */

  const interactive = spec.interactive !== false;
  const dragStart = useRef<{ x: number; y: number; view: Viewport } | null>(null);

  const pointerToSvg = (event: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * W,
      y: ((event.clientY - rect.top) / rect.height) * H,
    };
  };

  const onPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!interactive) return;
    const point = pointerToSvg(event);
    // 只在绘图区内响应
    if (point.x < PAD.l || point.x > W - PAD.r || point.y < PAD.t || point.y > H - PAD.b) return;
    dragStart.current = { x: event.clientX, y: event.clientY, view };
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const point = pointerToSvg(event);
    const inside =
      point.x >= PAD.l && point.x <= W - PAD.r && point.y >= PAD.t && point.y <= H - PAD.b;

    if (dragStart.current) {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      // 换算成 SVG 用户单位的位移
      const dx = ((event.clientX - dragStart.current.x) / rect.width) * W;
      const dy = ((event.clientY - dragStart.current.y) / rect.height) * H;
      const next = panByPixels(dragStart.current.view, dx, dy, { w: W, h: H }, PAD);
      setView(spec.lockAspect ? enforceAspect(next, { w: W, h: H }, PAD) : next);
      return;
    }

    if (inside) {
      const x = map.invertX(point.x);
      const y = fn(x);
      setHover(Number.isFinite(y) ? { x, y } : null);
    } else {
      setHover(null);
    }
  };

  const onPointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    if (dragStart.current) {
      dragStart.current = null;
      setDragging(false);
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const onWheel = (event: React.WheelEvent<SVGSVGElement>) => {
    if (!interactive) return;
    // 只在绘图区内缩放，避免抢走页面滚动
    const point = pointerToSvg(event as unknown as React.PointerEvent<SVGSVGElement>);
    if (point.x < PAD.l || point.x > W - PAD.r || point.y < PAD.t || point.y > H - PAD.b) return;
    event.preventDefault();
    const anchor = { x: map.invertX(point.x), y: map.invertY(point.y) };
    const factor = event.deltaY > 0 ? 1.12 : 1 / 1.12;
    const zoomed = zoomAt(view, anchor.x, anchor.y, factor, { minSpanX: 1e-3, minSpanY: 1e-3, maxSpanX: 1e5, maxSpanY: 1e5 });
    // 等比时两个轴必须同步缩放，否则滚一下比例就歪了
    setView(spec.lockAspect ? enforceAspect(zoomed, { w: W, h: H }, PAD) : zoomed);
    // 用户手动缩放后停止 y 轴自动跟随，否则会跟用户抢控制权
    setAutoY(false);
  };

  const reset = () => {
    setView(initialView);
    setAutoY(spec.autoScaleY !== false);
  };

  const zoomBy = (factor: number) => {
    const { cx: centerX, cy: centerY } = viewCenter(view);
    const zoomed = zoomAt(view, centerX, centerY, factor);
    setView(spec.lockAspect ? enforceAspect(zoomed, { w: W, h: H }, PAD) : zoomed);
  };

  /* ------------------------------------------------------------ 标注绘制 */

  /**
   * 标签避让。多个标注挤在同一处时（P 点和割线标签经常重叠），
   * 按顺序记下已占用的位置，新标签如果撞上就往上/往下挪一格。
   * 只做一维避让（y 方向），足够解决实际重叠。
   */
  const placedLabels = useRef<Array<{ x: number; y: number }>>([]);

  const placeLabel = (x: number, y: number): { x: number; y: number } => {
    let candidate = { x, y };
    for (let attempt = 0; attempt < 6; attempt++) {
      const hit = placedLabels.current.some(
        (placed) => Math.abs(placed.x - candidate.x) < 46 && Math.abs(placed.y - candidate.y) < 15,
      );
      if (!hit) break;
      // 交替向上/向下错开，避免全部挤到一边
      const offset = Math.ceil((attempt + 1) / 2) * 17 * (attempt % 2 === 0 ? -1 : 1);
      candidate = { x, y: y + offset };
    }
    placedLabels.current.push(candidate);
    return candidate;
  };

  const renderAnnotation = (annotation: VizAnnotation, index: number) => {
    const tone = TONE[annotation.tone ?? "accent"];

    switch (annotation.kind) {
      case "point": {
        const x = resolve(annotation.x, params, paramNames);
        if (x === null) return null;
        const y = annotation.y !== undefined ? resolve(annotation.y, params, paramNames) : fn(x);
        if (y === null || !Number.isFinite(y)) return null;
        const px = map.x(x);
        const py = map.y(y);
        if (px < PAD.l - 20 || px > W - PAD.r + 20 || py < PAD.t - 20 || py > H - PAD.b + 20) return null;
        return (
          <g key={index}>
            <circle cx={px} cy={py} r={11} fill={tone} fillOpacity={0.14} />
            <circle cx={px} cy={py} r={5} fill={tone} stroke="var(--zx-panel)" strokeWidth={2} />
            {annotation.label && (() => {
              const at = placeLabel(px + 10, py - 12);
              return (
                <SvgTex
                  code={annotation.label}
                  x={at.x}
                  y={at.y}
                  anchor="start"
                  baseline="bottom"
                  fontSize={12.5}
                  color={tone}
                  halo="var(--zx-panel)"
                />
              );
            })()}
          </g>
        );
      }

      case "vline": {
        const x = resolve(annotation.x, params, paramNames);
        if (x === null) return null;
        const px = map.x(x);
        if (px < PAD.l || px > W - PAD.r) return null;
        return (
          <g key={index}>
            <line x1={px} y1={PAD.t} x2={px} y2={H - PAD.b} stroke={tone} strokeWidth={1.4} strokeDasharray="5 4" opacity={0.8} />
            {annotation.label && (
              <SvgTex code={annotation.label} x={px + 6} y={PAD.t + 12} anchor="start" fontSize={11.5} color={tone} halo="var(--zx-panel)" />
            )}
          </g>
        );
      }

      case "hline": {
        const y = resolve(annotation.y, params, paramNames);
        if (y === null) return null;
        const py = map.y(y);
        if (py < PAD.t || py > H - PAD.b) return null;
        return (
          <g key={index}>
            <line x1={PAD.l} y1={py} x2={W - PAD.r} y2={py} stroke={tone} strokeWidth={1.4} strokeDasharray="5 4" opacity={0.8} />
            {annotation.label && (
              <SvgTex code={annotation.label} x={W - PAD.r - 6} y={py - 8} anchor="end" fontSize={11.5} color={tone} halo="var(--zx-panel)" />
            )}
          </g>
        );
      }

      case "tangent": {
        const at = resolve(annotation.at, params, paramNames);
        if (at === null) return null;
        const y0 = fn(at);
        const slope = derivative(fn, at, view.xMax - view.xMin);
        if (!Number.isFinite(y0) || !Number.isFinite(slope)) return null;
        // 切线两端各延伸半个视口宽度
        const len = (view.xMax - view.xMin) / 2;
        const x1 = at - len;
        const x2 = at + len;
        return (
          <g key={index} clipPath={`url(#clip-${uid})`}>
            <line
              x1={map.x(x1)}
              y1={map.y(y0 + slope * (x1 - at))}
              x2={map.x(x2)}
              y2={map.y(y0 + slope * (x2 - at))}
              stroke={tone}
              strokeWidth={1.8}
              strokeDasharray="7 6"
            />
            {annotation.label && (() => {
              // 切线标签放在线的右端、绘图区右侧内收一段，避开右上角的悬停读数。
              // 切点处已经有 P 点标签，挤在一起会互相遮挡。
              const endX = W - PAD.r - 60;
              const endY = map.y(y0 + slope * (map.invertX(endX) - at));
              // 内层变量不能叫 at，会遮蔽外层的切点坐标
              const placed = placeLabel(endX, endY - 12);
              return (
                <SvgTex code={annotation.label} x={placed.x} y={placed.y} anchor="end" fontSize={12} color={tone} halo="var(--zx-panel)" />
              );
            })()}
          </g>
        );
      }

      case "secant": {
        const from = resolve(annotation.from, params, paramNames);
        const to = resolve(annotation.to, params, paramNames);
        if (from === null || to === null || from === to) return null;
        const y1 = fn(from);
        const y2 = fn(to);
        if (!Number.isFinite(y1) || !Number.isFinite(y2)) return null;
        const slope = (y2 - y1) / (to - from);
        const len = (view.xMax - view.xMin) / 2;
        const px1 = map.x(from);
        const py1 = map.y(y1);
        const px2 = map.x(to);
        const py2 = map.y(y2);
        return (
          <g key={index}>
            <g clipPath={`url(#clip-${uid})`}>
              <line
                x1={map.x(from - len)}
                y1={map.y(y1 + slope * -len)}
                x2={map.x(to + len)}
                y2={map.y(y2 + slope * len)}
                stroke={tone}
                strokeWidth={2.1}
                strokeLinecap="round"
              />
              {/* 斜率三角形：把「斜率 = Δy/Δx」画出来而不是写出来 */}
              {annotation.triangle !== false && (
                <path
                  d={`M${px1},${py1} L${px2},${py1} L${px2},${py2} Z`}
                  fill={tone}
                  fillOpacity={0.1}
                  stroke={tone}
                  strokeOpacity={0.45}
                  strokeWidth={1}
                  strokeDasharray="4 4"
                />
              )}
            </g>
            {annotation.triangle !== false && (
              <>
                {/* Δx 很小时三角形会塌成一条线，标签挤成一团，这时不画标注 */}
                {Math.abs(px2 - px1) > 34 && (
                  <SvgTex
                    code="\\Delta x"
                    x={(px1 + px2) / 2}
                    y={py1 + (py1 > py2 ? 16 : -8)}
                    fontSize={12}
                    color={tone}
                    halo="var(--zx-panel)"
                  />
                )}
                {Math.abs(py2 - py1) > 20 && (
                  <SvgTex
                    code="\\Delta y"
                    x={px2 + 8}
                    y={(py1 + py2) / 2}
                    anchor="start"
                    fontSize={12}
                    color={tone}
                    halo="var(--zx-panel)"
                  />
                )}
              </>
            )}
            <circle cx={px1} cy={py1} r={4.5} fill="var(--zx-panel)" stroke={tone} strokeWidth={2} />
            <circle cx={px2} cy={py2} r={4.5} fill="var(--zx-panel)" stroke={tone} strokeWidth={2} />
            {annotation.label && (() => {
              const at = placeLabel(px2 + 10, py2 - 12);
              return (
                <SvgTex code={annotation.label} x={at.x} y={at.y} anchor="start" baseline="bottom" fontSize={12} color={tone} halo="var(--zx-panel)" />
              );
            })()}
          </g>
        );
      }

      case "area": {
        const from = resolve(annotation.from, params, paramNames);
        const to = resolve(annotation.to, params, paramNames);
        if (from === null || to === null || from >= to) return null;
        const n = 80;
        const points: string[] = [];
        const baselineY = map.y(Math.max(view.yMin, Math.min(0, view.yMax)));
        for (let i = 0; i <= n; i++) {
          const x = from + ((to - from) * i) / n;
          const y = fn(x);
          if (!Number.isFinite(y)) continue;
          points.push(`${map.x(x).toFixed(2)},${map.y(y).toFixed(2)}`);
        }
        if (points.length < 2) return null;
        const path = `M${map.x(from).toFixed(2)},${baselineY.toFixed(2)} L${points.join(" L")} L${map.x(to).toFixed(2)},${baselineY.toFixed(2)} Z`;
        return (
          <g key={index} clipPath={`url(#clip-${uid})`}>
            <path d={path} fill={tone} fillOpacity={0.14} />
            {annotation.label && (
              <SvgTex code={annotation.label} x={map.x((from + to) / 2)} y={map.y(fn((from + to) / 2)) - 10} fontSize={12} color={tone} halo="var(--zx-panel)" />
            )}
          </g>
        );
      }
    }
  };

  // 轴是否在视口内。轴跑到屏外时，刻度标签要贴边显示，否则看不见坐标
  const axisY = map.y(0);
  const axisX = map.x(0);
  const yAxisInside = axisX >= PAD.l && axisX <= W - PAD.r;
  const xAxisInside = axisY >= PAD.t && axisY <= H - PAD.b;

  if (!compiled) {
    // 三级降级：解析失败也不给一坨代码，先按公式排版显示原文，再给可复制的源码
    return (
      <section className={cx("zx-home-card overflow-hidden", className)}>
        <header className="border-b border-[var(--zx-line)] px-4 py-3">
          <h3 className="text-[13px] font-semibold text-[var(--zx-ink)]">{spec.title}</h3>
        </header>
        <div className="p-4">
          <p className="text-[12px] text-[var(--zx-ink-3)]">这张图没画出来，先把原式按公式显示：</p>
          <div className="mt-2 rounded-lg bg-[var(--zx-panel-2)] px-3 py-3">
            <Tex code={spec.expression} display />
          </div>
          <details className="mt-2 text-[11.5px] text-[var(--zx-ink-3)]">
            <summary className="cursor-pointer select-none">查看原始表达式</summary>
            <pre className="mt-1 overflow-x-auto rounded-lg bg-[var(--zx-panel-2)] p-3 text-[12px] text-[var(--zx-ink-2)]">
              <code>{spec.expression}</code>
            </pre>
          </details>
          {spec.caption && <p className="mt-2 text-[12px] leading-relaxed text-[var(--zx-ink-2)]">{spec.caption}</p>}
        </div>
      </section>
    );
  }

  return (
    <section aria-label={spec.title} className={cx("zx-home-card min-w-0 overflow-hidden", className)}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--zx-line)] px-4 py-3">
        <h3 className="min-w-0 break-words text-[13px] font-semibold text-[var(--zx-ink)]">{spec.title}</h3>
        <div className="flex items-center gap-1">
          {interactive && (
            <>
              <button
                type="button"
                onClick={() => zoomBy(1 / 1.25)}
                className="zx-icon-button rounded-md px-1.5 py-1 text-[14px] leading-none"
                aria-label="放大"
                title="放大"
              >
                +
              </button>
              <button
                type="button"
                onClick={() => zoomBy(1.25)}
                className="zx-icon-button rounded-md px-1.5 py-1 text-[14px] leading-none"
                aria-label="缩小"
                title="缩小"
              >
                −
              </button>
              <button
                type="button"
                onClick={reset}
                className="zx-icon-button rounded-md px-1.5 py-1 text-[11px] leading-none"
                aria-label="重置视图"
                title="重置视图"
              >
                重置
              </button>
            </>
          )}
        </div>
      </header>

      <div className="p-3">
        {/* 表达式用 KaTeX 渲染，参数值实时跟随 */}
        <p className="mb-2 text-center text-[15px] text-[var(--zx-ink)]">
          <Tex code={buildLatex(spec.expression, params)} />
        </p>

        <div className="zx-function-plot relative w-full min-w-0">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            className={cx("h-auto w-full touch-none select-none", dragging ? "cursor-grabbing" : interactive ? "cursor-grab" : "cursor-default")}
            role="img"
            aria-label={`${spec.title}：函数 ${spec.expression} 的图像，可用方向键平移`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onPointerLeave={() => setHover(null)}
            onWheel={onWheel}
            onDoubleClick={reset}
          >
            <defs>
              <clipPath id={`clip-${uid}`}>
                <rect x={PAD.l} y={PAD.t} width={W - PAD.l - PAD.r} height={H - PAD.t - PAD.b} rx="8" />
              </clipPath>
              <linearGradient id={`fill-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--zx-accent)" stopOpacity="0.16" />
                <stop offset="70%" stopColor="var(--zx-accent)" stopOpacity="0.03" />
                <stop offset="100%" stopColor="var(--zx-accent)" stopOpacity="0" />
              </linearGradient>
              <marker id={`arrow-${uid}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" fill="var(--zx-line-strong)" />
              </marker>
            </defs>

            {/* 次网格 */}
            <g stroke="var(--zx-line)" strokeWidth="1" clipPath={`url(#clip-${uid})`}>
              {grid.minorX.map((x) => (
                <line key={`mx-${x}`} x1={map.x(x)} y1={PAD.t} x2={map.x(x)} y2={H - PAD.b} opacity="0.5" />
              ))}
              {grid.minorY.map((y) => (
                <line key={`my-${y}`} x1={PAD.l} y1={map.y(y)} x2={W - PAD.r} y2={map.y(y)} opacity="0.5" />
              ))}
            </g>

            {/* 主网格 */}
            <g stroke="var(--zx-line)" strokeWidth="1" clipPath={`url(#clip-${uid})`}>
              {grid.majorX.map((x) => (
                <line key={`gx-${x}`} x1={map.x(x)} y1={PAD.t} x2={map.x(x)} y2={H - PAD.b} />
              ))}
              {grid.majorY.map((y) => (
                <line key={`gy-${y}`} x1={PAD.l} y1={map.y(y)} x2={W - PAD.r} y2={map.y(y)} />
              ))}
            </g>

            {/* 曲线下渐变（只在主曲线有可见段时画） */}
            {main.visible && (
              <g clipPath={`url(#clip-${uid})`}>
                {main.segments.map((segment, index) => (
                  <path
                    key={index}
                    d={`${segment} L${map.x(view.xMax)},${map.y(0)} L${map.x(view.xMin)},${map.y(0)} Z`}
                    fill={`url(#fill-${uid})`}
                  />
                ))}
              </g>
            )}

            {/* 坐标轴 */}
            <g stroke="var(--zx-line-strong)" strokeWidth="1.2" clipPath={`url(#clip-${uid})`}>
              <line x1={PAD.l - 6} y1={axisY} x2={W - PAD.r + 8} y2={axisY} markerEnd={`url(#arrow-${uid})`} />
              <line x1={axisX} y1={H - PAD.b + 6} x2={axisX} y2={PAD.t - 8} markerEnd={`url(#arrow-${uid})`} />
            </g>

            {/* 附加对比曲线 */}
            <g clipPath={`url(#clip-${uid})`} fill="none">
              {extras.map((curve, index) =>
                curve.sample.segments.map((segment, segIndex) => (
                  <path
                    key={`${index}-${segIndex}`}
                    d={segment}
                    stroke={TONE[curve.tone ?? "muted"]}
                    strokeWidth={1.8}
                    strokeDasharray={curve.dashed ? "6 5" : undefined}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )),
              )}
            </g>

            {/* 主曲线。首次挂载时从左往右画出；拖滑块 / 平移时不再重播（否则会一直闪）。
                动画靠 class 驱动，播完后 CSS animation 不会重触发，除非 class 变化。 */}
            <g clipPath={`url(#clip-${uid})`} fill="none" className={!curveShown ? "zx-curve-reveal" : undefined}>
              {main.segments.map((segment, index) => (
                <path key={index} d={segment} stroke="var(--zx-curve)" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
              ))}
            </g>

            {/* 标注。每次渲染前清空避让记录，否则上一帧的位置会一直占着 */}
            {(() => {
              placedLabels.current = [];
              return (spec.annotations ?? []).map(renderAnnotation);
            })()}

            {/* 刻度：数字用等宽，轴标签用 KaTeX */}
            <g fontSize="11" fill="var(--zx-ink-3)" style={{ fontVariantNumeric: "tabular-nums" }}>
              {grid.majorX.map((x) => {
                const px = map.x(x);
                if (px < PAD.l - 1 || px > W - PAD.r + 1) return null;
                // x 轴跑出视口时，刻度贴到底边
                const py = xAxisInside ? axisY + 16 : H - PAD.b + 16;
                return (
                  <text key={`lx-${x}`} x={px} y={py} textAnchor="middle">
                    {tickLabel(x, grid.stepX)}
                  </text>
                );
              })}
              {grid.majorY.map((y) => {
                const py = map.y(y);
                if (py < PAD.t - 1 || py > H - PAD.b + 1) return null;
                const px = yAxisInside ? axisX - 9 : PAD.l - 6;
                return (
                  <text key={`ly-${y}`} x={px} y={py + 4} textAnchor="end">
                    {tickLabel(y, grid.stepY)}
                  </text>
                );
              })}
            </g>

            {/* 轴名 */}
            <AxisLabel code="x" x={W - PAD.r + 2} y={xAxisInside ? axisY - 10 : H - PAD.b - 8} anchor="start" color="var(--zx-ink-2)" />
            <AxisLabel code="y" x={yAxisInside ? axisX + 10 : PAD.l + 10} y={PAD.t - 2} anchor="start" baseline="top" color="var(--zx-ink-2)" />

            {/* 悬停读数 */}
            {hover && !dragging && (
              <g>
                <line x1={map.x(hover.x)} y1={PAD.t} x2={map.x(hover.x)} y2={H - PAD.b} stroke="var(--zx-icon)" strokeWidth={1} strokeDasharray="3 3" opacity={0.6} />
                <circle cx={map.x(hover.x)} cy={map.y(hover.y)} r={4} fill="var(--zx-accent)" stroke="var(--zx-panel)" strokeWidth={2} />
              </g>
            )}
          </svg>

          {/* 悬停坐标读数 */}
          {hover && !dragging && (
            <div className="pointer-events-none absolute right-3 top-2 rounded-md border border-[var(--zx-line)] bg-[var(--zx-panel)] px-2 py-1 text-[11px] tabular-nums text-[var(--zx-ink-2)] shadow-sm">
              x = {hover.x.toFixed(3)}，y = {hover.y.toFixed(3)}
            </div>
          )}
        </div>

        {/* 图例：主曲线 + 附加曲线 */}
        {(extras.length > 0 || spec.curves?.length) && (
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 px-1 text-[11.5px] text-[var(--zx-ink-2)]">
            <li className="flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-4 rounded-full bg-[var(--zx-curve)]" aria-hidden />
              <span>主曲线</span>
            </li>
            {extras.map((curve, index) => (
              <li key={index} className="flex items-center gap-1.5">
                <span
                  className="inline-block h-0.5 w-4 rounded-full"
                  style={{
                    background: curve.dashed ? "transparent" : TONE[curve.tone ?? "muted"],
                    borderTop: curve.dashed ? `2px dashed ${TONE[curve.tone ?? "muted"]}` : undefined,
                  }}
                  aria-hidden
                />
                <span>{curve.label ?? curve.expression}</span>
              </li>
            ))}
          </ul>
        )}

        {/* 参数滑块 */}
        {spec.params.length > 0 && (
          <div className="zx-progress mt-3 grid gap-3 sm:grid-cols-2 sm:gap-4">
            {spec.params.map((param) => (
              <ParamSlider
                key={param.name}
                param={param}
                value={params[param.name] ?? param.value}
                onChange={(value) => setParams((prev) => ({ ...prev, [param.name]: value }))}
                unused={unusedParams.includes(param.name)}
              />
            ))}
          </div>
        )}

        {/* 声明了但表达式没用到的参数：明确告诉用户，别让人拖了没反应 */}
        {unusedParams.length > 0 && (
          <p className="mt-2 text-[11.5px] text-[var(--zx-review)]">
            参数 {unusedParams.join("、")} 没有出现在表达式里，拖动不会改变图像。
          </p>
        )}

        {spec.question && (
          <div className="mt-3 rounded-lg bg-[var(--zx-accent-soft)] px-3 py-2 text-[12.5px] leading-relaxed text-[var(--zx-ink)]">
            <MathText text={spec.question} />
          </div>
        )}
        {spec.caption && (
          <div className="mt-2 text-[12px] leading-relaxed text-[var(--zx-ink-2)]">
            <MathText text={spec.caption} />
          </div>
        )}

        {interactive && (
          <p className="mt-2 text-[11px] text-[var(--zx-ink-3)]">
            拖拽平移 · 滚轮缩放 · 双击复位{autoY ? "" : " · 已手动缩放，y 轴不再自动跟随"}
          </p>
        )}
      </div>
    </section>
  );
}

/**
 * 参数滑块。标签用 KaTeX 显示成 a = 1.50，比纯文本「系数 a · 1.50」清楚。
 */
function ParamSlider({
  param,
  value,
  onChange,
  unused,
}: {
  param: VizParam;
  value: number;
  onChange: (value: number) => void;
  unused: boolean;
}) {
  const decimals = param.step >= 1 ? 0 : Math.min(4, Math.ceil(-Math.log10(param.step)));
  return (
    <Slider
      minValue={param.min}
      maxValue={param.max}
      step={param.step}
      value={value}
      onChange={(next) => onChange(next as number)}
      thumbLabel={param.label}
      showTooltip={false}
      label={
        <span className="flex items-baseline gap-1.5 text-[12px]">
          <span className="text-[var(--zx-ink-2)]">{param.label}</span>
          <span className="font-serif italic text-[var(--zx-ink)]">
            {param.name} = {value.toFixed(decimals)}
            {param.unit ? ` ${param.unit}` : ""}
          </span>
          {unused && <span className="text-[10.5px] text-[var(--zx-review)]">（未使用）</span>}
        </span>
      }
    />
  );
}

/**
 * 把表达式里的参数名替换成当前值，生成带数值的 LaTeX。
 * 「y = a sin(bx)」在 a=2、b=3 时显示成「y = 2 sin(3x)」，比只显示符号直观。
 */
function buildLatex(expression: string, params: Record<string, number>): string {
  let latex = expression.replace(/^y\s*=\s*/i, "");

  // pow(a,b) → a^{b}（模型很爱写 pow，直接丢给 KaTeX 会显示成 "pow(...)"）
  for (let pass = 0; pass < 3; pass++) {
    const next = latex.replace(/\bpow\s*\(([^()]*?),\s*([^()]*?)\)/g, "\\left($1\\right)^{$2}");
    if (next === latex) break;
    latex = next;
  }

  latex = latex
    .replace(/\bB\s*\(/g, "\\mathrm{B}(")
    .replace(/\*/g, "\\cdot ")
    .replace(/\b(sin|cos|tan|asin|acos|atan|sinh|cosh|tanh|ln|exp)\b/g, "\\$1")
    .replace(/\bpi\b/g, "\\pi");

  for (const [name, value] of Object.entries(params)) {
    const rounded = Math.abs(value) < 1e-9 ? 0 : Number(value.toFixed(3));
    // 只替换独立的变量名，不动 \sin 之类的命令
    latex = latex.replace(new RegExp(`(^|[^a-zA-Z0-9_\\\\])(${name})(?![a-zA-Z0-9_])`, "g"), `$1${rounded}`);
  }
  return `y = ${latex}`;
}
