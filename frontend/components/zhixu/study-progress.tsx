"use client";

import { Checkbox } from "@/components/base/checkbox/checkbox";
import { ProgressBar } from "@/components/base/progress/progress";
import type { StudyProgress } from "@/components/zhixu/study-metrics";

export function StudyProgressBar({ progress }: { progress: StudyProgress }) {
  const done = progress.completed.length;
  const total = progress.steps.length;
  const percent = Math.round(done / total * 100);

  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 break-words text-[12px] text-[var(--zx-ink-2)]">已完成 {done} / {total} 项</p>
        <span className="shrink-0 text-[24px] font-semibold leading-none tabular-nums text-[var(--zx-accent)]">{percent}<span className="ms-0.5 text-[13px]">%</span></span>
      </div>
      <ProgressBar
        aria-label={`${progress.title}的学习进度`}
        aria-valuetext={`已完成 ${done} 项，共 ${total} 项`}
        maxValue={total}
        value={done}
        className="zx-progress mt-2.5"
      />
    </div>
  );
}

export function StudyChecklist({ progress, onChange }: { progress: StudyProgress; onChange: (index: number, selected: boolean) => void }) {
  return (
    <ul className="zx-progress mt-3 grid gap-0.5">
      {progress.steps.map((step, index) => (
        <li key={index} className="rounded-lg px-1.5 py-1 hover:bg-[var(--zx-panel-2)]">
          <Checkbox
            size="sm"
            isSelected={progress.completed.includes(index)}
            onChange={(selected) => onChange(index, selected)}
            className="w-full min-w-0 items-start"
          >
            <span className="break-words text-[12.5px] font-normal leading-relaxed text-[var(--zx-ink-2)]">{step}</span>
          </Checkbox>
        </li>
      ))}
    </ul>
  );
}
