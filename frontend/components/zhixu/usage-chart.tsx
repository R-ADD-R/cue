"use client";

import { useId } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import {
  compactTokens, daysBefore, dayKey, EMPTY_STUDY_DAY, formatTokens, type StudyActivity,
} from "@/components/zhixu/study-metrics";

export function UsageChart({ activity, today, compact = false }: { activity: StudyActivity; today: Date; compact?: boolean }) {
  const gradient = useId();
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = daysBefore(today, 6 - index);
    const { input, output } = activity[dayKey(date)] ?? EMPTY_STUDY_DAY;
    return { day: `${date.getMonth() + 1}/${date.getDate()}`, input, output, total: input + output };
  });

  return (
    // zx-chart-reveal：折线从左往右画出。clip-path 是 paint-only 属性，
    // 动画期间不触发 layout，也不影响 Recharts 自己的测量。
    <div className={`zx-usage-chart zx-chart-reveal mt-3 w-full min-w-0 ${compact ? "h-24" : "h-28"}`}>
      <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height: compact ? 96 : 112 }}>
        <AreaChart data={days} margin={{ top: 10, right: 12, bottom: 0, left: compact ? 10 : 0 }} accessibilityLayer>
          <defs>
            <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--zx-accent)" stopOpacity={0.23} />
              <stop offset="100%" stopColor="var(--zx-accent)" stopOpacity={0.025} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--zx-line)" strokeDasharray="4 4" />
          <XAxis dataKey="day" interval={compact ? "preserveStartEnd" : 0} tick={{ fontSize: 10, fill: "var(--zx-ink-3)" }} axisLine={false} tickLine={false} tickMargin={6} height={21} />
          <YAxis hide={compact} width={32} tickCount={3} domain={[0, Math.max(10, ...days.map((day) => day.total))]} tickFormatter={compactTokens} tick={{ fontSize: 10, fill: "var(--zx-ink-3)" }} axisLine={false} tickLine={false} allowDecimals={false} />
          <Tooltip
            cursor={{ stroke: "var(--zx-line-strong)", strokeDasharray: "3 3" }}
            content={({ active, payload }) => {
              const day = payload?.[0]?.payload as (typeof days)[number] | undefined;
              if (!active || !day) return null;
              return (
                <div className="zx-home-card px-3 py-2 text-[11.5px] tabular-nums text-[var(--zx-ink-2)]">
                  <p className="font-semibold text-[var(--zx-ink)]">{day.day} · {formatTokens(day.total)} Token</p>
                  <p className="mt-0.5">输入 {formatTokens(day.input)} / 输出 {formatTokens(day.output)}</p>
                </div>
              );
            }}
          />
          <Area name="每日 Token" type="monotone" dataKey="total" fill={`url(#${gradient})`} stroke="var(--zx-accent)" strokeWidth={2} isAnimationActive={false}
            dot={{ r: 2.5, fill: "var(--zx-panel)", stroke: "var(--zx-accent)", strokeWidth: 1.5 }}
            activeDot={{ r: 4, fill: "var(--zx-accent)", stroke: "var(--zx-panel)", strokeWidth: 2 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
