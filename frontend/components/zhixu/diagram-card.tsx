"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/base/buttons/button";
import { Mermaid } from "@/components/zhixu/mermaid";

type DiagramStep = { id: string; title: string; detail?: string };
type DiagramEdge = { from: string; to: string };

interface DiagramCardProps {
  title: string;
  caption?: string;
  code: string;
  steps?: DiagramStep[];
  edges?: DiagramEdge[];
}

function walkthroughOrder(steps: DiagramStep[], edges: DiagramEdge[]) {
  const remaining = new Set(steps.map(({ id }) => id));
  const ordered: DiagramStep[] = [];
  while (remaining.size) {
    const candidate = steps.find(({ id }) => remaining.has(id) &&
      !edges.some(({ from, to }) => to === id && remaining.has(from))) ??
      steps.find(({ id }) => remaining.has(id));
    if (!candidate) break;
    ordered.push(candidate);
    remaining.delete(candidate.id);
  }
  return ordered;
}

export function DiagramCard({ title, caption, code, steps, edges }: DiagramCardProps) {
  const ordered = steps?.length ? walkthroughOrder(steps, edges ?? []) : [];
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const current = ordered[index];
  const last = Math.max(0, ordered.length - 1);
  const stepClasses = ordered.map(({ id }, i) => "class " + id + " cue-step-" + i).join("\n");

  useEffect(() => {
    if (!playing) return;
    if (index >= last) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => setIndex((old) => old + 1), 1150);
    return () => window.clearTimeout(timer);
  }, [index, last, playing]);

  function move(next: number) {
    setPlaying(false);
    setIndex(next);
  }

  return (
    <section className="zx-visual-frame overflow-hidden rounded-[var(--zx-radius-card)] border border-[var(--zx-line)] bg-[var(--zx-panel)]">
      <header className="flex items-center justify-between gap-3 border-b border-[var(--zx-line)] px-4 py-2.5">
        <p className="text-[13px] font-medium text-[var(--zx-ink)]">{title}</p>
        <span className="text-[11px] text-[var(--zx-ink-3)]">流程图</span>
      </header>
      <div className="px-4 py-3">
        <Mermaid code={stepClasses ? code + "\n" + stepClasses : code} activeStep={current ? index : undefined} />
      </div>
      {current && <div className="zx-diagram-walkthrough border-t border-[var(--zx-line)] px-4 py-3">
        <p aria-live={playing ? "off" : "polite"}><strong>{index + 1} / {ordered.length} · {current.title}</strong>
          {current.detail && <span className="block zx-connected-muted">{current.detail}</span>}</p>
        <div className="zx-connected-actions mt-2">
          <Button size="xs" variant="secondary" disabled={index === 0} onClick={() => move(index - 1)}>上一步</Button>
          <Button size="xs" variant="secondary" disabled={index === last} onClick={() => move(index + 1)}>下一步</Button>
          {last > 0 && <Button size="xs" variant="primary" onClick={() => {
            if (!playing && index === last) setIndex(0);
            setPlaying(!playing);
          }}>{playing ? "暂停" : index === last ? "重播" : "播放流程"}</Button>}
        </div>
        {ordered.length > 1 && <ol className="zx-diagram-steps mt-3" aria-label="流程步骤">{ordered.map((step, i) =>
          <li key={step.id}><button type="button" aria-current={i === index ? "step" : undefined} onClick={() => move(i)}>{step.title}</button></li>,
        )}</ol>}
      </div>}
      {caption && (
        <p className="border-t border-[var(--zx-line)] px-4 py-2 text-[11.5px] leading-relaxed text-[var(--zx-ink-3)]">
          {caption}
        </p>
      )}
    </section>
  );
}
