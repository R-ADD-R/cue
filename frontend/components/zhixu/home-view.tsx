"use client";

import {
  RiAddLine,
  RiArrowRightSLine,
  RiBookMarkedLine,
  RiBookShelfLine,
  RiCalendarLine,
  RiChat3Line,
  RiFolder3Line,
  RiIdCardLine,
  RiPencilLine,
} from "@remixicon/react";

import { Button } from "@/components/base/buttons/button";
import { Chip } from "@/components/base/badges/chip";
import { LibraryPanel } from "@/components/zhixu/library-panel";
import type { NoteReference } from "@/components/zhixu/local-notes";
import { StudyDashboard } from "@/components/zhixu/study-dashboard";
import { StudyPlanner } from "@/components/zhixu/study-planner";
import type { StudyActivity, StudyProgress } from "@/components/zhixu/study-metrics";
import type { UserProfile } from "@/components/zhixu/profile";
import type { LocalLibrary } from "@/components/zhixu/use-local-library";
import { conversationTime, sortConversations, type Workspace } from "@/components/zhixu/workspace";

const dateFormat = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", weekday: "long" });

export function HomeView({
  profile,
  workspace,
  library,
  today,
  activity,
  example,
  progress,
  onOpenProgress,
  onNewConversation,
  onEditProfile,
  onOpenConversation,
  onOpenPlan,
  onQuote,
}: {
  profile: UserProfile | null;
  workspace: Workspace;
  library: LocalLibrary;
  today?: Date;
  activity: StudyActivity;
  example?: StudyActivity;
  progress?: StudyProgress;
  onOpenProgress?: () => void;
  onNewConversation: () => void;
  onEditProfile: () => void;
  onOpenConversation: (id: string) => void;
  onOpenPlan: () => void;
  onQuote: (reference: NoteReference) => void;
}) {
  const hour = today?.getHours();
  const greeting = hour === undefined ? "你好" : hour < 11 ? "早上好" : hour < 14 ? "中午好" : hour < 18 ? "下午好" : "晚上好";
  const recent = sortConversations(workspace.conversations).slice(0, 4);
  const profileContext = [profile?.education, profile?.grade, profile?.major]
    .filter((value) => value && value !== "未填写").join(" · ");
  const stats = [
    { label: "课程", value: workspace.courses.length, icon: RiFolder3Line, tone: "accent" },
    { label: "对话", value: workspace.conversations.length, icon: RiChat3Line, tone: "accent" },
    { label: "本地资料", value: library.notes.length, icon: RiBookShelfLine, tone: "positive" },
  ];

  return (
    <div className="zx-home mx-auto w-full max-w-[1144px] px-3 pb-8 pt-2 sm:px-6 sm:pt-4 xl:px-8">
      <header className="zx-home-hero rounded-[22px] border border-[var(--zx-line)]">
        <div className="flex flex-wrap items-end justify-between gap-5 px-5 pb-5 pt-6 sm:px-7 sm:pb-6 sm:pt-8">
          <div className="min-w-0">
            {today && (
              <p className="flex items-center gap-1.5 text-[12px] text-[var(--zx-ink-2)]">
                <RiCalendarLine className="size-3.5 text-[var(--zx-accent)]" aria-hidden />
                <time dateTime={today.toLocaleDateString("sv-SE")}>{dateFormat.format(today)}</time>
              </p>
            )}
            <h1 className="mt-2 break-words font-serif text-[28px] font-semibold leading-tight text-[var(--zx-ink)] sm:text-[36px]">
              {greeting}，{profile?.name || "同学"}
            </h1>
            <p className="mt-2 text-[13px] leading-relaxed text-[var(--zx-ink-2)]">
              继续上次的学习，或者带一份笔记来问。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" leadingIcon={RiAddLine} className="zx-send-button px-3" onClick={onNewConversation}>新建对话</Button>
            <Button variant="secondary" leadingIcon={RiBookMarkedLine} className="px-3" onClick={onOpenPlan}>学习计划示例</Button>
          </div>
        </div>

        <dl className="zx-home-metrics grid grid-cols-3 border-t border-[var(--zx-line)]">
          {stats.map(({ label, value, icon: Icon, tone }) => (
            <div key={label} className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 px-3 py-3 sm:px-5 sm:py-4">
              <span className="zx-icon-tile hidden size-8 sm:inline-grid" data-tone={tone} aria-hidden><Icon className="size-[17px]" /></span>
              <div className="flex flex-col gap-0.5">
                <dt className="text-[11px] text-[var(--zx-ink-3)]">{label}</dt>
                <dd className="text-[20px] font-semibold leading-none tabular-nums text-[var(--zx-ink)]">{value}</dd>
              </div>
            </div>
          ))}
        </dl>
      </header>

      {today && (
        <StudyDashboard today={today} activity={activity} example={example} progress={progress} onOpenProgress={onOpenProgress} />
      )}

      {/* 学习计划：日历 + 待办。大纲模块 2 的「阶段性复盘与进度总览」在这里落地 */}
      {today && <StudyPlanner activity={activity} todayDate={today} className="mt-4" />}

      <div className="zx-home-grid mt-4 grid items-start gap-4">
        <LibraryPanel className="zx-home-card p-4 sm:p-5" library={library} onQuote={onQuote} />
        <div className="flex min-w-0 flex-col gap-4">
          <section aria-labelledby="recent-heading" className="zx-home-card p-4 sm:p-5">
            <div className="flex items-center gap-2.5">
              <span className="zx-icon-tile size-9" data-tone="accent" aria-hidden><RiChat3Line className="size-[18px]" /></span>
              <h2 id="recent-heading" className="text-[16px] font-semibold text-[var(--zx-ink)]">最近对话</h2>
            </div>
            {recent.length ? (
              <ul className="mt-3 divide-y divide-[var(--zx-line)]">
                {recent.map((chat) => {
                  const course = workspace.courses.find((item) => item.id === chat.courseId);
                  return (
                    <li key={chat.id} className="py-0.5">
                      <button
                        type="button"
                        className="zx-chat-row flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-2 text-left"
                        onClick={() => onOpenConversation(chat.id)}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-medium text-[var(--zx-ink)]">{chat.title}</span>
                          <span className="mt-0.5 block truncate text-[11.5px] text-[var(--zx-ink-3)]">{course?.name ?? "自由对话"}</span>
                        </span>
                        <span className="shrink-0 text-[11px] text-[var(--zx-ink-3)]">{conversationTime(chat)}</span>
                        <RiArrowRightSLine className="size-4 shrink-0 text-[var(--zx-icon)]" aria-hidden />
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : <p className="mt-3 text-[13px] text-[var(--zx-ink-3)]">新建对话后会在这里显示。</p>}
          </section>

          <section aria-labelledby="profile-heading" className="zx-home-card p-4 sm:p-5">
            <div className="flex items-center gap-2.5">
              <span className="zx-icon-tile size-9" aria-hidden><RiIdCardLine className="size-[18px]" /></span>
              <h2 id="profile-heading" className="min-w-0 flex-1 text-[16px] font-semibold text-[var(--zx-ink)]">学习档案</h2>
              <Button variant="ghost" size="xs" className="zx-icon-button" leadingIcon={RiPencilLine} onClick={onEditProfile}>编辑</Button>
            </div>
            {profile ? (
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                {profileContext && (
                  <span className="me-0.5 break-words text-[12px] text-[var(--zx-ink-2)]">
                    {profileContext}
                  </span>
                )}
                <Chip variant="subtle" color="neutral" className="zx-status-tag" data-tone="accent">{profile.preference}</Chip>
                <Chip variant="subtle" color="neutral" className="zx-status-tag">基础 · {profile.foundation}</Chip>
              </div>
            ) : <p className="mt-3 text-[13px] text-[var(--zx-ink-3)]">可填写讲解偏好和知识基础。</p>}
          </section>
        </div>
      </div>
    </div>
  );
}
