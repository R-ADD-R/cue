"use client";

import { daysBefore, dayKey, EMPTY_STUDY_DAY, type StudyActivity } from "@/components/zhixu/study-metrics";

const WEEKS = 16;
const LEVEL_CLASS = [
  "bg-[var(--zx-panel-2)]",
  "bg-[var(--zx-accent)]/23",
  "bg-[var(--zx-accent)]/42",
  "bg-[var(--zx-accent)]/67",
  "bg-[var(--zx-accent)]",
];

export function Heatmap({ activity, today }: { activity: StudyActivity; today: Date }) {
  const offset = (WEEKS - 1) * 7 + (today.getDay() + 6) % 7;
  const cells = Array.from({ length: WEEKS * 7 }, (_, index) => {
    const day = dayKey(daysBefore(today, offset - index));
    const { turns, attempts } = activity[day] ?? EMPTY_STUDY_DAY;
    return { day, count: turns + attempts, future: index > offset };
  });
  const activeDays = cells.filter((cell) => !cell.future && cell.count > 0).length;
  let streak = 0;
  let index = cells[offset].count ? offset : offset - 1;
  for (; index >= 0 && cells[index].count; index--) streak++;

  return (
    <div className="mt-3">
      <p className="flex flex-wrap items-baseline gap-x-2 text-[12px] text-[var(--zx-ink-3)]">
        <strong className="text-[28px] font-semibold leading-none tabular-nums text-[var(--zx-ink)]">{activeDays}</strong>
        <span>天活跃</span>
        <span className="ms-auto tabular-nums">连续 {streak} 天</span>
      </p>
      <div className="mt-3 flex max-w-[332px] gap-2" role="img" aria-label={`近 16 周学习热力图，${activeDays} 天活跃，连续 ${streak} 天`}>
        <div className="flex flex-col justify-between py-px text-[9px] leading-none text-[var(--zx-ink-3)]" aria-hidden>
          <span>一</span><span>四</span><span>日</span>
        </div>
        <div className="grid min-w-0 flex-1 grid-flow-col grid-cols-[repeat(16,minmax(0,1fr))] grid-rows-7 gap-[3px]" aria-hidden>
          {cells.map(({ day, count, future }, index) => (
            <span
              key={day}
              title={future ? undefined : `${day} · ${count} 次提问或练习`}
              className={`zx-cell-pop aspect-square min-w-0 rounded-[3px] ${future ? "" : LEVEL_CLASS[Math.min(count, 4)]}`}
              // 按「列」stagger（每列 7 格），视觉上从左往右铺开。
              // 上限 20 档：112 格如果逐格延迟，最后一格要等 4 秒多，
              // 既拖沓又让浏览器同时持有上百个延迟动画。
              style={{ animationDelay: `${Math.min(20, Math.floor(index / 7)) * 22}ms` }}
            />
          ))}
        </div>
      </div>
      <div className="mt-2 flex items-center justify-between gap-1 text-[10.5px] text-[var(--zx-ink-3)]">
        <span>近 16 周 · 提问和练习</span>
        <span className="inline-flex items-center gap-1" aria-hidden>
          少 {LEVEL_CLASS.map((level) => <span key={level} className={`size-2 rounded-[2px] ${level}`} />)} 多
        </span>
      </div>
    </div>
  );
}
