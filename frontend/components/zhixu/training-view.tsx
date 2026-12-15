"use client";

import {
  RiArrowRightLine,
  RiCalendarCheckLine,
  RiErrorWarningLine,
  RiFocus3Line,
  RiPlayCircleLine,
  RiTimerLine,
} from "@remixicon/react";

import { Button } from "@/components/base/buttons/button";
import { Chip } from "@/components/base/badges/chip";

interface TrainingViewProps {
  onStart: (prompt: string) => void;
  onOpenWrong: () => void;
}

const MODES = [
  {
    id: "wrong",
    icon: RiErrorWarningLine,
    tone: "review",
    title: "错题重练",
    desc: "按遗忘曲线排好的错题，只练不会再错的",
    meta: "12 道待重练 · 约 20 分钟",
    cta: "开始重练",
    prompt: "请出一道切线方程的易错题，让我重练。",
  },
  {
    id: "focus",
    icon: RiFocus3Line,
    tone: "accent",
    title: "专项训练",
    desc: "针对一个知识点连续出题，直到稳定",
    meta: "导数 · 极限 · 线性代数",
    cta: "选一个专项",
    prompt: "我想做「导数的几何意义」的专项训练，从易到难出 5 道。",
  },
  {
    id: "daily",
    icon: RiCalendarCheckLine,
    tone: "positive",
    title: "每日一练",
    desc: "5 道混合题，覆盖最近学过的内容",
    meta: "今天还没做 · 约 10 分钟",
    cta: "开始今日练习",
    prompt: "出今天的每日一练，5 道题，覆盖最近学过的导数内容。",
  },
  {
    id: "mock",
    icon: RiTimerLine,
    tone: "neutral",
    title: "模拟测试",
    desc: "按期末题型组卷，限时完成后再批改",
    meta: "20 题 · 40 分钟",
    cta: "开始模拟",
    prompt: "给我来一套第三章的模拟测试，20 题，先别给答案。",
  },
];

const RECORDS = [
  { title: "切线方程专项", when: "昨天", score: "8 / 10" },
  { title: "左右导数辨析", when: "周一", score: "5 / 6" },
  { title: "第三章阶段测", when: "上周日", score: "17 / 20" },
];

export function TrainingView({ onStart, onOpenWrong }: TrainingViewProps) {
  return (
    <div className="mx-auto w-full max-w-[920px] px-6 py-9">
      <header className="flex items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-[24px] font-semibold tracking-tight text-[var(--zx-ink)]">训练</h1>
          <p className="mt-1 text-[13px] text-[var(--zx-ink-2)]">
            选择一种题型，在对话中开始练习。训练统计与记录为示例。
          </p>
        </div>
        <Button variant="ghost" size="small" className="zx-icon-button" leadingIcon={RiErrorWarningLine} onClick={onOpenWrong}>
          查看错题本
        </Button>
      </header>

      <div className="mt-5 rounded-[var(--zx-radius-card)] border border-[var(--zx-line)] bg-[var(--zx-panel)] p-4">
        <a href="/learning-demo/index.html" className="text-[14px] font-semibold text-[var(--zx-accent)]">
          梯度下降专项练习 →
        </a>
        <p className="mt-1 text-[12.5px] text-[var(--zx-ink-2)]">观察学习率变化，提交作答并查看订正记录。</p>
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {MODES.map((mode) => (
          <section
            key={mode.id}
            className="flex flex-col rounded-[var(--zx-radius-card)] border border-[var(--zx-line)] bg-[var(--zx-panel)] p-4"
          >
            <div className="flex items-start justify-between gap-3">
              <span className="zx-icon-tile size-9" data-tone={mode.tone} aria-hidden>
                <mode.icon className="size-[18px]" />
              </span>
              {mode.id === "wrong" && (
                <Chip variant="subtle" color="neutral" className="zx-status-tag" data-tone="review">
                  12
                </Chip>
              )}
            </div>

            <h2 className="mt-3 font-serif text-[15px] font-semibold text-[var(--zx-ink)]">{mode.title}</h2>
            <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--zx-ink-2)]">{mode.desc}</p>
            <p className="mt-1 text-[11px] text-[var(--zx-ink-3)]">{mode.meta}</p>

            <div className="mt-3.5 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--zx-ink-3)]">
                <RiPlayCircleLine className="size-3.5" aria-hidden />
                在对话里进行
              </span>
              <Button
                variant="secondary"
                size="small"
                trailingIcon={RiArrowRightLine}
                onClick={() => onStart(mode.prompt)}
              >
                {mode.cta}
              </Button>
            </div>
          </section>
        ))}
      </div>

      <section className="mt-5 rounded-[var(--zx-radius-card)] border border-[var(--zx-line)] bg-[var(--zx-panel)] p-4">
        <h2 className="font-serif text-[15px] font-semibold text-[var(--zx-ink)]">最近训练示例</h2>
        <ul className="mt-2 divide-y divide-[var(--zx-line)]">
          {RECORDS.map((r) => (
            <li key={r.title} className="flex items-center justify-between gap-3 py-2.5">
              <span className="min-w-0 flex-1 truncate text-[12.5px] text-[var(--zx-ink-2)]">{r.title}</span>
              <span className="shrink-0 text-[10.5px] text-[var(--zx-ink-3)]">{r.when}</span>
              <span className="w-14 shrink-0 text-right text-[12px] tabular-nums text-[var(--zx-ink)]">
                {r.score}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
