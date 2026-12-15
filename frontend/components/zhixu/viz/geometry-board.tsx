"use client";

import { useMemo, useRef, useState } from "react";

import { MathText } from "@/components/zhixu/math";
import { cx } from "@/utils/cx";
import type { GeometryVizSpec } from "@/components/zhixu/viz/spec";

const W = 720;
const H = 440;

interface Pt {
  x: number;
  y: number;
  fixed?: boolean;
  label?: string;
}

/** 欧氏几何板：点可拖动，线段 / 圆 / 多边形 / 角实时跟随 */
export function GeometryBoard({ spec, className }: { spec: GeometryVizSpec; className?: string }) {
  const [points, setPoints] = useState<Record<string, Pt>>(() =>
    Object.fromEntries(
      spec.points.map((p) => [p.id, { x: p.x, y: p.y, fixed: p.fixed, label: p.label ?? p.id }]),
    ),
  );
  const svgRef = useRef<SVGSVGElement>(null);
  const dragging = useRef<string | null>(null);

  const circleRadii = useMemo(
    () =>
      (spec.circles ?? []).map((circle) => {
        // 圆心支持三种写法：点名 / [x,y] / {x,y}
        const raw = circle.center;
        let center: { x: number; y: number } | null = null;
        if (typeof raw === "string") center = points[raw] ?? null;
        else if (Array.isArray(raw)) center = { x: raw[0], y: raw[1] };
        else if (raw && typeof raw === "object") center = { x: raw.x, y: raw.y };

        if (!center) return { center: { x: 0, y: 0 }, radius: 1, label: circle.label };
        if (circle.radius) return { center, radius: circle.radius, label: circle.label };
        const through = circle.through ? points[circle.through] : undefined;
        return {
          center,
          radius: through ? Math.hypot(through.x - center.x, through.y - center.y) : 1,
          label: circle.label,
        };
      }),
    [spec.circles, points],
  );

  // 等比映射：几何图不能把圆画成椭圆
  const view = useMemo(() => {
    const xs = Object.values(points).map((p) => p.x);
    const ys = Object.values(points).map((p) => p.y);
    for (const c of circleRadii) {
      xs.push(c.center.x - c.radius, c.center.x + c.radius);
      ys.push(c.center.y - c.radius, c.center.y + c.radius);
    }
    let minX = Math.min(...xs);
    let maxX = Math.max(...xs);
    let minY = Math.min(...ys);
    let maxY = Math.max(...ys);
    const padX = Math.max(1, (maxX - minX) * 0.18);
    const padY = Math.max(1, (maxY - minY) * 0.18);
    minX -= padX;
    maxX += padX;
    minY -= padY;
    maxY += padY;

    const scale = Math.min((W - 60) / (maxX - minX || 1), (H - 60) / (maxY - minY || 1));
    const offsetX = (W - (maxX - minX) * scale) / 2;
    const offsetY = (H - (maxY - minY) * scale) / 2;

    return {
      x: (value: number) => offsetX + (value - minX) * scale,
      y: (value: number) => H - offsetY - (value - minY) * scale,
      scale,
      minX,
      maxX,
      minY,
      maxY,
    };
  }, [points, circleRadii]);

  function toSvg(event: React.PointerEvent) {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const px = ((event.clientX - rect.left) / rect.width) * W;
    const py = ((event.clientY - rect.top) / rect.height) * H;
    return {
      x: (px - (W - (view.maxX - view.minX) * view.scale) / 2) / view.scale + view.minX,
      y: (H - (py - (H - (view.maxY - view.minY) * view.scale) / 2)) / view.scale + view.minY,
    };
  }

  const gridLines = useMemo(() => {
    if (!spec.grid) return null;
    const xs: number[] = [];
    const ys: number[] = [];
    for (let x = Math.ceil(view.minX); x <= Math.floor(view.maxX); x += 1) xs.push(x);
    for (let y = Math.ceil(view.minY); y <= Math.floor(view.maxY); y += 1) ys.push(y);
    return { xs, ys };
  }, [spec.grid, view]);

  return (
    <section aria-label={spec.title} className={cx("zx-home-card min-w-0 overflow-hidden", className)}>
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--zx-line)] px-4 py-3">
        <h3 className="min-w-0 break-words text-[13px] font-semibold text-[var(--zx-ink)]">{spec.title}</h3>
        <span className="text-[11px] text-[var(--zx-ink-3)]">拖动点可改变图形</span>
      </header>

      <div className="px-2 pt-2">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full touch-none select-none"
          role="img"
          aria-label={spec.title}
          onPointerMove={(event) => {
            const id = dragging.current;
            if (!id) return;
            const p = toSvg(event);
            if (!p) return;
            setPoints((prev) => (prev[id]?.fixed ? prev : { ...prev, [id]: { ...prev[id], x: p.x, y: p.y } }));
          }}
          onPointerUp={() => {
            dragging.current = null;
          }}
          onPointerLeave={() => {
            dragging.current = null;
          }}
        >
          {gridLines && (
            <g stroke="var(--zx-line)" strokeWidth="1">
              {gridLines.xs.map((x) => (
                <line key={`gx${x}`} x1={view.x(x)} y1={view.y(view.minY)} x2={view.x(x)} y2={view.y(view.maxY)} />
              ))}
              {gridLines.ys.map((y) => (
                <line key={`gy${y}`} x1={view.x(view.minX)} y1={view.y(y)} x2={view.x(view.maxX)} y2={view.y(y)} />
              ))}
            </g>
          )}

          {(spec.polygons ?? []).map((polygon, index) => {
            const d = polygon
              .map((id, i) => {
                const p = points[id];
                return p ? `${i === 0 ? "M" : "L"}${view.x(p.x)},${view.y(p.y)}` : "";
              })
              .join(" ");
            return (
              <path
                key={`poly${index}`}
                d={`${d} Z`}
                fill="var(--zx-accent)"
                fillOpacity="0.08"
                stroke="var(--zx-accent)"
                strokeOpacity="0.25"
                strokeWidth="1"
              />
            );
          })}

          {circleRadii.map((circle, index) => (
            <circle
              key={`c${index}`}
              cx={view.x(circle.center.x)}
              cy={view.y(circle.center.y)}
              r={circle.radius * view.scale}
              fill="none"
              stroke="var(--zx-curve)"
              strokeWidth="1.8"
            />
          ))}

          {(spec.segments ?? []).map(([a, b], index) => {
            const pa = points[a];
            const pb = points[b];
            if (!pa || !pb) return null;
            return (
              <line
                key={`s${index}`}
                x1={view.x(pa.x)}
                y1={view.y(pa.y)}
                x2={view.x(pb.x)}
                y2={view.y(pb.y)}
                stroke="var(--zx-ink-2)"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            );
          })}

          {(spec.angles ?? []).map((angle, index) => {
            const at = points[angle.at];
            const from = points[angle.from];
            const to = points[angle.to];
            if (!at || !from || !to) return null;
            const a1 = Math.atan2(from.y - at.y, from.x - at.x);
            const a2 = Math.atan2(to.y - at.y, to.x - at.x);
            const r = 26;
            const start = { x: at.x + Math.cos(a1) * (r / view.scale), y: at.y + Math.sin(a1) * (r / view.scale) };
            const end = { x: at.x + Math.cos(a2) * (r / view.scale), y: at.y + Math.sin(a2) * (r / view.scale) };
            let delta = a2 - a1;
            while (delta <= -Math.PI) delta += Math.PI * 2;
            while (delta > Math.PI) delta -= Math.PI * 2;
            const large = Math.abs(delta) > Math.PI ? 1 : 0;
            const sweep = delta > 0 ? 1 : 0;
            const mid = a1 + delta / 2;
            return (
              <g key={`a${index}`}>
                <path
                  d={`M${view.x(at.x)},${view.y(at.y)} L${view.x(start.x)},${view.y(start.y)} A${r},${r} 0 ${large} ${sweep} ${view.x(end.x)},${view.y(end.y)} Z`}
                  fill="var(--zx-secant)"
                  fillOpacity="0.12"
                  stroke="var(--zx-secant)"
                  strokeWidth="1"
                />
                {angle.label && (
                  <text
                    x={view.x(at.x + (Math.cos(mid) * (r + 12)) / view.scale)}
                    y={view.y(at.y + (Math.sin(mid) * (r + 12)) / view.scale)}
                    textAnchor="middle"
                    fontSize="12"
                    fill="var(--zx-secant)"
                    fontFamily="ui-serif, Georgia, serif"
                    fontStyle="italic"
                  >
                    {angle.label}
                  </text>
                )}
              </g>
            );
          })}

          {(spec.rightAngles ?? []).map((angle, index) => {
            const at = points[angle.at];
            const from = points[angle.from];
            const to = points[angle.to];
            if (!at || !from || !to) return null;
            const lenFrom = Math.hypot(from.x - at.x, from.y - at.y) || 1;
            const lenTo = Math.hypot(to.x - at.x, to.y - at.y) || 1;
            const u = { x: (from.x - at.x) / lenFrom, y: (from.y - at.y) / lenFrom };
            const v = { x: (to.x - at.x) / lenTo, y: (to.y - at.y) / lenTo };
            const size = 12 / view.scale;
            const p1 = { x: at.x + u.x * size, y: at.y + u.y * size };
            const p2 = { x: p1.x + v.x * size, y: p1.y + v.y * size };
            const p3 = { x: at.x + v.x * size, y: at.y + v.y * size };
            return (
              <path
                key={`r${index}`}
                d={`M${view.x(p1.x)},${view.y(p1.y)} L${view.x(p2.x)},${view.y(p2.y)} L${view.x(p3.x)},${view.y(p3.y)}`}
                fill="none"
                stroke="var(--zx-secant)"
                strokeWidth="1.4"
              />
            );
          })}

          {Object.entries(points).map(([id, point]) => (
            <g key={id}>
              <circle
                cx={view.x(point.x)}
                cy={view.y(point.y)}
                r={5}
                fill="var(--zx-accent)"
                stroke="var(--zx-panel)"
                strokeWidth="2"
                style={{ cursor: point.fixed ? "default" : "grab" }}
                onPointerDown={(event) => {
                  if (point.fixed) return;
                  dragging.current = id;
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
              />
              <text
                x={view.x(point.x) + 9}
                y={view.y(point.y) - 9}
                fontSize="12.5"
                fill="var(--zx-accent)"
                fontFamily="ui-serif, Georgia, serif"
                fontStyle="italic"
                fontWeight="600"
              >
                {point.label}
              </text>
            </g>
          ))}
        </svg>
      </div>

      {(spec.question || spec.caption) && (
        <div className="border-t border-[var(--zx-line)] px-4 py-2.5">
          {spec.question && <div className="text-[12px] text-[var(--zx-ink-2)]"><MathText text={spec.question} /></div>}
          {spec.caption && <div className="mt-1 text-[11.5px] text-[var(--zx-ink-3)]"><MathText text={spec.caption} /></div>}
        </div>
      )}
    </section>
  );
}
