"use client";

import { useState, type ReactNode } from "react";
import { RiImage2Line, RiLightbulbLine, RiListCheck2 } from "@remixicon/react";

import { Accordion, AccordionItem } from "@/components/base/accordion/accordion";
import { Button } from "@/components/base/buttons/button";
import { Table, TableBody, TableCell, TableColumn, TableHeader, TableRow } from "@/components/base/table/table";
import { AnswerCard } from "@/components/zhixu/answer-card";
import { DiagramCard } from "@/components/zhixu/diagram-card";
import { VizRenderer } from "@/components/zhixu/viz/renderer";
import { InlineStudyText, MathText, Tex } from "@/components/zhixu/math";
import { QuizCard } from "@/components/zhixu/quiz-card";
import { StudyChecklist, StudyProgressBar } from "@/components/zhixu/study-progress";
import type { StudyCard as Card } from "@/components/zhixu/study-card-format";

function CardHeader({ title, label }: { title: ReactNode; label?: string }) {
  return (
    <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-[var(--zx-line)] px-4 py-3">
      <h3 className="min-w-0 break-words text-[13px] font-semibold text-[var(--zx-ink)]">{title}</h3>
      {label && <span className="text-[11px] text-[var(--zx-ink-3)]">{label}</span>}
    </header>
  );
}

function flowDiagram({ nodes, edges }: Extract<Card, { type: "flow" }>) {
  const labels = nodes.map((label, index) => {
    const escaped = label
      .replace(/\s+/g, " ")
      .replace(/[&<>"#%`\\\[\]{}]/g, (character) => "#" + character.charCodeAt(0) + ";");
    return `  N${index + 1}["${escaped}"]`;
  });
  return ["flowchart TD", ...labels, ...edges.map(([start, end]) => `  N${start} --> N${end}`)].join("\n");
}

function ImageCard({ card }: { card: Extract<Card, { type: "image" }> }) {
  // 直接加载：模型给的通常是教材插图，先展示，失败再给重试按钮
  const [state, setState] = useState<"loading" | "loaded" | "error">("loading");

  return (
    <figure className="zx-home-card overflow-hidden">
      <CardHeader title={card.title} />
      <div className="px-4 py-3">
        {state === "error" ? (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--zx-panel-2)] p-3">
            <Button variant="secondary" size="xs" leadingIcon={RiImage2Line} onClick={() => setState("loading")}>
              重试加载图片
            </Button>
            <p role="status" className="min-w-0 break-all text-[11.5px] text-[var(--zx-ink-3)]">
              加载失败：{new URL(card.url).hostname}
            </p>
          </div>
        ) : (
          <>
            {state === "loading" && <p role="status" className="text-[12px] text-[var(--zx-ink-3)]">正在加载图片…</p>}
            {/* 模型给出的外部地址由浏览器按需加载，应用服务器不代理图片。 */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={card.url} alt={card.alt} referrerPolicy="no-referrer" decoding="async"
              onLoad={() => setState("loaded")} onError={() => setState("error")}
              className="mx-auto max-h-[480px] max-w-full rounded-xl object-contain"
            />
          </>
        )}
      </div>
      {card.caption && <figcaption className="px-4 pb-3 text-[12px] text-[var(--zx-ink-3)]"><InlineStudyText text={card.caption} /></figcaption>}
    </figure>
  );
}

function HintCard({ card }: { card: Extract<Card, { type: "hints" }> }) {
  const [expanded, setExpanded] = useState<Set<string | number>>(new Set());
  const [available, setAvailable] = useState(1);

  return (
    <section className="zx-home-card overflow-hidden">
      <CardHeader title={card.title} label="分步提示" />
      <Accordion
        allowsMultipleExpanded
        expandedKeys={expanded}
        onExpandedChange={(keys) => {
          setExpanded(keys);
          if (keys.has(String(available - 1))) setAvailable((count) => Math.min(card.hints.length, count + 1));
        }}
        className="m-2"
      >
        {card.hints.slice(0, available).map(({ title, text }, index) => (
          <AccordionItem key={index} id={String(index)} title={title} headingLevel={4} icon={RiLightbulbLine}>
            <MathText text={text} />
          </AccordionItem>
        ))}
      </Accordion>
    </section>
  );
}

export function StudyCard({ card, checked, onCheck, onAttempt }: {
  card: Card;
  checked: readonly number[];
  onCheck: (index: number, selected: boolean) => void;
  onAttempt?: () => void;
}) {
  switch (card.type) {
    case "formula":
      return (
        <figure>
          <Tex code={card.latex} display />
          {card.caption && <figcaption className="mt-1.5 text-center text-[11.5px] text-[var(--zx-ink-3)]"><InlineStudyText text={card.caption} /></figcaption>}
        </figure>
      );
    case "flow":
      return <DiagramCard title={card.title} code={flowDiagram(card)} caption={card.caption}
        steps={card.nodes.map((title, index) => ({ id: "N" + (index + 1), title }))}
        edges={card.edges.map(([from, to]) => ({ from: "N" + from, to: "N" + to }))} />;
    case "viz":
      return <div className="zx-visual-frame"><VizRenderer spec={card.viz} /></div>;
    case "choice":
      return (
        <QuizCard
          question={card.question}
          options={card.options.map((label, index) => ({ id: String(index + 1), label }))}
          answer={String(card.answer)}
          explanation={card.explanation}
          hint={card.hint}
          onAttempt={onAttempt}
        />
      );
    case "answer":
      return <AnswerCard card={card} onAttempt={onAttempt} />;
    case "progress": {
      const progress = { title: card.title, steps: card.steps, completed: checked };
      return (
        <section aria-label={card.title} className="zx-home-card overflow-hidden">
          <CardHeader title={<span className="flex items-center gap-2"><RiListCheck2 className="size-4 shrink-0 text-[var(--zx-accent)]" aria-hidden />{card.title}</span>} label="学习清单" />
          <div className="p-4">
            <StudyProgressBar progress={progress} />
            <StudyChecklist progress={progress} onChange={onCheck} />
          </div>
        </section>
      );
    }
    case "image":
      return <ImageCard card={card} />;
    case "paper":
      return (
        <figure className="zx-reading-paper rounded-[var(--zx-radius-card)] border px-5 py-6 sm:px-8 sm:py-7">
          <figcaption className="mb-4 border-b pb-3 text-[20px] font-semibold leading-snug">{card.title}</figcaption>
          <blockquote className="text-[15px] leading-[1.95]"><MathText text={card.text} /></blockquote>
          {card.source && <p className="mt-4 text-[12px]">出处　{card.source}</p>}
        </figure>
      );
    case "hints":
      return <HintCard card={card} />;
    case "compare":
      return (
        <section className="zx-home-card overflow-hidden">
          <CardHeader title={card.title} />
          <Table size="sm" aria-label={card.title} className="zx-comparison-table">
            <TableHeader>
              {card.columns.map((label, index) => <TableColumn key={index} isRowHeader={index === 0}>{label}</TableColumn>)}
            </TableHeader>
            <TableBody>
              {card.rows.map((row, index) => (
                <TableRow key={index}>
                  {row.map((cell, column) => <TableCell key={column}><InlineStudyText text={cell} /></TableCell>)}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      );
  }
}
