"use client";

import { RiAlertLine, RiCheckLine } from "@remixicon/react";

import { cx } from "@/utils/cx";

interface GradeCardProps {
  problem: string;
  steps: { label: string; state: "ok" | "bad"; note?: string }[];
  verdict: string;
}

/** 批改卡：不只判对错，把出错的那一步圈出来 */
export function GradeCard({ problem, steps, verdict }: GradeCardProps) {
  const bad = steps.filter((s) => s.state === "bad").length;

  return (
    <section className="overflow-hidden rounded-[var(--zx-radius-card)] border border-[var(--zx-line)] bg-[var(--zx-panel)]">
      <header className="flex items-center justify-between gap-3 border-b border-[var(--zx-line)] px-4 py-2.5">
        <p className="text-[13px] font-medium text-[var(--zx-ink)]">作业批改</p>
        <span
          className={cx(
            "rounded-full px-2 py-0.5 text-[11px]",
            bad === 0
              ? "bg-[var(--zx-accent-soft)] text-[var(--zx-accent)]"
              : "bg-[var(--zx-secant)]/12 text-[var(--zx-secant)]",
          )}
        >
          {bad === 0 ? "全部正确" : `${bad} 处需要改`}
        </span>
      </header>

      <div className="px-4 py-3">
        <p className="text-[12px] text-[var(--zx-ink-3)]">题目</p>
        <p className="mt-0.5 text-[13.5px] leading-relaxed text-[var(--zx-ink)]">{problem}</p>

        <ol className="mt-3 flex flex-col gap-1.5">
          {steps.map((s, i) => (
            <li
              key={s.label}
              className={cx(
                "rounded-xl border px-3 py-2",
                s.state === "bad"
                  ? "border-[var(--zx-secant)]/40 bg-[var(--zx-secant)]/[0.06]"
                  : "border-[var(--zx-line)]",
              )}
            >
              <div className="flex items-center gap-2">
                <span
                  className={cx(
                    "grid size-4 shrink-0 place-items-center rounded-full text-[10px]",
                    s.state === "ok" ? "bg-[var(--zx-accent-soft)] text-[var(--zx-accent)]" : "bg-[var(--zx-secant)]/15 text-[var(--zx-secant)]",
                  )}
                >
                  {s.state === "ok" ? <RiCheckLine className="size-2.5" /> : <RiAlertLine className="size-2.5" />}
                </span>
                <span className="text-[12.5px] text-[var(--zx-ink)]">
                  第 {i + 1} 步 · {s.label}
                </span>
              </div>
              {s.note && (
                <p
                  className={cx(
                    "mt-1 ps-6 text-[12px] leading-relaxed",
                    s.state === "bad" ? "text-[var(--zx-ink-2)]" : "text-[var(--zx-ink-3)]",
                  )}
                >
                  {s.note}
                </p>
              )}
            </li>
          ))}
        </ol>

        <p className="mt-3 rounded-xl bg-[var(--zx-panel-2)] px-3 py-2 text-[12.5px] leading-relaxed text-[var(--zx-ink-2)]">
          {verdict}
        </p>
      </div>
    </section>
  );
}
