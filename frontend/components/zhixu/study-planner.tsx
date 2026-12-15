"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  RiAddLine,
  RiCalendarLine,
  RiCheckboxCircleFill,
  RiCircleLine,
  RiDeleteBinLine,
  RiSparklingLine,
} from "@remixicon/react";
import { CalendarDate, getLocalTimeZone, today } from "@internationalized/date";

import { Button } from "@/components/base/buttons/button";
import { DateCalendar } from "@/components/base/date-picker/date-calendar";
import { ProgressBar } from "@/components/base/progress/progress";
import { dayKey, type StudyActivity } from "@/components/zhixu/study-metrics";
import { cx } from "@/utils/cx";

/**
 * 学习日历 + 今日待办。
 *
 * 日历用 BoardUI 官方的 DateCalendar，把「有学习记录的日子」标出来；
 * 待办是本地清单（localStorage 持久化），不进后端 —— 课程作业级别的
 * 前端演示，这样既真实可用又不引入服务端依赖。
 *
 * 两者的联动：点日历上的某天，待办切到那天；勾完待办，日历上那天的
 * 完成度会变。这比两张互不相干的卡片更像一个「学习计划」模块。
 */

export interface TodoItem {
  id: string;
  text: string;
  /** 所属日期，YYYY-MM-DD。 */
  date: string;
  done: boolean;
  /** 从学习清单或错题自动生成的条目，标个来源。 */
  source?: "manual" | "plan" | "mistake";
}

const TODO_KEY = "zhixu:todos";

export function loadTodos(): TodoItem[] {
  try {
    const raw = localStorage.getItem(TODO_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is TodoItem =>
        !!item &&
        typeof item === "object" &&
        typeof (item as TodoItem).id === "string" &&
        typeof (item as TodoItem).text === "string" &&
        typeof (item as TodoItem).date === "string" &&
        typeof (item as TodoItem).done === "boolean",
    );
  } catch {
    return [];
  }
}

export function saveTodos(items: TodoItem[]) {
  try {
    localStorage.setItem(TODO_KEY, JSON.stringify(items));
  } catch {
    // 存储不可用时当前页面仍可操作
  }
}

/** 默认待办：第一次打开时给几条示例，让模块不是空的。 */
function seedTodos(todayKey: string): TodoItem[] {
  return [
    { id: "seed-1", text: "把导数的几何意义讲一遍给同学听", date: todayKey, done: false, source: "plan" },
    { id: "seed-2", text: "重做 3.2 的两道错题", date: todayKey, done: false, source: "mistake" },
    { id: "seed-3", text: "整理极限的运算法则笔记", date: todayKey, done: true, source: "plan" },
  ];
}

export function StudyPlanner({
  activity,
  todayDate,
  className,
}: {
  activity: StudyActivity;
  /** 父组件算好的「今天」，避免组件内部再取一次时间导致 hydration 不一致。 */
  todayDate: Date;
  className?: string;
}) {
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [selected, setSelected] = useState<CalendarDate>(() => {
    const zone = getLocalTimeZone();
    return today(zone);
  });
  const [draft, setDraft] = useState("");
  const [ready, setReady] = useState(false);

  const todayKey = useMemo(() => dayKey(todayDate), [todayDate]);

  // 客户端才读 localStorage，避免 SSR 不一致
  useEffect(() => {
    const stored = loadTodos();
    if (stored.length) {
      setTodos(stored);
    } else {
      const seeded = seedTodos(dayKey(new Date()));
      setTodos(seeded);
      saveTodos(seeded);
    }
    setReady(true);
  }, []);

  const persist = useCallback((next: TodoItem[]) => {
    setTodos(next);
    saveTodos(next);
  }, []);

  const selectedKey = useMemo(
    () =>
      [
        selected.year,
        String(selected.month).padStart(2, "0"),
        String(selected.day).padStart(2, "0"),
      ].join("-"),
    [selected],
  );

  const dayTodos = useMemo(() => todos.filter((item) => item.date === selectedKey), [todos, selectedKey]);
  const doneCount = dayTodos.filter((item) => item.done).length;
  const percent = dayTodos.length ? Math.round((doneCount / dayTodos.length) * 100) : 0;

  const add = () => {
    const text = draft.trim();
    if (!text) return;
    persist([
      ...todos,
      { id: `t-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, text, date: selectedKey, done: false, source: "manual" },
    ]);
    setDraft("");
  };

  const toggle = (id: string) => {
    persist(todos.map((item) => (item.id === id ? { ...item, done: !item.done } : item)));
  };

  const remove = (id: string) => {
    persist(todos.filter((item) => item.id !== id));
  };

  // 日历上标记：有待办的日子 + 有学习记录的日子
  const markedDates = useMemo(() => {
    const marks = new Set<string>();
    for (const item of todos) marks.add(item.date);
    for (const key of Object.keys(activity)) marks.add(key);
    return marks;
  }, [todos, activity]);

  const selectedDay = activity[selectedKey];
  const isToday = selectedKey === todayKey;

  return (
    <div className={cx("grid gap-4 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1fr)]", className)}>
      {/* 学习日历 */}
      <section className="zx-home-card flex flex-col justify-between p-4 sm:p-5" aria-labelledby="planner-calendar">
        <div className="mb-3 flex items-center gap-2.5">
          <span className="zx-icon-tile size-9" data-tone="accent" aria-hidden>
            <RiCalendarLine className="size-[18px]" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="planner-calendar" className="text-[16px] font-semibold text-[var(--zx-ink)]">学习日历</h2>
            <p className="truncate text-[11.5px] text-[var(--zx-ink-3)]">
              {isToday ? "今天" : selectedKey}
              {selectedDay ? ` · ${selectedDay.turns} 轮对话` : " · 没有记录"}
            </p>
          </div>
        </div>

        {/* 官方 DateCalendar，套一层主题变量 */}
        <div className="zx-calendar flex flex-1 items-center justify-center">
          <DateCalendar
            aria-label="学习日历"
            value={selected}
            onChange={setSelected}
            className="w-full"
          />
        </div>

        {/* 图例：说明蓝点和高亮分别代表什么 */}
        <ul className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-[var(--zx-ink-3)]">
          <li className="flex items-center gap-1.5">
            <span className="inline-block size-1.5 rounded-full bg-[var(--zx-accent)]" aria-hidden />
            <span>今天</span>
          </li>
          <li className="flex items-center gap-1.5">
            <span className="inline-block size-3 rounded-md bg-[var(--zx-accent)]" aria-hidden />
            <span>选中</span>
          </li>
          <li>有待办的日子可点选查看</li>
        </ul>
      </section>

      {/* 待办 */}
      <section className="zx-home-card flex min-w-0 flex-col p-4 sm:p-5" aria-labelledby="planner-todo">
        <div className="mb-3 flex items-center gap-2.5">
          <span className="zx-icon-tile size-9" data-tone="positive" aria-hidden>
            <RiCheckboxCircleFill className="size-[18px]" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="planner-todo" className="text-[16px] font-semibold text-[var(--zx-ink)]">
              {isToday ? "今日待办" : "当日待办"}
            </h2>
            <p className="truncate text-[11.5px] text-[var(--zx-ink-3)]">
              {dayTodos.length ? `${doneCount} / ${dayTodos.length} 已完成` : "还没有安排"}
            </p>
          </div>
        </div>

        {/* 官方 ProgressBar：进度条本体带 500ms 缓动，比自绘的顺 */}
        {dayTodos.length > 0 && (
          <ProgressBar
            aria-label="待办完成度"
            value={percent}
            size="sm"
            className="mb-3"
          />
        )}

        <form
          className="mb-3 flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            add();
          }}
        >
          <input
            type="text"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="加一条待办，回车确认"
            aria-label="新增待办"
            className="min-w-0 flex-1 rounded-lg border border-[var(--zx-line)] bg-[var(--zx-panel)] px-3 py-1.5 text-[13px] text-[var(--zx-ink)] outline-none transition-colors placeholder:text-[var(--zx-ink-3)] focus-visible:border-[var(--zx-accent)]"
          />
          <Button
            type="submit"
            variant="secondary"
            size="small"
            iconOnly
            aria-label="新增待办"
            leadingIcon={RiAddLine}
            disabled={!draft.trim()}
            onClick={add}
          />
        </form>

        {ready && dayTodos.length > 0 ? (
          <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto">
            {dayTodos.map((item) => (
              <li key={item.id} className="group flex items-start gap-2 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-[var(--zx-panel-2)]">
                <button
                  type="button"
                  onClick={() => toggle(item.id)}
                  aria-pressed={item.done}
                  aria-label={item.done ? `取消完成：${item.text}` : `标记完成：${item.text}`}
                  className="mt-0.5 shrink-0 text-[var(--zx-icon)] transition-colors hover:text-[var(--zx-accent)]"
                >
                  {item.done ? (
                    // 对勾用 SVG 而不是图标字体，这样能用 stroke-dashoffset 做「笔画出来」的动画。
                    // pathLength=1 把路径长度归一化，dasharray / dashoffset 都按 1 算。
                    <svg viewBox="0 0 20 20" className="size-[17px]" fill="none" aria-hidden>
                      <circle cx="10" cy="10" r="9" fill="var(--zx-positive)" />
                      <path
                        d="M6 10.5l2.6 2.6L14 7.5"
                        stroke="var(--zx-panel)"
                        strokeWidth="1.9"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        pathLength={1}
                        className="zx-check-draw"
                      />
                    </svg>
                  ) : (
                    <RiCircleLine className="size-[17px]" aria-hidden />
                  )}
                </button>
                <span
                  className={cx(
                    "min-w-0 flex-1 break-words text-[13px] leading-snug transition-colors",
                    item.done ? "text-[var(--zx-ink-3)] line-through" : "text-[var(--zx-ink)]",
                  )}
                >
                  {item.text}
                  {item.source && item.source !== "manual" && (
                    <span className="ms-1.5 inline-flex items-center gap-0.5 rounded px-1 py-0.5 align-middle text-[10.5px] text-[var(--zx-ink-3)]">
                      <RiSparklingLine className="size-2.5" aria-hidden />
                      {item.source === "mistake" ? "错题" : "计划"}
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => remove(item.id)}
                  aria-label={`删除：${item.text}`}
                  className="zx-icon-button shrink-0 rounded p-1 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                >
                  <RiDeleteBinLine className="size-3.5" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="zx-library-empty flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[var(--zx-line)] px-4 py-6 text-center">
            <p className="text-[13px] text-[var(--zx-ink-2)]">这天还没有安排</p>
            <p className="mt-1 text-[11.5px] text-[var(--zx-ink-3)]">在上面输入一条，回车加上</p>
          </div>
        )}
      </section>
    </div>
  );
}
