"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  RiCheckLine,
  RiArrowDownSLine,
  RiFileCopyLine,
  RiFileTextLine,
  RiSave3Line,
} from "@remixicon/react";

import { AgentThinking } from "@/components/application/agent-thinking/agent-thinking";
import { Button } from "@/components/base/buttons/button";
import { SkeletonText } from "@/components/base/skeleton/skeleton";
import { cx } from "@/utils/cx";
import { DiagramCard } from "@/components/zhixu/diagram-card";
import { GradeCard } from "@/components/zhixu/grade-card";
import { MathText, Tex } from "@/components/zhixu/math";
import { QuizCard } from "@/components/zhixu/quiz-card";
import { StudyCard } from "@/components/zhixu/study-card";
import { studyCardText } from "@/components/zhixu/study-card-format";
import type { UserProfile } from "@/components/zhixu/profile";
import { UserMdCard } from "@/components/zhixu/user-md-card";
import { TeachingSteps } from "@/components/zhixu/teaching-steps";
import type { Block, Message } from "@/components/zhixu/types";

interface ThreadProps {
  messages: Message[];
  dx: number;
  onDxChange: (v: number) => void;
  onChoose?: (value: string) => void;
  onEditProfile?: () => void;
  profile?: UserProfile | null;
  onCollect?: (id: string, text: string) => void;
  collectedIds?: string[];
  progressChecks?: Record<string, readonly number[]>;
  onStudyCheck?: (id: string, index: number, selected: boolean) => void;
  onPracticeAttempt?: () => void;
  renderAssistantExtra?: (messageId: string) => ReactNode;
}

/** 折叠的思考块：默认收起，显示耗时；展开看推理 */
function ThinkingBlock({ block, live }: { block: Extract<Block, { kind: "thinking" }>; live?: boolean }) {
  const [open, setOpen] = useState(false);
  const seconds = (block.ms / 1000).toFixed(1);

  return (
    <div className="mb-3 overflow-hidden rounded-xl border border-[var(--zx-line)] bg-[var(--zx-panel-2)]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-[12.5px] text-[var(--zx-ink-2)]"
      >
        <RiCheckLine className="size-3.5 text-[var(--zx-ink-3)]" aria-hidden />
        <span>{live ? "正在思考…" : `已思考 ${seconds} 秒`}</span>
        <span className="text-[var(--zx-ink-3)]">· {open ? "收起推理" : "展开看推理"}</span>
        <RiArrowDownSLine
          className={cx("ms-auto size-4 text-[var(--zx-ink-3)] transition-transform", open && "rotate-180")}
          aria-hidden
        />
      </button>
      {open && (
        <div className="border-t border-[var(--zx-line)] px-3 py-2.5 text-[13px] leading-relaxed whitespace-pre-line text-[var(--zx-ink-2)]">
          {block.body}
        </div>
      )}
    </div>
  );
}

function Sources({ items }: { items: { label: string; book: string; page: number }[] }) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-1.5">
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--zx-line)] px-2.5 py-1 text-[12px] text-[var(--zx-ink-2)] transition-colors hover:border-[var(--zx-line-strong)] hover:text-[var(--zx-ink)]"
        >
          <span className="text-[var(--zx-ink-3)]">{item.label}</span>
          {item.book} · P{item.page}
        </button>
      ))}
      <Button variant="ghost" size="xs" className="ms-1">
        换种讲法
      </Button>
    </div>
  );
}

function ActionBar({
  text,
  collected,
  onCollect,
}: {
  text: string;
  collected?: boolean;
  onCollect?: () => void;
}) {
  const [copyStatus, setCopyStatus] = useState("");
  return (
    <div className="zx-thread-actions mt-3 flex items-center gap-1 text-[var(--zx-ink-3)] transition-opacity group-hover:opacity-100 focus-within:opacity-100">
      <Button
        variant="ghost"
        size="xs"
        iconOnly
        className="zx-icon-button"
        aria-label="复制回复"
        title="复制回复"
        leadingIcon={copyStatus === "已复制" ? RiCheckLine : RiFileCopyLine}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setCopyStatus("已复制");
          } catch {
            setCopyStatus("复制失败，请选中文字复制");
          }
        }}
      />
      {onCollect && (
        <Button
          variant="ghost"
          size="xs"
          className="zx-icon-button"
          leadingIcon={collected ? RiCheckLine : RiSave3Line}
          disabled={collected}
          onClick={onCollect}
        >
          {collected ? "已收录" : "收录到知识库"}
        </Button>
      )}
      <span className="text-[11px]" role="status">{copyStatus}</span>
    </div>
  );
}

export function Thread({ messages, dx, onDxChange, onChoose, onEditProfile, profile, onCollect, collectedIds, progressChecks, onStudyCheck, onPracticeAttempt, renderAssistantExtra }: ThreadProps) {
  /**
   * 只给「新出现」的消息播入场动画。
   *
   * 记录已渲染过的 id：首次挂载时把当前所有 id 记为「已见」，
   * 之后新来的消息才加动画 class。这样切换会话时整段历史不会重播一遍
   * （那既难看又浪费 —— 几十条消息同时跑动画会掉帧）。
   */
  const seen = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (seen.current === null) {
      // 首次挂载：现有消息都算历史
      seen.current = new Set(messages.map((message) => message.id));
      return;
    }
    const next = new Set<string>();
    for (const message of messages) {
      if (!seen.current.has(message.id)) {
        next.add(message.id);
        seen.current.add(message.id);
      }
    }
    setFresh(next);
  }, [messages]);

  return (
    <div className="flex flex-col">
      {messages.map((message) => {
        const isFresh = fresh.has(message.id);
        if (message.role === "user") {
          const text = message.blocks[0]?.kind === "text" ? message.blocks[0].text : "";
          return (
            <div key={message.id} className={cx("mb-7 flex justify-end", isFresh && "zx-msg-in")}>
              <div className="min-w-0 max-w-[85%] rounded-[20px] border border-[var(--zx-line)] bg-[var(--zx-user-bubble)] px-4 py-2.5 text-[15px] leading-relaxed text-[var(--zx-ink)] sm:max-w-[78%]">
                {/* 附件：图片给缩略图，文档给带文件名的卡片 */}
                {message.attachments && message.attachments.length > 0 && (
                  <ul className="mb-2 flex flex-wrap gap-2">
                    {message.attachments.map((item) => (
                      <li key={item.id} className="overflow-hidden rounded-lg border border-[var(--zx-line)]">
                        {item.dataUrl ? (
                          <img src={item.dataUrl} alt={item.name} className="block max-h-48 w-auto object-contain" />
                        ) : (
                          <div className="flex items-center gap-1.5 px-2.5 py-1.5 text-[12px] text-[var(--zx-ink-2)]">
                            <RiFileTextLine className="size-4 shrink-0 text-[var(--zx-icon)]" aria-hidden />
                            <span className="max-w-[180px] truncate">{item.name}</span>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {message.reference && (
                  <details className="mb-2 min-w-0 rounded-lg border border-[var(--zx-line)] px-2 py-1">
                    <summary className="cursor-pointer truncate text-[12px] text-[var(--zx-positive)]">
                      引用摘录 · {message.reference.title}
                    </summary>
                    <p className="mt-1 max-h-28 overflow-y-auto whitespace-pre-wrap text-[12px] leading-relaxed text-[var(--zx-ink-2)] [overflow-wrap:anywhere]">
                      {message.reference.text}
                    </p>
                  </details>
                )}
                <MathText text={text} marks={false} />
              </div>
            </div>
          );
        }

        const waiting = message.streaming && message.blocks.every((block) => block.kind === "text" && !block.text.trim());
        const answerText = message.blocks.flatMap((block) => {
          if (block.kind === "text") return [block.text];
          if (block.kind === "math") return ["$$\n" + block.code + "\n$$"];
          if (block.kind === "card") return [studyCardText(block.card)];
          return [];
        }).filter(Boolean).join("\n\n").trim();
        return (
          <article key={message.id} className={cx("group mb-8", isFresh && "zx-msg-in-ai")} aria-busy={message.streaming || undefined}>
            {waiting ? (
              <div className="max-w-lg space-y-3 py-1">
                <SkeletonText lines={3} />
                <AgentThinking variant="wave" label="正在准备回复" showTimer />
              </div>
            ) : message.blocks.map((block, index) => {
              switch (block.kind) {
                case "thinking":
                  return <ThinkingBlock key={index} block={block} live={message.streaming} />;
                case "text":
                  return (
                    <div key={index} className="text-[15px] leading-[1.75] text-[var(--zx-ink)]">
                      <MathText text={block.text} streaming={message.streaming && index === message.blocks.length - 1} />
                    </div>
                  );
                case "card": {
                  const cardId = message.id + ":" + index;
                  return (
                    <div key={index} id={cardId} data-study-card={block.card.type === "viz" ? block.card.viz.type : block.card.type} className="my-4 scroll-mt-4">
                      <StudyCard
                        card={block.card}
                        checked={progressChecks?.[cardId] ?? []}
                        onCheck={(step, selected) => onStudyCheck?.(cardId, step, selected)}
                        onAttempt={onPracticeAttempt}
                      />
                    </div>
                  );
                }
                case "card-error":
                  return (
                    <div key={index} className="my-3 rounded-xl border border-[var(--zx-line)] bg-[var(--zx-panel)] px-3 py-2">
                      <p className="text-[12px] text-[var(--zx-ink-2)]">
                        这张教学卡片没能加载，可以请CUE重新生成。
                      </p>
                      {block.reason && (
                        <details className="mt-1 text-[11.5px] text-[var(--zx-ink-3)]">
                          <summary className="cursor-pointer select-none">查看失败原因</summary>
                          <p className="mt-1 break-words">{block.reason}</p>
                          {block.raw && (
                            <pre className="mt-1 max-h-40 overflow-auto rounded-lg bg-[var(--zx-panel-2)] p-2 text-[11px] leading-relaxed">
                              <code>{block.raw}</code>
                            </pre>
                          )}
                        </details>
                      )}
                    </div>
                  );
                case "steps":
                  return (
                    <div key={index} className="my-4">
                      <TeachingSteps dx={dx} onDxChange={onDxChange} />
                    </div>
                  );
                case "math":
                  return (
                    <figure key={index} className="my-4">
                      <Tex code={block.code} display />
                      {block.caption && (
                        <figcaption className="mt-1.5 text-center text-[11.5px] text-[var(--zx-ink-3)]">
                          {block.caption}
                        </figcaption>
                      )}
                    </figure>
                  );
                case "diagram":
                  return (
                    <div key={index} className="my-4">
                      <DiagramCard title={block.title} code={block.code} caption={block.caption} />
                    </div>
                  );
                case "quiz":
                  return (
                    <div key={index} className="my-4">
                      <QuizCard
                        question={block.question}
                        options={block.options}
                        answer={block.answer}
                        explanation={block.explanation}
                        hint={block.hint}
                        onAttempt={onPracticeAttempt}
                      />
                    </div>
                  );
                case "grade":
                  return (
                    <div key={index} className="my-4">
                      <GradeCard problem={block.problem} steps={block.steps} verdict={block.verdict} />
                    </div>
                  );
                case "choices":
                  return block.options.length ? (
                    <div key={index} className="mt-3 flex flex-wrap gap-1.5">
                      {block.options.map((option) => (
                        <button
                          key={option}
                          type="button"
                          onClick={() => onChoose?.(option)}
                          className="rounded-full border border-[var(--zx-line-strong)] px-3 py-1.5 text-[12.5px] text-[var(--zx-ink-2)] transition-colors hover:border-[var(--zx-accent)] hover:bg-[var(--zx-accent-soft)] hover:text-[var(--zx-accent)]"
                        >
                          {option}
                        </button>
                      ))}
                    </div>
                  ) : null;
                case "userfile":
                  return profile ? (
                    <div key={index} className="my-4">
                      <UserMdCard
                        profile={profile}
                        markdown={block.markdown}
                        onEdit={onEditProfile}
                      />
                    </div>
                  ) : null;
                case "sources":
                  return <Sources key={index} items={block.items} />;
                default:
                  return null;
              }
            })}

            {renderAssistantExtra?.(message.id)}

            {!waiting && message.streaming && <span className="zx-caret" aria-hidden />}

            {!message.streaming && answerText && (
              <ActionBar
                text={answerText}
                collected={collectedIds?.includes(message.id)}
                onCollect={onCollect && answerText !== "暂时连接不上家教服务。请稍后重试。"
                  ? () => onCollect(message.id, answerText) : undefined}
              />
            )}
          </article>
        );
      })}
    </div>
  );
}
