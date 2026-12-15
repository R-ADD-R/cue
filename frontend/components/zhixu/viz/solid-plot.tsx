"use client";

import { useMemo, useRef, useState } from "react";

import { Slider } from "@/components/base/slider/slider";
import { MathText, Tex } from "@/components/zhixu/math";
import { cx } from "@/utils/cx";
import { compileExpr } from "@/components/zhixu/viz/expr";
import type { Solid3dVizSpec } from "@/components/zhixu/viz/spec";

const W = 720;
const H = 460;
const N = 26; // 26×26 四边形，够顺滑又不卡

/** 三维曲面 z = f(x, y)：正交投影 + painter 排序，不用 three.js */
export function SolidPlot({ spec, className }: { spec: Solid3dVizSpec; className?: string }) {
  const [params, setParams] = useState(() =>
    Object.fromEntries(spec.params.map((p) => [p.name, p.value])),
  );
  const [yaw, setYaw] = useState(spec.yaw ?? -0.6);
  const [pitch, setPitch] = useState(spec.pitch ?? 0.9);
  const drag = useRef<{ x: number; y: number } | null>(null);

  // y 是自变量，其余是滑块参数
  const paramNames = useMemo(() => [...spec.params.map((p) => p.name), "y"], [spec.params]);
  const compiled = useMemo(() => compileExpr(spec.expression, paramNames), [spec.expression, paramNames]);

  const [x0, x1] = spec.domain?.x ?? [-3, 3];
  const [y0, y1] = spec.domain?.y ?? [-3, 3];

  const grid = useMemo(() => {
    if (!compiled) return null;
    const zs: number[][] = [];
    let zMin = Infinity;
    let zMax = -Infinity;
    for (let i = 0; i <= N; i++) {
      const row: number[] = [];
      const y = y0 + ((y1 - y0) * i) / N;
      for (let j = 0; j <= N; j++) {
        const x = x0 + ((x1 - x0) * j) / N;
        const z = compiled.fn(x, { ...params, y });
        const value = Number.isFinite(z) ? z : NaN;
        row.push(value);
        if (Number.isFinite(value)) {
          zMin = Math.min(zMin, value);
          zMax = Math.max(zMax, value);
        }
      }
      zs.push(row);
    }
    if (!Number.isFinite(zMin)) return null;
    return { zs, zMin, zMax };
  }, [compiled, params, x0, x1, y0, y1]);

  const projected = useMemo(() => {
    if (!grid) return null;
    const zSpan = Math.max(1e-6, grid.zMax - grid.zMin);
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const cz = (grid.zMin + grid.zMax) / 2;

    // 第一遍：投影到无量纲坐标，统计包围盒
    const raw: { X: number; Y: number; depth: number }[][] = [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    const projectRaw = (x: number, y: number, z: number) => {
      const dx = (x - cx) / ((x1 - x0) / 2);
      const dy = (y - cy) / ((y1 - y0) / 2);
      const dz = (z - cz) / (zSpan / 2 || 1);
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const xr = dx * cosY - dy * sinY;
      const yr = dx * sinY + dy * cosY;
      const X = xr;
      const Y = yr * Math.sin(pitch) - dz * Math.cos(pitch);
      const depth = yr * Math.cos(pitch) + dz * Math.sin(pitch);
      return { X, Y, depth };
    };

    for (let j = 0; j <= N; j++) {
      const row: { X: number; Y: number; depth: number }[] = [];
      const y = y0 + ((y1 - y0) * j) / N;
      for (let i = 0; i <= N; i++) {
        const x = x0 + ((x1 - x0) * i) / N;
        const p = projectRaw(x, y, grid.zs[j][i]);
        if (Number.isFinite(p.X) && Number.isFinite(p.Y)) {
          minX = Math.min(minX, p.X);
          maxX = Math.max(maxX, p.X);
          minY = Math.min(minY, p.Y);
          maxY = Math.max(maxY, p.Y);
        }
        row.push(p);
      }
      raw.push(row);
    }

    if (!Number.isFinite(minX)) return null;

    // 第二遍：等比缩放到卡片内，四周留 36px
    const pad = 36;
    const spanX = Math.max(1e-6, maxX - minX);
    const spanY = Math.max(1e-6, maxY - minY);
    const scale = Math.min((W - pad * 2) / spanX, (H - pad * 2) / spanY);
    const offsetX = (W - spanX * scale) / 2 - minX * scale;
    const offsetY = (H - spanY * scale) / 2 - minY * scale;

    const project = (x: number, y: number, z: number) => {
      const p = projectRaw(x, y, z);
      return { X: offsetX + p.X * scale, Y: offsetY + p.Y * scale, depth: p.depth };
    };

    const quads: { points: string; depth: number; z: number }[] = [];
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const za = grid.zs[i][j];
        const zb = grid.zs[i][j + 1];
        const zc = grid.zs[i + 1][j + 1];
        const zd = grid.zs[i + 1][j];
        if (![za, zb, zc, zd].every(Number.isFinite)) continue;

        const p1 = { X: offsetX + raw[i][j].X * scale, Y: offsetY + raw[i][j].Y * scale, depth: raw[i][j].depth };
        const p2 = { X: offsetX + raw[i][j + 1].X * scale, Y: offsetY + raw[i][j + 1].Y * scale, depth: raw[i][j + 1].depth };
        const p3 = { X: offsetX + raw[i + 1][j + 1].X * scale, Y: offsetY + raw[i + 1][j + 1].Y * scale, depth: raw[i + 1][j + 1].depth };
        const p4 = { X: offsetX + raw[i + 1][j].X * scale, Y: offsetY + raw[i + 1][j].Y * scale, depth: raw[i + 1][j].depth };

        quads.push({
          points: `${p1.X},${p1.Y} ${p2.X},${p2.Y} ${p3.X},${p3.Y} ${p4.X},${p4.Y}`,
          depth: (p1.depth + p2.depth + p3.depth + p4.depth) / 4,
          z: (za + zb + zc + zd) / 4,
        });
      }
    }
    quads.sort((a, b) => a.depth - b.depth);

    return { quads, zMin: grid.zMin, zMax: grid.zMax, project };
  }, [grid, yaw, pitch, x0, x1, y0, y1]);

  if (!compiled || !grid || !projected) {
    return (
      <section className={cx("zx-home-card overflow-hidden", className)}>
        <header className="border-b border-[var(--zx-line)] px-4 py-3">
          <h3 className="text-[13px] font-semibold text-[var(--zx-ink)]">{spec.title}</h3>
        </header>
        <div className="p-4">
          <p className="text-[12px] text-[var(--zx-ink-3)]">三维曲面的表达式没解析出来，先按公式显示：</p>
          <Tex code={spec.expression} display />
        </div>
      </section>
    );
  }

  const zSpan = Math.max(1e-6, projected.zMax - projected.zMin);
  const axes = [
    { from: projected.project(x0, y0, grid.zMin), to: projected.project(x1, y0, grid.zMin), label: "x" },
    { from: projected.project(x0, y0, grid.zMin), to: projected.project(x0, y1, grid.zMin), label: "y" },
    { from: projected.project(x0, y0, grid.zMin), to: projected.project(x0, y0, grid.zMax), label: "z" },
  ];

  return (
    <section aria-label={spec.title} className={cx("zx-home-card min-w-0 overflow-hidden", className)}>
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--zx-line)] px-4 py-3">
        <h3 className="min-w-0 break-words text-[13px] font-semibold text-[var(--zx-ink)]">{spec.title}</h3>
        <span className="text-[11px] text-[var(--zx-ink-3)]">拖动旋转视角</span>
      </header>

      <div className="px-2 pt-2">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full cursor-grab touch-none active:cursor-grabbing"
          role="img"
          aria-label={spec.title}
          onPointerDown={(event) => {
            drag.current = { x: event.clientX, y: event.clientY };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (!drag.current) return;
            const dx = event.clientX - drag.current.x;
            const dy = event.clientY - drag.current.y;
            drag.current = { x: event.clientX, y: event.clientY };
            setYaw((v) => v + dx * 0.01);
            setPitch((v) => Math.max(-1.35, Math.min(1.35, v + dy * 0.008)));
          }}
          onPointerUp={() => {
            drag.current = null;
          }}
          onPointerLeave={() => {
            drag.current = null;
          }}
        >
          {projected.quads.map((quad, index) => {
            const t = (quad.z - projected.zMin) / zSpan;
            return (
              <polygon
                key={index}
                points={quad.points}
                fill="var(--zx-accent)"
                fillOpacity={0.2 + t * 0.55}
                stroke="var(--zx-panel)"
                strokeOpacity="0.35"
                strokeWidth="0.5"
              />
            );
          })}

          {axes.map((axis) => (
            <g key={axis.label}>
              <line
                x1={axis.from.X}
                y1={axis.from.Y}
                x2={axis.to.X}
                y2={axis.to.Y}
                stroke="var(--zx-ink-3)"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
              <text
                x={axis.to.X + 6}
                y={axis.to.Y - 4}
                fontSize="12"
                fill="var(--zx-ink-3)"
                fontFamily="ui-serif, Georgia, serif"
                fontStyle="italic"
              >
                {axis.label}
              </text>
            </g>
          ))}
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
