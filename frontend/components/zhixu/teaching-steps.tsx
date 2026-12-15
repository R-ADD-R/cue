"use client";

import { RiCheckLine, RiLockLine } from "@remixicon/react";

import { Slider } from "@/components/base/slider/slider";
import { cx } from "@/utils/cx";

const STEPS = [
  { title: "取两个点", desc: "在曲线上取 P(x₀, x₀²) 与 Q(x₀ + Δx, (x₀ + Δx)²)", state: "done" },
  { title: "让 Δx 变小", desc: "让 Q 向 P 靠近，观察割线方向如何变化", state: "active" },
  { title: "取极限", desc: "令 Δx → 0，割线稳定到的位置就是切线", state: "locked" },
] as const;

/** 教学步骤卡：把一次推导拆成可停、可交互的三步 */
export function TeachingSteps({
  dx,
  onDxChange,
}: {
  dx: number;
  onDxChange: (v: number) => void;
}) {
  return (
    <section className="rounded-[var(--zx-radius-card)] border border-[var(--zx-line)] bg-[var(--zx-panel)] p-5">
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <div>
          <p className="text-[11px] font-medium tracking-wide text-[var(--zx-ink-3)]">教学路径</p>
          <h3 className="mt-0.5 font-serif text-[15.5px] font-semibold text-[var(--zx-ink)]">
            把「切线斜率」拆成三步
          </h3>
        </div>
        <span className="text-[12px] tabular-nums text-[var(--zx-ink-3)]">2 / 3</span>
      </div>

      <ol className="flex flex-col">
        {STEPS.map((step, index) => {
          const done = step.state === "done";
          const active = step.state === "active";
          return (
            <li key={step.title} className="flex gap-3">
              {/* 左侧竖线 + 状态点 */}
              <div className="flex w-4 flex-col items-center">
                <span
                  className={cx(
                    "mt-1 grid size-5 shrink-0 place-items-center rounded-full border text-[10px]",
                    done && "border-transparent bg-[var(--zx-accent)] text-[var(--zx-on-accent)]",
                    active && "border-[var(--zx-accent)] bg-[var(--zx-accent-soft)] text-[var(--zx-accent)]",
                    step.state === "locked" && "border-[var(--zx-line-strong)] text-[var(--zx-ink-3)]",
                  )}
                >
                  {done ? (
                    <RiCheckLine className="size-3" />
                  ) : active ? (
                    <span className="size-1.5 rounded-full bg-[var(--zx-accent)]" />
                  ) : (
                    <RiLockLine className="size-2.5" />
                  )}
                </span>
                {index < STEPS.length - 1 && (
                  <span className="my-1 w-px flex-1 bg-[var(--zx-line)]" />
                )}
              </div>

              {/* 内容 */}
              <div
                className={cx(
                  "min-w-0 flex-1 pb-4",
                  index === STEPS.length - 1 && "pb-0",
                )}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h4
                    className={cx(
                      "text-[14px] font-medium",
                      active ? "text-[var(--zx-ink)]" : "text-[var(--zx-ink-2)]",
                      step.state === "locked" && "text-[var(--zx-ink-3)]",
                    )}
                  >
                    {step.title}
                  </h4>
                  <span
                    className={cx(
                      "rounded-full px-1.5 py-px text-[10.5px]",
                      done && "bg-[var(--zx-accent-soft)] text-[var(--zx-accent)]",
                      active && "bg-[var(--zx-accent)] text-[var(--zx-on-accent)]",
                      step.state === "locked" && "bg-[var(--zx-panel-2)] text-[var(--zx-ink-3)]",
                    )}
                  >
                    {done ? "已完成" : active ? "进行中" : "未解锁"}
                  </span>
                </div>
                <p className="mt-1 text-[13px] leading-relaxed text-[var(--zx-ink-2)]">{step.desc}</p>

                {active && (
                  <div className="mt-3 rounded-xl bg-[var(--zx-panel-2)] p-3">
                    <div className="mb-1.5 flex items-baseline justify-between">
                      <span className="text-[12px] text-[var(--zx-ink-2)]">拖动看看 Q 怎么靠近 P</span>
                      <span className="text-[12px] font-medium tabular-nums text-[var(--zx-ink)]">
                        Δx = {dx.toFixed(2)}
                      </span>
                    </div>
                    <Slider
                      aria-label="Δx 的大小"
                      value={dx}
                      onChange={(v) => onDxChange(v as number)}
                      minValue={0.02}
                      maxValue={2}
                      step={0.01}
                      showTooltip={false}
                    />
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
