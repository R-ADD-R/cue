"use client";

import { RiArrowRightLine, RiCalendarLine, RiCheckLine, RiTimeLine } from "@remixicon/react";

import { Button } from "@/components/base/buttons/button";
import { Chip } from "@/components/base/badges/chip";
import { Drawer } from "@/components/base/drawer/drawer";
import { ProgressBar } from "@/components/base/progress/progress";
import { cx } from "@/utils/cx";

interface PlanDrawerProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}

const CHAPTERS = [
  { id: "3.1", title: "3.1 导数的概念", minutes: 40, state: "done", mastery: 81 },
  { id: "3.2", title: "3.2 导数的几何意义", minutes: 45, state: "active", mastery: 62 },
  { id: "3.3", title: "3.3 导数的运算法则", minutes: 50, state: "todo" },
  { id: "3.4", title: "3.4 复合函数求导", minutes: 60, state: "todo" },
  { id: "3.5", title: "3.5 高阶导数与小结", minutes: 40, state: "todo" },
];

const REVIEWS = [
  { title: "2.4 极限的运算法则", when: "今天", reason: "3 天前学过，正确率 74%" },
  { title: "3.1 导数的概念", when: "明天", reason: "上次错在「左导数 ≠ 右导数」" },
];

export function PlanDrawer({ isOpen, onOpenChange }: PlanDrawerProps) {
  return (
    <Drawer
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      placement="end"
      size="md"
      aria-label="学习计划"
      className="rounded-2xl border border-[var(--zx-line)] bg-[var(--zx-panel)] shadow-[0_24px_60px_-24px_rgba(20,20,19,0.35)]"
    >
      <div className="flex h-full flex-col">
        <header className="flex items-start justify-between gap-3 border-b border-[var(--zx-line)] px-5 py-4">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--zx-ink)]">学习计划示例</h2>
            <p className="mt-0.5 text-[12px] text-[var(--zx-ink-3)]">高等数学 · 第三章 导数</p>
          </div>
          <button
            type="button"
            aria-label="关闭"
            onClick={() => onOpenChange(false)}
            className="grid size-7 place-items-center rounded-lg text-[var(--zx-ink-3)] hover:bg-[var(--zx-panel-2)] hover:text-[var(--zx-ink)]"
          >
            ×
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          <div className="rounded-xl border border-[var(--zx-line)] bg-[var(--zx-panel-2)]/50 p-3.5">
            <div className="flex items-baseline justify-between">
              <p className="text-[12.5px] text-[var(--zx-ink-2)]">本周进度</p>
              <p className="text-[12.5px] tabular-nums text-[var(--zx-ink)]">4 / 6 节</p>
            </div>
            <ProgressBar value={4} maxValue={6} aria-label="示例计划的本周进度" className="zx-progress mt-2" />
            <p className="mt-2 text-[11.5px] text-[var(--zx-ink-3)]">
              按每天 45 分钟算，预计 <span className="text-[var(--zx-ink-2)]">周四</span> 学完本章。
            </p>
          </div>

          <p className="mt-5 text-[11px] font-medium tracking-wide text-[var(--zx-ink-3)]">章节安排</p>
          <ol className="mt-2 flex flex-col gap-1">
            {CHAPTERS.map((c) => (
              <li
                key={c.id}
                className={cx(
                  "flex items-center gap-2.5 rounded-lg px-2 py-2",
                  c.state === "active" && "bg-[var(--zx-accent-soft)]",
                )}
              >
                <span
                  className={cx(
                    "grid size-5 shrink-0 place-items-center rounded-full border text-[10px]",
                    c.state === "done" && "border-transparent bg-[var(--zx-accent)] text-[var(--zx-on-accent)]",
                    c.state === "active" && "border-[var(--zx-accent)] text-[var(--zx-accent)]",
                    c.state === "todo" && "border-[var(--zx-line-strong)] text-[var(--zx-ink-3)]",
                  )}
                >
                  {c.state === "done" ? <RiCheckLine className="size-3" /> : c.id.slice(-1)}
                </span>
                <span
                  className={cx(
                    "min-w-0 flex-1 truncate text-[13px]",
                    c.state === "active" ? "font-medium text-[var(--zx-accent)]" : "text-[var(--zx-ink-2)]",
                  )}
                >
                  {c.title}
                </span>
                {c.state === "active" && <Chip variant="subtle" color="blue">{c.mastery}%</Chip>}
                <span className="inline-flex shrink-0 items-center gap-1 text-[11px] tabular-nums text-[var(--zx-ink-3)]">
                  <RiTimeLine className="size-3" aria-hidden />
                  {c.minutes}′
                </span>
              </li>
            ))}
          </ol>

          <p className="mt-5 text-[11px] font-medium tracking-wide text-[var(--zx-ink-3)]">复习队列</p>
          <ul className="mt-2 flex flex-col gap-2">
            {REVIEWS.map((r) => (
              <li key={r.title} className="rounded-xl border border-[var(--zx-line)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13px] text-[var(--zx-ink)]">{r.title}</p>
                  <Chip variant="subtle" color="yellow">
                    {r.when}
                  </Chip>
                </div>
                <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--zx-ink-3)]">{r.reason}</p>
              </li>
            ))}
          </ul>
        </div>

        <footer className="border-t border-[var(--zx-line)] p-3">
          <Button variant="primary" size="small" className="w-full justify-between" trailingIcon={RiArrowRightLine}>
            <span className="inline-flex items-center gap-2">
              <RiCalendarLine className="size-4" aria-hidden />
              按这个计划继续
            </span>
          </Button>
        </footer>
      </div>
    </Drawer>
  );
}
