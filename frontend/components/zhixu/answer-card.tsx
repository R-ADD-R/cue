"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Textarea } from "@/components/base/textarea/textarea";
import { MathText } from "@/components/zhixu/math";
import type { StudyCard } from "@/components/zhixu/study-card-format";

function normalized(text: string) {
  return text.normalize("NFKC").trim().replace(/\s+/g, " ");
}

export function AnswerCard({ card, onAttempt }: {
  card: Extract<StudyCard, { type: "answer" }>;
  onAttempt?: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [submitted, setSubmitted] = useState<string>();
  const fill = card.variant === "fill";
  const matched = fill && submitted !== undefined &&
    [card.answer, ...(card.alternatives ?? [])].some((answer) => normalized(answer) === normalized(submitted));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.trim() || submitted !== undefined) return;
    setSubmitted(draft.trim());
    onAttempt?.();
  }

  return (
    <section className="zx-home-card overflow-hidden">
      <header className="border-b border-[var(--zx-line)] px-4 py-3">
        <h3 className="text-[13px] font-semibold text-[var(--zx-ink)]">{fill ? "填空题" : "问答题"}</h3>
      </header>
      <form onSubmit={submit} className="space-y-3 p-4">
        <div className="text-[14px] leading-relaxed text-[var(--zx-ink)]"><MathText text={card.question} /></div>
        {fill ? (
          <Input
            aria-label="填空答案" placeholder="填写答案" size="small" value={draft}
            onChange={(value) => setDraft(value.slice(0, 350))} isReadOnly={submitted !== undefined}
          />
        ) : (
          <Textarea
            aria-label="问答答案" placeholder="用自己的话作答" size="small" rows={3}
            maxLength={1400} value={draft} onChange={setDraft} isReadOnly={submitted !== undefined}
          />
        )}
        {submitted === undefined ? (
          <Button type="submit" variant="secondary" size="xs" disabled={!draft.trim()}>提交并对照</Button>
        ) : (
          <>
            <div role="status" className="space-y-2 rounded-xl bg-[var(--zx-panel-2)] px-3 py-2.5 text-[12.5px] leading-relaxed text-[var(--zx-ink-2)]">
              {fill && <p className={matched ? "text-[var(--zx-positive)]" : undefined}>{matched ? "与参考答案一致" : "可对照参考答案检查写法"}</p>}
              <p className="font-medium text-[var(--zx-ink)]">参考答案</p>
              <MathText text={card.answer} />
              {card.explanation && <MathText text={card.explanation} />}
            </div>
            <Button variant="ghost" size="xs" onClick={() => { setDraft(""); setSubmitted(undefined); }}>重做</Button>
          </>
        )}
      </form>
    </section>
  );
}
