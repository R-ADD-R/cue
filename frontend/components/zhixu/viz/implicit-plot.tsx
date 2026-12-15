"use client";

import { useMemo, useState } from "react";

import { Slider } from "@/components/base/slider/slider";
import { MathText, Tex } from "@/components/zhixu/math";
import { cx } from "@/utils/cx";
import { compileExpr } from "@/components/zhixu/viz/expr";
import type { ImplicitVizSpec } from "@/components/zhixu/viz/spec";

const W = 640;
const H = 460;
const PAD = 28;

interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** 隐式曲线 F(x, y) = 0：网格采样 + marching squares 提取等值线 */
export function ImplicitPlot({ spec, className }: { spec: ImplicitVizSpec; className?: string }) {
  const [params, setParams] = useState(() =>
    Object.fromEntries(spec.params.map((p) => [p.name, p.value])),
  );

  const paramNames = useMemo(() => [...spec.params.map((p) => p.name), "y"], [spec.params]);

  const compiled = useMemo(() => {
    let expression = spec.expression.trim();
    // 允许 x^2/a^2 + y^2/b^2 = 1 这种写法：等号两边相减
    const eq = expression.indexOf("=");
    if (eq >= 0 && expression[eq + 1] !== "=" && expression[eq - 1] !== "=") {
      expression = `(${expression.slice(0, eq)})-(${expression.slice(eq + 1)})`;
    }
    return compileExpr(expression.replace(/^\s*F\s*\([^)]*\)\s*=\s*/i, ""), paramNames);
  }, [spec.expression, paramNames]);

  const [x0, x1] = spec.domain?.x ?? [-5, 5];
  const [y0, y1] = spec.domain?.y ?? [-5, 5];
  const n = spec.grid ?? 96;

  const { segments, mapped } = useMemo(() => {
    if (!compiled) return { segments: [] as Segment[], mapped: null };

    const values: number[][] = [];
    for (let j = 0; j <= n; j++) {
      const y = y0 + ((y1 - y0) * j) / n;
      const row: number[] = [];
      for (let i = 0; i <= n; i++) {
        const x = x0 + ((x1 - x0) * i) / n;
        const value = compiled.fn(x, { ...params, y });
        row.push(Number.isFinite(value) ? value : NaN);
      }
      values.push(row);
    }

    const xspan = x1 - x0;
    const yspan = y1 - y0;
    const scale = Math.min((W - PAD * 2) / xspan, (H - PAD * 2) / yspan);
    const offsetX = (W - xspan * scale) / 2;
    const offsetY = (H - yspan * scale) / 2;
    const px = (x: number) => offsetX + (x - x0) * scale;
    const py = (y: number) => H - offsetY - (y - y0) * scale;

    const out: Segment[] = [];
    const t = (a: number, b: number) => a / (a - b);

    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const gx0 = x0 + (xspan * i) / n;
        const gx1 = x0 + (xspan * (i + 1)) / n;
        const gy0 = y0 + (yspan * j) / n;
        const gy1 = y0 + (yspan * (j + 1)) / n;

        const f00 = values[j][i];
        const f10 = values[j][i + 1];
        const f11 = values[j + 1][i + 1];
        const f01 = values[j + 1][i];
        if ([f00, f10, f11, f01].some((v) => !Number.isFinite(v))) continue;

        const pts: { x: number; y: number }[] = [];
        if (f00 * f10 < 0) pts.push({ x: gx0 + (gx1 - gx0) * t(f00, f10), y: gy0 });
        if (f10 * f11 < 0) pts.push({ x: gx1, y: gy0 + (gy1 - gy0) * t(f10, f11) });
        if (f11 * f01 < 0) pts.push({ x: gx0 + (gx1 - gx0) * t(f01, f11), y: gy1 });
        if (f00 * f01 < 0) pts.push({ x: gx0, y: gy0 + (gy1 - gy0) * t(f00, f01) });

        if (pts.length === 2) {
          out.push({ x1: px(pts[0].x), y1: py(pts[0].y), x2: px(pts[1].x), y2: py(pts[1].y) });
        } else if (pts.length === 4) {
          out.push({ x1: px(pts[0].x), y1: py(pts[0].y), x2: px(pts[1].x), y2: py(pts[1].y) });
          out.push({ x1: px(pts[2].x), y1: py(pts[2].y), x2: px(pts[3].x), y2: py(pts[3].y) });
        }
      }
    }

    return { segments: out, mapped: { px, py, scale, offsetX, offsetY } };
  }, [compiled, params, x0, x1, y0, y1, n]);

  const ticks = useMemo(() => {
    const lo = Math.min(x0, y0);
    const hi = Math.max(x1, y1);
    const step = hi - lo > 12 ? 4 : hi - lo > 6 ? 2 : 1;
    const out: number[] = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(Number(v.toFixed(6)));
    return out;
  }, [x0, x1, y0, y1]);
  const path = segments
    .map((s) => `M${s.x1.toFixed(1)},${s.y1.toFixed(1)}L${s.x2.toFixed(1)},${s.y2.toFixed(1)}`)
    .join("");

  if (!compiled) {
    return (
      <section className={cx("zx-home-card overflow-hidden", className)}>
        <header className="border-b border-[var(--zx-line)] px-4 py-3">
          <h3 className="text-[13px] font-semibold text-[var(--zx-ink)]">{spec.title}</h3>
        </header>
        <div className="p-4">
          <p className="text-[12px] text-[var(--zx-ink-3)]">隐式表达式没解析出来，先按公式显示：</p>
          <Tex code={spec.expression} display />
        </div>
      </section>
    );
  }

  return (
    <section aria-label={spec.title} className={cx("zx-home-card min-w-0 overflow-hidden", className)}>
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--zx-line)] px-4 py-3">
        <h3 className="min-w-0 break-words text-[13px] font-semibold text-[var(--zx-ink)]">{spec.title}</h3>
        <span className="text-[11px] text-[var(--zx-ink-3)]">隐式曲线 · F = 0</span>
      </header>

      <div className="px-2 pt-2">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={spec.title}>
          <defs>
            <clipPath id="implicit-clip">
              <rect x={PAD} y={PAD} width={W - PAD * 2} height={H - PAD * 2} rx="8" />
            </clipPath>
          </defs>

          {mapped && (
            <g stroke="var(--zx-line)" strokeWidth="1" clipPath="url(#implicit-clip)">
              {ticks.map((v) => (
                <g key={v}>
                  <line x1={mapped.px(v)} y1={PAD} x2={mapped.px(v)} y2={H - PAD} />
                  <line x1={PAD} y1={mapped.py(v)} x2={W - PAD} y2={mapped.py(v)} />
                </g>
              ))}
            </g>
          )}

          {mapped && (
            <g stroke="var(--zx-line-strong)" strokeWidth="1.2">
              <line x1={PAD} y1={mapped.py(0)} x2={W - PAD} y2={mapped.py(0)} />
              <line x1={mapped.px(0)} y1={PAD} x2={mapped.px(0)} y2={H - PAD} />
            </g>
          )}

          <path
            d={path}
            fill="none"
            stroke="var(--zx-curve)"
            strokeWidth="1.8"
            strokeLinecap="round"
            clipPath="url(#implicit-clip)"
          />

          {mapped && (
            <g fontSize="10.5" fill="var(--zx-ink-3)" fontFamily="ui-serif, Georgia, serif" fontStyle="italic">
              {ticks.map((v) => (
                <text key={`tx${v}`} x={mapped.px(v)} y={mapped.py(0) + 14} textAnchor="middle">
                  {v}
                </text>
              ))}
              {ticks.map((v) => (
                <text key={`ty${v}`} x={mapped.px(0) - 6} y={mapped.py(v) + 3} textAnchor="end">
                  {v}
                </text>
              ))}
            </g>
          )}
        </svg>
        {segments.length === 0 && (
          <p className="px-3 pb-2 text-[12px] text-[var(--zx-ink-3)]">
            这个范围内没有找到 F = 0 的曲线，试试调整参数或范围。
          </p>
        )}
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
