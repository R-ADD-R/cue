"use client";

import { useState } from "react";
import { RiCheckLine, RiCloseLine, RiLightbulbLine } from "@remixicon/react";

import { Button } from "@/components/base/buttons/button";
import { InlineStudyText, MathText } from "@/components/zhixu/math";
import { cx } from "@/utils/cx";

interface QuizCardProps {
  question: string;
  options: { id: string; label: string }[];
  answer: string;
  explanation: string;
  hint?: string;
  onAttempt?: () => void;
}

/** 学练闭环里的「即时出题」卡：点选项立刻判对错，并给一句启发式解释 */
export function QuizCard({ question, options, answer, explanation, hint, onAttempt }: QuizCardProps) {
  const [picked, setPicked] = useState<string | null>(null);
  const [showWhy, setShowWhy] = useState(false);

  const correct = picked === answer;

  return (
    <section className="overflow-hidden rounded-[var(--zx-radius-card)] border border-[var(--zx-line)] bg-[var(--zx-panel)]">
      <header className="border-b border-[var(--zx-line)] px-4 py-3">
        <p className="text-[13px] font-semibold text-[var(--zx-ink)]">选择题</p>
      </header>

      <div className="px-4 py-3.5">
        <div className="text-[14px] leading-relaxed text-[var(--zx-ink)]"><MathText text={question} /></div>

        <div className="mt-3 grid gap-1.5">
          {options.map((opt, i) => {
            const isPicked = picked === opt.id;
            const isAnswer = opt.id === answer;
            const revealed = picked !== null;

            return (
              <button
                key={opt.id}
                type="button"
                disabled={revealed}
                onClick={() => { setPicked(opt.id); onAttempt?.(); }}
                className={cx(
                  "flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-[13.5px] transition-colors",
                  !revealed && "border-[var(--zx-line)] hover:border-[var(--zx-line-strong)] hover:bg-[var(--zx-panel-2)]",
                  revealed && isAnswer && "border-[var(--zx-accent)] bg-[var(--zx-accent-soft)] text-[var(--zx-ink)]",
                  revealed && isPicked && !isAnswer && "border-[var(--zx-secant)] bg-[var(--zx-secant)]/10 text-[var(--zx-ink)]",
                  revealed && !isAnswer && !isPicked && "border-[var(--zx-line)] text-[var(--zx-ink-3)]",
                )}
              >
                <span
                  className={cx(
                    "grid size-5 shrink-0 place-items-center rounded-full border text-[11px]",
                    revealed && isAnswer
                      ? "border-transparent bg-[var(--zx-accent)] text-[var(--zx-on-accent)]"
                      : "border-[var(--zx-line-strong)] text-[var(--zx-ink-3)]",
                  )}
                >
                  {revealed && isAnswer ? (
                    <RiCheckLine className="size-3" />
                  ) : revealed && isPicked ? (
                    <RiCloseLine className="size-3" />
                  ) : (
                    String.fromCharCode(65 + i)
                  )}
                </span>
                <span className="min-w-0 flex-1 break-words"><InlineStudyText text={opt.label} /></span>
              </button>
            );
          })}
        </div>

        {picked && (
          <div
            role="status"
            className={cx(
              "mt-3 rounded-xl px-3 py-2.5 text-[12.5px] leading-relaxed",
              correct
                ? "bg-[var(--zx-accent-soft)] text-[var(--zx-ink)]"
                : "bg-[var(--zx-panel-2)] text-[var(--zx-ink-2)]",
            )}
          >
            <p className="font-medium">
              {correct ? "答对了" : "看看这一步"}
            </p>
            <div className="mt-1"><MathText text={explanation} /></div>
          </div>
        )}

        {hint && !picked && (
          <div className="mt-3">
            <Button variant="ghost" size="xs" leadingIcon={RiLightbulbLine} aria-expanded={showWhy} onClick={() => setShowWhy((open) => !open)}>
              {showWhy ? "收起提示" : "给点提示"}
            </Button>
            {showWhy && (
              <div className="mt-2 rounded-lg bg-[var(--zx-panel-2)] px-3 py-2 text-[12px] leading-relaxed text-[var(--zx-ink-2)]">
                <MathText text={hint} />
              </div>
            )}
          </div>
        )}
        {picked && (
          <Button variant="ghost" size="xs" className="mt-3" onClick={() => { setPicked(null); setShowWhy(false); }}>重做</Button>
        )}
      </div>
    </section>
  );
}
