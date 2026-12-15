"use client";

import { useId, useMemo } from "react";

import { MathText } from "@/components/zhixu/math";
import { cx } from "@/utils/cx";
import type { ChartVizSpec } from "@/components/zhixu/viz/spec";

const W = 720;
const H = 300;
const PAD = { l: 48, r: 20, t: 30, b: 44 };

const TONE: Record<string, string> = {
  accent: "var(--zx-accent)",
  positive: "var(--zx-positive)",
  review: "var(--zx-secant)",
  muted: "var(--zx-tangent)",
};

/** 折线 / 柱状 / 散点：数据由模型直接给，不需要表达式 */
export function ChartPlot({ spec, className }: { spec: ChartVizSpec; className?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const count = Math.max(...spec.series.map((s) => s.values.length));

  const { min, max, step } = useMemo(() => {
    const all = spec.series.flatMap((s) => s.values);
    const lo = Math.min(0, ...all);
    const hi = Math.max(0, ...all);
    const rawSpan = hi - lo || 1;
    const rough = rawSpan / 4;
    const magnitude = 10 ** Math.floor(Math.log10(rough));
    const norm = rough / magnitude;
    const nice = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * magnitude;
    return {
      min: Math.floor(lo / nice) * nice,
      max: Math.ceil(hi / nice) * nice,
      step: nice,
    };
  }, [spec.series]);

  const span = max - min;
  const mapX = (i: number) => PAD.l + (count === 1 ? 0 : (i / (count - 1)) * (W - PAD.l - PAD.r));
  const mapY = (v: number) => H - PAD.b - ((v - min) / span) * (H - PAD.t - PAD.b);

  const yTicks = Array.from({ length: Math.round(span / step) + 1 }, (_, i) => min + step * i);
  const xLabel = (i: number) => spec.xLabels?.[i] ?? String(i + 1);
  const labelStep = Math.max(1, Math.ceil(count / 10));

  const barWidth = Math.max(3, Math.min(18, (W - PAD.l - PAD.r) / Math.max(1, count) / (spec.series.length + 0.6)));

  return (
    <section aria-label={spec.title} className={cx("zx-home-card min-w-0 overflow-hidden", className)}>
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--zx-line)] px-4 py-3">
        <h3 className="min-w-0 break-words text-[13px] font-semibold text-[var(--zx-ink)]">{spec.title}</h3>
        <div className="flex flex-wrap items-center gap-3">
          {spec.series.map((s, i) => (
            <span key={i} className="inline-flex items-center gap-1 text-[10.5px] text-[var(--zx-ink-3)]">
              <i className="size-2 rounded-[2px]" style={{ background: TONE[s.tone ?? (i === 0 ? "accent" : "muted")] }} />
              {s.label}
            </span>
          ))}
        </div>
      </header>

      <div className="px-2 pt-2">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={spec.title}>
          <defs>
            <linearGradient id={`fill-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--zx-accent)" stopOpacity="0.18" />
              <stop offset="100%" stopColor="var(--zx-accent)" stopOpacity="0" />
            </linearGradient>
          </defs>

          <g stroke="var(--zx-line)" strokeWidth="1">
            {yTicks.map((v, i) => (
              <line key={i} x1={PAD.l} y1={mapY(v)} x2={W - PAD.r} y2={mapY(v)} />
            ))}
            {Array.from({ length: count }, (_, i) => i)
              .filter((i) => i % labelStep === 0)
              .map((i) => (
                <line key={`x${i}`} x1={mapX(i)} y1={PAD.t} x2={mapX(i)} y2={H - PAD.b} />
              ))}
          </g>

          <g stroke="var(--zx-line-strong)" strokeWidth="1.2">
            <line x1={PAD.l} y1={H - PAD.b} x2={W - PAD.r} y2={H - PAD.b} />
            <line x1={PAD.l} y1={PAD.t} x2={PAD.l} y2={H - PAD.b} />
          </g>

          {/* 柱状 */}
          {spec.chart === "bar" &&
            Array.from({ length: count }, (_, i) => i).map((i) => (
              <g key={i}>
                {spec.series.map((s, si) => {
                  const value = s.values[i];
                  if (value == null) return null;
                  const zero = mapY(0);
                  const y = mapY(value);
                  const x = mapX(i) - (spec.series.length * barWidth) / 2 + si * barWidth + 1;
                  return (
                    <rect
                      key={si}
                      x={x}
                      y={Math.min(y, zero)}
                      width={barWidth - 2}
                      height={Math.max(1, Math.abs(zero - y))}
                      rx={2}
                      fill={TONE[s.tone ?? (si === 0 ? "accent" : "muted")]}
                      opacity={si === 0 ? 0.9 : 0.55}
                    />
                  );
                })}
              </g>
            ))}

          {/* 折线 / 散点 */}
          {spec.chart !== "bar" &&
            spec.series.map((s, si) => {
              const color = TONE[s.tone ?? (si === 0 ? "accent" : "muted")];
              const points = s.values.map((v, i) => ({ x: mapX(i), y: mapY(v), v }));
              const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ");

              return (
                <g key={si}>
                  {spec.chart === "line" && si === 0 && (
                    <path
                      d={`${path} L${mapX(s.values.length - 1)},${mapY(min)} L${mapX(0)},${mapY(min)} Z`}
                      fill={`url(#fill-${uid})`}
                    />
                  )}
                  {spec.chart === "line" && (
                    <path d={path} fill="none" stroke={color} strokeWidth={si === 0 ? 2.2 : 1.8} strokeLinejoin="round" />
                  )}
                  {spec.chart === "scatter" &&
                    points.map((p, i) => (
                      <circle key={i} cx={p.x} cy={p.y} r={si === 0 ? 3.4 : 2.8} fill={color} opacity={si === 0 ? 0.9 : 0.55} />
                    ))}
                  {spec.chart === "line" &&
                    si === 0 &&
                    points.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={2.2} fill={color} />)}
                </g>
              );
            })}

          <g fontSize="11" fill="var(--zx-ink-3)" fontFamily="ui-serif, Georgia, serif" fontStyle="italic">
            {yTicks.map((v, i) => (
              <text key={i} x={PAD.l - 8} y={mapY(v) + 4} textAnchor="end">
                {Math.abs(v) >= 100 || Number.isInteger(v) ? Math.round(v) : v.toFixed(1)}
              </text>
            ))}
            {Array.from({ length: count }, (_, i) => i)
              .filter((i) => i % labelStep === 0)
              .map((i) => (
                <text key={`l${i}`} x={mapX(i)} y={H - PAD.b + 16} textAnchor="middle">
                  {xLabel(i)}
                </text>
              ))}
            {spec.yLabel && (
              <text x={PAD.l} y={14} textAnchor="start" fontSize="10.5" fontStyle="normal">
                {spec.yLabel}
              </text>
            )}
          </g>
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
