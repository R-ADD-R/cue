"use client";

import { useId, type ReactNode } from "react";
import {
  RiBarChart2Line, RiBookShelfLine, RiCloseLine, RiDashboard3Line, RiListCheck2, RiStackLine,
} from "@remixicon/react";

import { Accordion, AccordionItem } from "@/components/base/accordion/accordion";
import { Chip } from "@/components/base/badges/chip";
import { Button } from "@/components/base/buttons/button";
import { Meter } from "@/components/base/meter/meter";
import { Heatmap } from "@/components/zhixu/heatmap";
import {
  compactTokens, dayKey, EMPTY_STUDY_DAY, formatTokens, REFERENCE_CONTEXT_WINDOW,
  type ContextUsage, type StudyActivity, type StudyProgress,
} from "@/components/zhixu/study-metrics";
import { StudyChecklist, StudyProgressBar } from "@/components/zhixu/study-progress";
import { UsageChart } from "@/components/zhixu/usage-chart";

interface StatusRailProps {
  title: string;
  course: string;
  context?: ContextUsage;
  sampleContext?: boolean;
  hasAsked: boolean;
  contextPending: boolean;
  activity: StudyActivity;
  sampleActivity: boolean;
  today: Date | undefined;
  progress?: StudyProgress;
  onStepToggle: (index: number, selected: boolean) => void;
  onOpenLibrary: () => void;
  onClose?: () => void;
  noteCount: number;
}

function SectionTitle({ icon: Icon, children }: { icon: typeof RiBarChart2Line; children: ReactNode }) {
  return (
    <h3 className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--zx-ink)]">
      <Icon className="size-4 shrink-0 text-[var(--zx-icon)]" aria-hidden />
      {children}
    </h3>
  );
}

function ContextMeter({ context, sample }: { context: ContextUsage; sample?: boolean }) {
  const { usage, estimate } = context;
  const windowSize = estimate?.window ?? REFERENCE_CONTEXT_WINDOW;
  const estimatedInput = estimate ? estimate.system + estimate.history + estimate.reference : 0;
  const input = usage?.input ?? estimatedInput;
  const parts = estimate && [
    { label: "系统提示", value: estimate.system },
    { label: "对话", value: estimate.history },
    { label: "引用", value: estimate.reference },
  ];

  return (
    <>
      <div className="mt-2 flex items-baseline justify-between gap-2 tabular-nums">
        <span className="text-[13px] font-medium text-[var(--zx-ink)]">{formatTokens(input)} <span className="text-[11px] font-normal text-[var(--zx-ink-3)]">/ {compactTokens(windowSize)} Token</span></span>
        <span className="text-end text-[11px] text-[var(--zx-ink-3)]">{sample ? "示例" : usage ? "上轮输入" : "上轮输入估算"}</span>
      </div>
      <Meter
        aria-label="上下文占用"
        aria-valuetext={`${input} / ${windowSize} Token`}
        maxValue={windowSize}
        value={Math.min(input, windowSize)}
        tone={input / windowSize >= 0.8 ? "warning" : "accent"}
        variant="dashes"
        size="sm"
        className="zx-progress mt-2"
      />
      {parts && (
        <dl className="mt-2 grid grid-cols-3 gap-1.5 text-[11px] tabular-nums text-[var(--zx-ink-3)]">
          {parts.map(({ label, value }) => (
            <div key={label} className="rounded-lg bg-[var(--zx-panel-2)] px-2 py-1.5">
              <dt>{label}</dt>
              <dd className="font-medium text-[var(--zx-ink-2)]">{formatTokens(value)}</dd>
            </div>
          ))}
        </dl>
      )}
      {(!estimate?.window || (parts && !sample)) && (
        <p className="mt-2 text-[10.5px] leading-relaxed text-[var(--zx-ink-3)]">
          {!estimate?.window && "按 128k 参考窗口计算。"}{parts && !sample && "各部分为估算。"}
        </p>
      )}
    </>
  );
}

export function StatusRail({ title, course, context, sampleContext, hasAsked, contextPending, activity, sampleActivity, today, progress, onStepToggle, onOpenLibrary, onClose, noteCount }: StatusRailProps) {
  const heading = useId();
  const day = (today && activity[dayKey(today)]) || EMPTY_STUDY_DAY;
  const section = "min-w-0 border-t border-[var(--zx-line)] pt-3.5";

  return (
    <aside aria-labelledby={heading} className="zx-status-rail zx-workspace-panel flex h-full min-h-0 flex-col bg-[var(--zx-panel)]">
      <header className="flex shrink-0 items-center gap-2.5 px-4 py-3">
        <span className="zx-icon-tile size-9" data-tone="accent" aria-hidden><RiDashboard3Line className="size-[18px]" /></span>
        <div className="min-w-0 flex-1">
          <h2 id={heading} className="text-[14px] font-semibold text-[var(--zx-ink)]">学习状态</h2>
          <p className="mt-0.5 truncate text-[11.5px] text-[var(--zx-ink-3)]" title={`${course} · ${title}`}>{course} · {title}</p>
        </div>
        {onClose && <Button variant="ghost" size="xs" iconOnly aria-label="关闭学习状态" leadingIcon={RiCloseLine} onClick={onClose} className="zx-icon-button" />}
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto overscroll-contain px-4 pb-4">
        <section className="zx-rail-progress min-w-0 rounded-[var(--zx-radius-card)] border p-3">
          <div className="flex items-center justify-between gap-2">
            <SectionTitle icon={RiListCheck2}>学习进度</SectionTitle>
            {progress?.sample && <Chip className="zx-status-tag" variant="subtle" color="neutral" data-tone="accent">示例</Chip>}
          </div>
          {progress ? (
            <>
              <p className="mt-2 break-words text-[13px] font-medium text-[var(--zx-ink)]">{progress.title}</p>
              <div className="mt-2"><StudyProgressBar progress={progress} /></div>
              <Accordion className="zx-rail-checklist mt-2" variant="divided">
                <AccordionItem title="查看学习清单" headingLevel={4}>
                  <StudyChecklist progress={progress} onChange={onStepToggle} />
                </AccordionItem>
              </Accordion>
            </>
          ) : <p className="mt-2 text-[12px] leading-relaxed text-[var(--zx-ink-3)]">让CUE把学习目标拆成清单，勾选后就能在这里查看进度。</p>}
        </section>

        <section className={section}>
          <SectionTitle icon={RiStackLine}>上下文占用</SectionTitle>
          {context ? <ContextMeter context={context} sample={sampleContext} /> : (
            <p className="mt-2 text-[12px] leading-relaxed text-[var(--zx-ink-3)]">
              {contextPending ? "等待本轮用量…" : hasAsked ? "最近一轮暂无上下文数据。" : "发送消息后查看模型收到的输入量。"}
            </p>
          )}
        </section>

        {today && (
          <>
            <section className={section}>
              <div className="flex items-center justify-between gap-2">
                <SectionTitle icon={RiBarChart2Line}>每日 Token 用量</SectionTitle>
                <span className="text-[11px] text-[var(--zx-ink-3)]">{sampleActivity ? "示例" : "近 7 天 · 本页"}</span>
              </div>
              <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] tabular-nums text-[var(--zx-ink-3)]">
                <div className="flex gap-1"><dt>今日输入</dt><dd className="font-semibold text-[var(--zx-ink)]">{formatTokens(day.input)}</dd></div>
                <div className="flex gap-1"><dt>今日输出</dt><dd className="font-semibold text-[var(--zx-ink)]">{formatTokens(day.output)}</dd></div>
              </dl>
              <UsageChart activity={activity} today={today} compact />
              {!sampleActivity && <p className="text-[10.5px] text-[var(--zx-ink-3)]">仅计服务回传{day.turns > day.reported ? `，今日 ${day.turns - day.reported} 轮暂无用量` : ""}</p>}
            </section>

            <section className={section}>
              <div className="flex items-center justify-between gap-2">
                <SectionTitle icon={RiDashboard3Line}>学习热力图</SectionTitle>
                {sampleActivity && <span className="text-[11px] text-[var(--zx-ink-3)]">示例</span>}
              </div>
              <Heatmap activity={activity} today={today} />
            </section>
          </>
        )}

        <section className={`flex flex-wrap items-center justify-between gap-2 ${section}`}>
          <SectionTitle icon={RiBookShelfLine}>本地资料<span className="font-normal text-[var(--zx-ink-3)]">{noteCount} 份</span></SectionTitle>
          <Button variant="secondary" size="xs" onClick={onOpenLibrary}>查看资料</Button>
        </section>
      </div>
    </aside>
  );
}
