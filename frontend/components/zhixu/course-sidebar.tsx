"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  RiAddLine,
  RiArchiveLine,
  RiArrowDownSLine,
  RiArrowGoBackLine,
  RiArrowRightSLine,
  RiBookOpenLine,
  RiChat3Line,
  RiCloseLine,
  RiDeleteBinLine,
  RiFolder3Line,
  RiHome5Line,
  RiPencilLine,
  RiPushpinLine,
  RiSettings3Line,
  RiTaskLine,
} from "@remixicon/react";

import { ThemeToggle } from "@/components/application/theme/theme-toggle";
import { Button } from "@/components/base/buttons/button";
import { SearchField } from "@/components/base/search-field/search-field";
import { ConversationMenu, WorkspaceMenu } from "@/components/zhixu/workspace-menu";
import { FREE_COURSE_ID, sortConversations, type AppView, type Conversation, type Workspace, type WorkspaceDialogState } from "@/components/zhixu/workspace";
import { cx } from "@/utils/cx";

interface CourseSidebarProps {
  view: AppView;
  onViewChange: (view: AppView) => void;
  profile?: { name: string; summary: string; onOpen: () => void; onSettings: () => void };
  workspace: Workspace;
  onSelectConversation: (id: string) => void;
  onNewConversation: (courseId?: string) => void;
  onWorkspaceAction: (action: WorkspaceDialogState) => void;
  onTogglePin: (id: string) => void;
  onClose?: () => void;
  connected?: boolean;
  onHome?: () => void;
  settings?: { onOpen: () => void; status: string };
  activeCourse?: string;
  onCourse?: (id: string) => void;
  archivedCourses?: Workspace["courses"];
  onCourseAction?: (kind: "archive-course" | "restore-course" | "purge-course", id: string) => void;
  searchConversations?: (query: string) => Promise<Set<string>>;
}

const TABS = [
  { id: "home", label: "主页", icon: RiHome5Line },
  { id: "chat", label: "对话", icon: RiChat3Line },
  { id: "training", label: "训练", icon: RiTaskLine },
] as const;

/** SSR 期间不能量 DOM，用这个开关延后到客户端。 */
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * 三个 Tab 的滑动指示器。
 *
 * 照 BoardUI 官方 DashboardSidebar 的实现重写（之前自己写的一版有 bug：
 * 文字被裁、thumb 不出现、选中色太淡）。官方几个关键点：
 *
 * - 轨道 rounded-[18px]，thumb 是 h-8 rounded-2xl —— 两者半径要匹配，
 *   用 rounded-full 会让 thumb 变成胶囊、跟轨道对不上；
 * - tab 的宽度用 flex 伸缩（`0 0 var(--tab-open)` / `1 0 0px`），
 *   不是 width。用 width 会让未选中的 tab 塌成 0，文字被裁掉；
 * - 选中态文字用深色（text-primary）而不是强调色 —— 蓝底白字是 nav 行的
 *   做法，tab 的 thumb 是白底，文字用强调色反而看不清；
 * - thumb 的阴影是 Figma 原值：0 3px 4px / 0 1px 0，不是通用投影。
 */
const TAB_OPEN_WIDTH = 82;
const TAB_OPEN_INSET = 8;
const TAB_ICON = 20;
const TAB_GAP = 2;
const TAB_THUMB_SHADOW = "shadow-[0_3px_4px_0_rgb(0_0_0/0.04),0_1px_0_0_rgb(0_0_0/0.05)]";
const TAB_MORPH = "duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none";

function SlidingTabs({
  view,
  onViewChange,
}: {
  view: AppView;
  onViewChange: (view: AppView) => void;
}) {
  const labelNodes = useRef(new Map<string, HTMLSpanElement>());
  const [labelWidths, setLabelWidths] = useState<Record<string, number>>({});

  const measure = useCallback(() => {
    const next: Record<string, number> = {};
    labelNodes.current.forEach((node, key) => {
      // 取实际使用宽度。取偶数：图标和文字在 thumb 里居中，
      // 奇数宽度会让图标落在半像素上。
      const width = parseFloat(getComputedStyle(node).width);
      if (Number.isFinite(width)) next[key] = Math.ceil(width / 2) * 2;
    });
    setLabelWidths((previous) =>
      Object.keys(previous).length === Object.keys(next).length &&
      Object.keys(next).every((key) => previous[key] === next[key])
        ? previous
        : next,
    );
  }, []);

  useIsomorphicLayoutEffect(() => {
    const observer = new ResizeObserver(measure);
    labelNodes.current.forEach((node) => observer.observe(node));
    measure();
    return () => observer.disconnect();
  }, [measure]);

  const activeIndex = TABS.findIndex((tab) => tab.id === view);
  const others = TABS.length - 1;
  const labelWidth = labelWidths[view];
  // 量到宽度之前，tab 保持自然宽度并自己带底色，thumb 量到后接管，避免首帧闪烁
  const measured = labelWidth !== undefined;
  const openWidth = Math.max(TAB_OPEN_WIDTH, TAB_OPEN_INSET * 2 + TAB_ICON + (labelWidth ?? 0));
  // thumb 起点 = 轨道内边距 + 前面每个 tab 的等分宽度
  const thumbStart =
    others > 0
      ? `calc(${TAB_GAP}px + ${activeIndex} * ((100% - ${TAB_GAP * 2}px - var(--tab-open) - ${others * TAB_GAP}px) / ${others} + ${TAB_GAP}px))`
      : `${TAB_GAP}px`;

  return (
    <div
      className="relative w-full rounded-[18px] bg-[var(--zx-panel-2)]"
      style={{ "--tab-open": `${openWidth}px` } as React.CSSProperties}
    >
      {measured && (
        <span
          aria-hidden
          className={cx(
            "pointer-events-none absolute top-0.5 h-8 rounded-2xl bg-[var(--zx-panel)]",
            TAB_THUMB_SHADOW,
            "transition-[inset-inline-start,width]",
            TAB_MORPH,
          )}
          style={{
            insetInlineStart: thumbStart,
            width: others > 0 ? "var(--tab-open)" : `calc(100% - ${TAB_GAP * 2}px)`,
          }}
        />
      )}
      <div
        role="tablist"
        aria-label="主导航"
        aria-orientation="horizontal"
        className="relative flex w-full items-center gap-0.5 p-0.5"
      >
        {TABS.map((tab) => {
          const selected = tab.id === view;
          return (
            <button
              key={tab.id}
              role="tab"
              type="button"
              aria-selected={selected}
              onClick={() => onViewChange(tab.id)}
              className={cx(
                "group flex cursor-pointer items-center justify-center outline-none",
                "transition-[flex-grow,flex-basis,background-color]",
                TAB_MORPH,
                "focus-visible:ring-2 focus-visible:ring-[var(--zx-accent)] focus-visible:ring-inset",
                // 每个 tab 都是 thumb 的尺寸（h-8 + 16px 半径），hover 底色才对得上
                "h-8 rounded-2xl",
                !selected && "hover:bg-[var(--zx-line)]",
                selected && !measured && cx("min-w-[82px] bg-[var(--zx-panel)] px-2", TAB_THUMB_SHADOW),
              )}
              style={{
                flex: selected && others > 0 ? (measured ? "0 0 var(--tab-open)" : "0 0 auto") : "1 0 0px",
              }}
            >
              <tab.icon
                className={cx(
                  "size-5 shrink-0 transition-colors duration-150",
                  selected
                    ? "text-[var(--zx-ink-2)]"
                    : "text-[var(--zx-icon)] group-hover:text-[var(--zx-ink-2)]",
                )}
                aria-hidden
              />
              <span
                ref={(node) => {
                  if (node) labelNodes.current.set(tab.id, node);
                  else labelNodes.current.delete(tab.id);
                }}
                className={cx(
                  "overflow-hidden whitespace-nowrap text-[13px] leading-5",
                  "transition-[max-width,opacity,filter]",
                  TAB_MORPH,
                  // 官方用 text-text-primary（深色），不是强调色
                  selected ? "max-w-[80px] ps-1.5 text-[var(--zx-ink)] opacity-100" : "max-w-0 opacity-0 blur-[3px]",
                )}
              >
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function CourseSidebar({
  view,
  onViewChange,
  profile,
  workspace,
  onSelectConversation,
  onNewConversation,
  onWorkspaceAction,
  onTogglePin,
  onClose,
  connected = false,
  onHome,
  settings,
  activeCourse,
  onCourse,
  archivedCourses,
  onCourseAction,
  searchConversations,
}: CourseSidebarProps) {
  const coursesLabel = useId();
  const freeLabel = useId();
  const [mounted, setMounted] = useState(false);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<{ query: string; ids: Set<string> }>();
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  useEffect(() => setMounted(true), []);

  const sorted = sortConversations(workspace.conversations, true);
  const free = sorted.filter((chat) => chat.courseId === FREE_COURSE_ID);
  const terms = query.trim().toLocaleLowerCase();
  useEffect(() => {
    if (!searchConversations || !terms) return;
    let current = true;
    const timer = window.setTimeout(() => {
      void searchConversations(terms).then((ids) => {
        if (current) setMatches({ query: terms, ids });
      }).catch(() => {});
    }, 220);
    return () => { current = false; window.clearTimeout(timer); };
  }, [searchConversations, terms]);
  const results = terms ? sorted.filter((chat) => {
    const course = workspace.courses.find((item) => item.id === chat.courseId)?.name ?? "自由对话";
    return (matches?.query === terms && matches.ids.has(chat.id))
      || [chat.title, course].some((name) => name.toLocaleLowerCase().includes(terms));
  }) : [];

  function row(chat: Conversation, showCourse = false) {
    const active = view === "chat" && workspace.activeId === chat.id;
    const course = workspace.courses.find((item) => item.id === chat.courseId)?.name;
    const Icon = chat.pinned ? RiPushpinLine : RiChat3Line;
    return (
      <li key={chat.id} className={cx("zx-chat-row group flex min-w-0 items-center gap-1 rounded-lg pe-0.5", active && "zx-chat-row-active")}>
        <button
          type="button"
          onClick={() => onSelectConversation(chat.id)}
          aria-current={active ? "page" : undefined}
          title={chat.title}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-lg py-1.5 ps-2 text-left"
        >
          <Icon aria-hidden className="zx-chat-row-icon size-3.5 shrink-0" />
          <span className="min-w-0">
            <span className="block truncate text-[12.5px]">{chat.title}</span>
            {showCourse && <span className="block truncate text-[11px] text-[var(--zx-ink-3)]">{course ?? "自由对话"}</span>}
          </span>
        </button>
        <ConversationMenu connected={connected} chat={chat} onAction={onWorkspaceAction} onTogglePin={onTogglePin} />
      </li>
    );
  }

  const brand = <>
    <span className="zx-icon-tile size-8" data-tone="accent" aria-hidden>
      <RiBookOpenLine className="size-[17px]" />
    </span>
    <span className="font-serif text-[16px] font-semibold text-[var(--zx-ink)]">CUE</span>
  </>;
  return (
    <aside aria-label="课程与会话" className="zx-workspace-panel flex h-full min-h-0 flex-col bg-[var(--zx-sidebar)]">
      <div className="flex h-[52px] shrink-0 items-center justify-between px-3.5">
        {onHome ? <button type="button" aria-label="返回首页" title="返回首页" className="flex items-center gap-2 rounded-lg hover:bg-[var(--zx-panel-2)]"
          onClick={onHome}>{brand}</button> : <div className="flex items-center gap-2">{brand}</div>}
        <div className="flex items-center gap-1">
          {mounted ? <ThemeToggle appearance="segmented" size="small" /> : <span className="h-7 w-[64px]" aria-hidden />}
          {onClose && <Button variant="ghost" size="xs" iconOnly aria-label="关闭工作区" leadingIcon={RiCloseLine} className="zx-icon-button" onClick={onClose} />}
        </div>
      </div>

      <div className="space-y-3 px-2.5 pb-1">
        {!connected && <SlidingTabs view={view} onViewChange={onViewChange} />}

        <Button
          variant="secondary"
          size="small"
          className="zx-new-chat w-full justify-start"
          leadingIcon={RiAddLine}
          onClick={() => { setQuery(""); onNewConversation(); }}
        >
          新建对话
        </Button>
        <SearchField
          aria-label="搜索对话"
          placeholder="搜索对话"
          clearLabel="清空对话搜索"
          size="small"
          shape="rounded"
          value={query}
          onChange={setQuery}
          fieldClassName="zx-workspace-search"
        />
      </div>

      <div className="mt-2 min-h-0 flex-1 overflow-y-auto px-2.5 pb-4">
        {terms ? (
          <section aria-label="搜索结果">
            <p className="px-2 pb-1.5 text-[11.5px] font-medium text-[var(--zx-ink-3)]" role="status">
              {results.length ? results.length + " 条对话" : "没有匹配的对话"}
            </p>
            <ul className="flex flex-col gap-0.5">{results.map((chat) => row(chat, true))}</ul>
          </section>
        ) : (
          <>
            <section aria-labelledby={coursesLabel}>
              <div className="flex items-center justify-between gap-1 px-2 pb-1">
                <h2 id={coursesLabel} className="text-[11.5px] font-medium text-[var(--zx-ink-3)]">课程</h2>
                <Button
                  variant="ghost"
                  size="xs"
                  iconOnly
                  aria-label="添加课程"
                  title="添加课程"
                  leadingIcon={RiAddLine}
                  className="zx-icon-button"
                  onClick={() => onWorkspaceAction({ kind: "add-course" })}
                />
              </div>
              {workspace.courses.length === 0 && <p className="px-2 pb-2 text-[11.5px] text-[var(--zx-ink-3)]">添加课程来整理对话</p>}
              {workspace.courses.map((course) => {
                const items = sorted.filter((chat) => chat.courseId === course.id);
                const closed = collapsed[course.id];
                const Chevron = closed ? RiArrowRightSLine : RiArrowDownSLine;
                return (
                  <section key={course.id} aria-label={course.name} className="mb-1">
                    <div className="flex items-center gap-0.5 pe-0.5">
                      <button
                        type="button"
                        aria-expanded={!closed}
                        title={course.name}
                        aria-current={activeCourse === course.id ? "true" : undefined}
                        onClick={() => {
                          const switching = onCourse && activeCourse !== course.id;
                          if (switching) onCourse(course.id);
                          setCollapsed((prev) => ({ ...prev, [course.id]: switching ? false : !prev[course.id] }));
                        }}
                        className="zx-chat-row flex min-w-0 flex-1 items-center gap-1.5 rounded-lg p-1.5 text-left"
                      >
                        <Chevron className="size-3.5 shrink-0 text-[var(--zx-icon)]" aria-hidden />
                        <RiFolder3Line className="size-4 shrink-0 text-[var(--zx-accent)]" aria-hidden />
                        <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{course.name}</span>
                        {items.length > 0 && <span className="text-[11px] tabular-nums text-[var(--zx-ink-3)]">{items.length}</span>}
                      </button>
                      <WorkspaceMenu
                        label={course.name + "的课程选项"}
                        actions={[
                          { label: "在此新建对话", icon: RiAddLine, run: () => {
                            setCollapsed((prev) => ({ ...prev, [course.id]: false }));
                            onNewConversation(course.id);
                          } },
                          { label: "重命名课程", icon: RiPencilLine, run: () => onWorkspaceAction({ kind: "rename-course", id: course.id }) },
                          ...(onCourseAction ? [
                            { label: "归档课程", icon: RiArchiveLine, run: () => onCourseAction("archive-course", course.id) },
                            { label: "删除课程", icon: RiDeleteBinLine, danger: true, run: () => onCourseAction("purge-course", course.id) },
                          ] : !connected ? [
                            { label: "删除课程", icon: RiDeleteBinLine, danger: true, run: () => onWorkspaceAction({ kind: "delete-course", id: course.id }) },
                          ] : []),
                        ]}
                      />
                    </div>
                    {/* 折叠动画：用 grid-rows 0fr→1fr 让高度平滑变化，
                        比 display 切换自然得多；inert 防止收起后还能 Tab 进去。 */}
                    <div
                      className={cx(
                        "grid transition-[grid-template-rows] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)]",
                        closed ? "grid-rows-[0fr]" : "grid-rows-[1fr]",
                      )}
                    >
                      <ul
                        inert={closed || undefined}
                        className={cx(
                          "ms-4 flex min-h-0 flex-col gap-0.5 overflow-hidden border-s border-[var(--zx-line)] ps-1.5",
                          "transition-opacity duration-200",
                          closed ? "opacity-0" : "opacity-100",
                        )}
                      >
                        {items.map((chat) => row(chat))}
                      </ul>
                    </div>
                  </section>
                );
              })}
            </section>

            {onCourseAction && !!archivedCourses?.length && <details className="group mt-3">
              <summary className="zx-chat-row flex cursor-pointer list-none items-center gap-1.5 rounded-lg px-2 py-1.5 text-[11.5px] font-medium text-[var(--zx-ink-3)] [&::-webkit-details-marker]:hidden">
                <RiArrowRightSLine aria-hidden className="size-3.5 group-open:rotate-90" />
                已归档课程
              </summary>
              <ul className="ms-4 flex flex-col gap-0.5">
                {archivedCourses.map((course) => <li key={course.id} className="flex items-center gap-1.5">
                  <RiArchiveLine aria-hidden className="size-4 shrink-0 text-[var(--zx-icon)]" />
                  <span className="min-w-0 flex-1 truncate text-[13px]" title={course.name}>{course.name}</span>
                  <WorkspaceMenu label={course.name + "的归档选项"} actions={[
                    { label: "恢复课程", icon: RiArrowGoBackLine, run: () => onCourseAction("restore-course", course.id) },
                    { label: "删除课程", icon: RiDeleteBinLine, danger: true, run: () => onCourseAction("purge-course", course.id) },
                  ]} />
                </li>)}
              </ul>
            </details>}

            <section aria-labelledby={freeLabel} className="mt-3" hidden={connected}>
              <h2 id={freeLabel} className="px-2 pb-1.5 text-[11.5px] font-medium text-[var(--zx-ink-3)]">自由对话</h2>
              {free.length ? (
                <ul className="flex flex-col gap-0.5">{free.map((chat) => row(chat))}</ul>
              ) : (
                <p className="px-2 py-1 text-[11.5px] text-[var(--zx-ink-3)]">暂无自由对话</p>
              )}
            </section>
          </>
        )}
      </div>

      {settings && <div className="border-t border-[var(--zx-line)] px-2.5 py-2">
        <Button variant="ghost" size="small"
          className="w-full justify-start [&>span]:min-w-0 [&>span]:flex-1 [&>span]:justify-between [&>span]:gap-3"
          leadingIcon={RiSettings3Line}
          onClick={settings.onOpen}>
          <span className="shrink-0">AI 设置</span>
          {settings.status && <span className="truncate text-right text-xs font-normal text-[var(--zx-ink-2)]">{settings.status}</span>}
        </Button>
      </div>}
      {profile && <div className="flex items-center gap-2 border-t border-[var(--zx-line)] px-3 py-2.5">
        <button
          type="button"
          onClick={profile.onOpen}
          className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg text-left"
          aria-label="查看学习档案"
        >
          <span className="zx-icon-tile size-8 rounded-full text-[12px] font-medium" data-tone="accent" aria-hidden>
            {profile.name.slice(0, 1) || "学"}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] text-[var(--zx-ink)]">{profile.name}</span>
            <span className="block truncate text-[11px] text-[var(--zx-ink-3)]">{profile.summary}</span>
          </span>
        </button>
        <Button
          variant="ghost"
          size="xs"
          iconOnly
          aria-label="设置"
          className="zx-icon-button"
          leadingIcon={RiSettings3Line}
          onClick={profile.onSettings}
        />
      </div>}
    </aside>
  );
}
