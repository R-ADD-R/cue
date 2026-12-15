"use client";

import { useMemo, useState } from "react";

import { Slider } from "@/components/base/slider/slider";
import { MathText, Tex } from "@/components/zhixu/math";
import { cx } from "@/utils/cx";
import { compileExpr } from "@/components/zhixu/viz/expr";
import type { PolarVizSpec } from "@/components/zhixu/viz/spec";

const W = 640;
const H = 460;
const PAD = 30;

/** 极坐标曲线：r = f(θ)，表达式里的 x 代表 θ（弧度） */
export function PolarPlot({ spec, className }: { spec: PolarVizSpec; className?: string }) {
  const [params, setParams] = useState(() =>
    Object.fromEntries(spec.params.map((p) => [p.name, p.value])),
  );

  const paramNames = useMemo(() => spec.params.map((p) => p.name), [spec.params]);
  const compiled = useMemo(() => {
    const expression = spec.expression.replace(/^\s*r\s*=\s*/i, "");
    return compileExpr(expression, paramNames);
  }, [spec.expression, paramNames]);

  const [t0, t1] = spec.theta ?? [0, Math.PI * 2];

  const points = useMemo(() => {
    if (!compiled) return [];
    const out: { x: number; y: number }[] = [];
    const n = 900;
    for (let i = 0; i <= n; i++) {
      const t = t0 + ((t1 - t0) * i) / n;
      const r = compiled.fn(t, params);
      if (!Number.isFinite(r)) continue;
      out.push({ x: r * Math.cos(t), y: r * Math.sin(t) });
    }
    return out;
  }, [compiled, params, t0, t1]);

  const bounds = useMemo(() => {
    const peak = points.reduce((m, p) => Math.max(m, Math.abs(p.x), Math.abs(p.y)), 0.5);
    return peak * 1.15;
  }, [points]);

  const scale = (Math.min(W, H) - PAD * 2) / (bounds * 2);
  const mapX = (x: number) => W / 2 + x * scale;
  const mapY = (y: number) => H / 2 - y * scale;

  const path = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${mapX(p.x).toFixed(2)},${mapY(p.y).toFixed(2)}`)
    .join(" ");

  const ticks = [-bounds, -bounds / 2, 0, bounds / 2, bounds];

  if (!compiled) {
    return (
      <section className={cx("zx-home-card overflow-hidden", className)}>
        <header className="border-b border-[var(--zx-line)] px-4 py-3">
          <h3 className="text-[13px] font-semibold text-[var(--zx-ink)]">{spec.title}</h3>
        </header>
        <div className="p-4">
          <p className="text-[12px] text-[var(--zx-ink-3)]">极坐标表达式没解析出来，先按公式显示：</p>
          <Tex code={spec.expression} display />
        </div>
      </section>
    );
  }

  return (
    <section aria-label={spec.title} className={cx("zx-home-card min-w-0 overflow-hidden", className)}>
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--zx-line)] px-4 py-3">
        <h3 className="min-w-0 break-words text-[13px] font-semibold text-[var(--zx-ink)]">{spec.title}</h3>
        <span className="text-[11px] text-[var(--zx-ink-3)]">极坐标 · r(θ)</span>
      </header>

      <div className="px-2 pt-2">
        <svg viewBox={`0 0 ${W} ${H}`} className="mx-auto h-auto w-full max-w-[560px]" role="img" aria-label={spec.title}>
          <g stroke="var(--zx-line)" strokeWidth="1">
            {ticks.map((v, i) => (
              <g key={i}>
                <line x1={mapX(v)} y1={PAD} x2={mapX(v)} y2={H - PAD} />
                <line x1={PAD} y1={mapY(v)} x2={W - PAD} y2={mapY(v)} />
              </g>
            ))}
          </g>
          <g stroke="var(--zx-line-strong)" strokeWidth="1.2">
            <line x1={PAD} y1={mapY(0)} x2={W - PAD} y2={mapY(0)} />
            <line x1={mapX(0)} y1={PAD} x2={mapX(0)} y2={H - PAD} />
          </g>
          <path d={path} fill="none" stroke="var(--zx-curve)" strokeWidth="2.1" strokeLinejoin="round" />
          <g fontSize="10.5" fill="var(--zx-ink-3)" fontFamily="ui-serif, Georgia, serif" fontStyle="italic">
            {ticks.slice(1, -1).map((v, i) => (
              <text key={i} x={mapX(v)} y={mapY(0) + 14} textAnchor="middle">
                {Number(v.toFixed(1))}
              </text>
            ))}
            <text x={W - PAD + 4} y={mapY(0) - 6}>x</text>
            <text x={mapX(0) + 6} y={PAD + 4}>y</text>
          </g>
        </svg>
      </div>

      {spec.params.length > 0 && (
        <div className="grid gap-2 border-t border-[var(--zx-line)] px-4 py-3 sm:grid-cols-2">
          {spec.params.map((param) => (
            <label key={param.name} className="flex items-center gap-2">
              <span className="w-20 shrink-0 truncate text-[11.5px] text-[var(--zx-ink-2)]">{param.label}</span>
              <Slider
                aria-label={param.label}
                value={params[param.name]}
                onChange={(value) => setParams((prev) => ({ ...prev, [param.name]: value as number }))}
                minValue={param.min}
                maxValue={param.max}
                step={param.step}
                showTooltip={false}
                className="flex-1"
              />
              <span className="w-10 shrink-0 text-right text-[11.5px] tabular-nums text-[var(--zx-ink)]">
                {params[param.name].toFixed(2)}
              </span>
            </label>
          ))}
        </div>
      )}

      {(spec.question || spec.caption) && (
        <div className="border-t border-[var(--zx-line)] px-4 py-2.5">
          {spec.question && <div className="text-[12px] text-[var(--zx-ink-2)]"><MathText text={spec.question} /></div>}
          {spec.caption && <div className="mt-1 text-[11.5px] text-[var(--zx-ink-3)]"><MathText text={spec.caption} /></div>}
        </div>
      )}
    </section>
  );
}
