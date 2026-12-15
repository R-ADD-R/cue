"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { RiPauseLine, RiPlayLine, RiRestartLine } from "@remixicon/react";

import { Slider } from "@/components/base/slider/slider";
import { MathText, Tex } from "@/components/zhixu/math";
import { cx } from "@/utils/cx";
import { compileExpr } from "@/components/zhixu/viz/expr";
import type { WaveVizSpec } from "@/components/zhixu/viz/spec";

const W = 720;
const H = 280;
const PAD = { l: 44, r: 22, t: 22, b: 34 };

/** 波形图：把表达式当时间轴上的信号，播放时整条曲线向左流动 */
export function WavePlot({ spec, className }: { spec: WaveVizSpec; className?: string }) {
  const [params, setParams] = useState(() =>
    Object.fromEntries(spec.params.map((p) => [p.name, p.value])),
  );
  const [playing, setPlaying] = useState(spec.animate !== false);
  const [phase, setPhase] = useState(0);

  const paramNames = useMemo(() => spec.params.map((p) => p.name), [spec.params]);
  const compiled = useMemo(() => compileExpr(spec.expression, paramNames), [spec.expression, paramNames]);

  const [x0, x1] = spec.domain?.x ?? [0, Math.PI * 4];
  const span = x1 - x0;
  const speed = span / 6; // 6 秒走完一个屏

  const frame = useRef<number | null>(null);
  const last = useRef(0);

  useEffect(() => {
    if (!playing) return;
    function tick(now: number) {
      const dt = Math.min(64, now - last.current);
      last.current = now;
      setPhase((p) => (p + (dt / 1000) * speed) % span);
      frame.current = requestAnimationFrame(tick);
    }
    frame.current = requestAnimationFrame((t) => {
      last.current = t;
      tick(t);
    });
    return () => {
      if (frame.current) cancelAnimationFrame(frame.current);
    };
  }, [playing, speed, span]);

  const points = useMemo(() => {
    if (!compiled) return [];
    const result: { x: number; y: number }[] = [];
    const n = 360;
    for (let i = 0; i <= n; i++) {
      const x = x0 + (span * i) / n;
      const y = compiled.fn(x + phase, params);
      if (Number.isFinite(y)) result.push({ x, y });
    }
    return result;
  }, [compiled, params, x0, span, phase]);

  const yMax = useMemo(() => {
    const peak = points.reduce((m, p) => Math.max(m, Math.abs(p.y)), 0.001);
    return peak * 1.18;
  }, [points]);

  const mapX = (x: number) => PAD.l + ((x - x0) / span) * (W - PAD.l - PAD.r);
  const mapY = (y: number) => H - PAD.b - ((y + yMax) / (2 * yMax)) * (H - PAD.t - PAD.b);

  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${mapX(p.x).toFixed(2)},${mapY(p.y).toFixed(2)}`).join(" ");
  const ticks = Array.from({ length: 5 }, (_, i) => x0 + (span * i) / 4);
  const tickLabel = (x: number) => {
    if (Math.abs(x) < 1e-9) return "0";
    const k = x / Math.PI;
    return `${Number(k.toFixed(2))}π`;
  };

  if (!compiled) {
    return (
      <section className={cx("zx-home-card overflow-hidden", className)}>
        <header className="border-b border-[var(--zx-line)] px-4 py-3">
          <h3 className="text-[13px] font-semibold text-[var(--zx-ink)]">{spec.title}</h3>
        </header>
        <div className="p-4">
          <p className="text-[12px] text-[var(--zx-ink-3)]">这个波形表达式没解析出来，先按公式显示：</p>
          <Tex code={spec.expression} display />
        </div>
      </section>
    );
  }

  return (
    <section aria-label={spec.title} className={cx("zx-home-card min-w-0 overflow-hidden", className)}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--zx-line)] px-4 py-3">
        <h3 className="min-w-0 break-words text-[13px] font-semibold text-[var(--zx-ink)]">{spec.title}</h3>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            aria-label={playing ? "暂停" : "播放"}
            title={playing ? "暂停" : "播放"}
            className="zx-icon-button rounded-md px-1.5 py-1"
          >
            {playing ? <RiPauseLine className="size-4" aria-hidden /> : <RiPlayLine className="size-4" aria-hidden />}
          </button>
          <button
            type="button"
            onClick={() => {
              setPhase(0);
              setPlaying(false);
            }}
            aria-label="回到起点"
            title="回到起点"
            className="zx-icon-button rounded-md px-1.5 py-1"
          >
            <RiRestartLine className="size-4" aria-hidden />
          </button>
        </div>
      </header>

      <div className="px-2 pt-2">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={spec.title}>
          <g stroke="var(--zx-line)" strokeWidth="1">
            {ticks.map((x, i) => (
              <line key={i} x1={mapX(x)} y1={PAD.t} x2={mapX(x)} y2={H - PAD.b} />
            ))}
            {[-0.5, 0, 0.5].map((t) => (
              <line key={t} x1={PAD.l} y1={mapY(yMax * t)} x2={W - PAD.r} y2={mapY(yMax * t)} />
            ))}
          </g>
          <g stroke="var(--zx-line-strong)" strokeWidth="1.2">
            <line x1={PAD.l} y1={mapY(0)} x2={W - PAD.r} y2={mapY(0)} />
          </g>
          <path d={path} fill="none" stroke="var(--zx-curve)" strokeWidth="2.2" strokeLinejoin="round" />
          <g fontSize="11" fill="var(--zx-ink-3)" fontFamily="ui-serif, Georgia, serif" fontStyle="italic">
            {ticks.map((x, i) => (
              <text key={i} x={mapX(x)} y={H - PAD.b + 16} textAnchor="middle">
                {tickLabel(x)}
              </text>
            ))}
            <text x={PAD.l - 8} y={mapY(yMax) + 4} textAnchor="end">
              {yMax.toFixed(1)}
            </text>
            <text x={PAD.l - 8} y={mapY(-yMax) + 4} textAnchor="end">
              {(-yMax).toFixed(1)}
            </text>
          </g>
        </svg>
      </div>

      {spec.params.length > 0 && (
        <div className="grid gap-2 border-t border-[var(--zx-line)] px-4 py-3 sm:grid-cols-2">
          {spec.params.map((param) => (
            <label key={param.name} className="flex items-center gap-2">
              <span className="w-24 shrink-0 truncate text-[11.5px] text-[var(--zx-ink-2)]">{param.label}</span>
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
              <span className="w-11 shrink-0 text-right text-[11.5px] tabular-nums text-[var(--zx-ink)]">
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
