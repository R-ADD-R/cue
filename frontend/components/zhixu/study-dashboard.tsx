"use client";

import { useState } from "react";
import { RiBarChart2Line, RiCalendarCheckLine, RiListCheck2 } from "@remixicon/react";

import { Button } from "@/components/base/buttons/button";
import { Chip } from "@/components/base/badges/chip";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { Heatmap } from "@/components/zhixu/heatmap";
import { StudyProgressBar } from "@/components/zhixu/study-progress";
import { dayKey, EMPTY_STUDY_DAY, formatTokens, type StudyActivity, type StudyProgress } from "@/components/zhixu/study-metrics";
import { UsageChart } from "@/components/zhixu/usage-chart";

interface StudyDashboardProps {
  today: Date;
  activity: StudyActivity;
  example?: StudyActivity;
  progress?: StudyProgress;
  onOpenProgress?: () => void;
}

export function StudyDashboard({ today, activity, example, progress, onOpenProgress }: StudyDashboardProps) {
  const [source, setSource] = useState<"sample" | "current">();
  const showingExample = Boolean(example) && (source ? source === "sample" : Object.keys(activity).length === 0);
  const visible = showingExample && example ? example : activity;
  const { input, output } = visible[dayKey(today)] ?? EMPTY_STUDY_DAY;

  return (
    <section className="mt-5" aria-labelledby="home-study-metrics">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 px-0.5">
        <h2 id="home-study-metrics" className="text-[16px] font-semibold text-[var(--zx-ink)]">学习总览</h2>
        {example ? (
          <SegmentedControl
            aria-label="统计数据来源"
            selectedKeys={[showingExample ? "sample" : "current"]}
            onSelectionChange={(keys) => setSource(keys.has("sample") ? "sample" : "current")}
            className="zx-segmented"
          >
            <SegmentedControlItem id="current" className="zx-segment px-2.5 py-0.5">本页记录</SegmentedControlItem>
            <SegmentedControlItem id="sample" className="zx-segment px-2.5 py-0.5">示例</SegmentedControlItem>
          </SegmentedControl>
        ) : <span className="text-[11.5px] text-[var(--zx-ink-3)]">本页记录</span>}
      </div>

      <div className="zx-study-grid grid gap-3">
        <section className="zx-home-card min-w-0 p-4">
          <h3 className="flex items-center gap-2 text-[13px] font-semibold text-[var(--zx-ink)]">
            <span className="zx-icon-tile size-7" data-tone="positive" aria-hidden><RiCalendarCheckLine className="size-4" /></span>
            学习热力图
          </h3>
          <Heatmap activity={visible} today={today} />
        </section>

        <section className="zx-home-card min-w-0 p-4">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 className="flex items-center gap-2 text-[13px] font-semibold text-[var(--zx-ink)]">
              <span className="zx-icon-tile size-7" data-tone="accent" aria-hidden><RiBarChart2Line className="size-4" /></span>
              每日 Token 用量
            </h3>
            <span className="text-[10.5px] text-[var(--zx-ink-3)]">近 7 天</span>
          </div>
          <p className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[12px] text-[var(--zx-ink-3)]">
            <strong className="text-[28px] font-semibold leading-none tabular-nums text-[var(--zx-ink)]">{formatTokens(input + output)}</strong>
            今日 Token
          </p>
          <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] tabular-nums text-[var(--zx-ink-3)]">
            <span>输入 {formatTokens(input)}</span><span>输出 {formatTokens(output)}</span>
          </p>
          <UsageChart activity={visible} today={today} />
          {!showingExample && <p className="mt-1 text-[10.5px] text-[var(--zx-ink-3)]">仅计服务回传</p>}
        </section>

        <section className="zx-home-card zx-study-grid-progress min-w-0 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-[13px] font-semibold text-[var(--zx-ink)]">
              <span className="zx-icon-tile size-7" data-tone="accent" aria-hidden><RiListCheck2 className="size-4" /></span>
              学习进度
            </h3>
            {progress?.sample && <Chip className="zx-status-tag" variant="subtle" color="neutral" data-tone="accent">示例</Chip>}
          </div>
          {progress ? (
            <div className="mt-3 flex flex-col gap-3">
              <p className="break-words text-[13px] font-medium text-[var(--zx-ink)]">{progress.title}</p>
              <StudyProgressBar progress={progress} />
              {onOpenProgress && <Button variant="secondary" size="xs" onClick={onOpenProgress} className="self-start">打开学习清单</Button>}
            </div>
          ) : (
            <p className="mt-3 text-[12px] leading-relaxed text-[var(--zx-ink-3)]">在对话里生成学习清单，勾选后即可查看进度。</p>
          )}
        </section>
      </div>
    </section>
  );
}
