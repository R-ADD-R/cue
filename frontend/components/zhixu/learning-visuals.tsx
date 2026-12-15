"use client";

import { type CSSProperties } from "react";
import { RiArrowDownSLine, RiCheckLine, RiCompass3Line, RiRouteLine } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import type { Outline, Plan } from "@/components/zhixu/backend-api";

function stagger(index: number): CSSProperties {
  return { "--cue-delay": Math.min(index, 10) * 65 + "ms" } as CSSProperties;
}

export function sourceLocation(locator: string) {
  const page = /(?:^|;)page:(\d+)/.exec(locator)?.[1];
  const slide = /(?:^|;)slide:(\d+)/.exec(locator)?.[1];
  const paragraph = /(?:^|;)paragraph:(\d+)/.exec(locator)?.[1];
  const lines = /(?:^|;)lines:(\d+)-(\d+)/.exec(locator);
  if (page) return "第 " + page + " 页";
  if (slide) return "第 " + slide + " 张幻灯片";
  if (lines) return lines[1] === lines[2] ? "第 " + lines[1] + " 行" : "第 " + lines[1] + "–" + lines[2] + " 行";
  return paragraph ? "第 " + paragraph + " 段" : locator;
}

export function MaterialOutline({ outline, building }: { outline?: Outline; building: boolean }) {
  if (!outline) return building ? <p role="status">正在读取原文结构…</p> : null;
  if (!outline.topics.length) return <p className="zx-connected-muted">这份资料暂时没有可定位的知识点。</p>;
  return <details className="zx-material-reference">
    <summary>查看原文结构</summary>
    {outline.topics.map((topic, index) => <section className="zx-material-evidence" key={index}>
      <h3>{topic.title}</h3>
      {topic.summary && <p>{topic.summary}</p>}
      {topic.sources.map((source, i) => <blockquote key={i}>
        <small title={source.locator}>{sourceLocation(source.locator)}</small>{source.quote}
      </blockquote>)}
    </section>)}
  </details>;
}

export function PlanRoute({ plan, openChapter, reveal }: { plan: Plan; openChapter: (index: number) => void; reveal: boolean }) {
  const totals = plan.chapters.map(({ topics }) => topics.reduce((sum, topic) => sum + topic.minutes, 0));
  const total = totals.reduce((sum, minutes) => sum + minutes, 0);
  let elapsed = 0;
  return <section className="zx-plan-map" aria-label="学习路线" data-reveal={reveal || undefined}>
    <div className="zx-connected-row">
      <h3><RiRouteLine size={16} aria-hidden />学习路线</h3>
      <span>{plan.weeks} 周 · 按各章节计划时长分配</span>
    </div>
    <ol>
      {plan.chapters.map((chapter, i) => {
        const start = Math.min(plan.weeks, Math.floor(elapsed * plan.weeks / total) + 1);
        elapsed += totals[i];
        const end = Math.max(start, Math.min(plan.weeks, Math.ceil(elapsed * plan.weeks / total)));
        return <li key={i} style={stagger(i)}>
          <button type="button" onClick={() => openChapter(i)}>
            <span className="zx-plan-route-marker" aria-hidden="true" />
            <small>{start === end ? "第 " + start + " 周" : "第 " + start + "–" + end + " 周"}</small>
            <strong>{chapter.title}</strong>
            <span>{chapter.topics.length} 项 · {totals[i]} 分钟 <RiArrowDownSLine size={14} aria-hidden /></span>
          </button>
        </li>;
      })}
    </ol>
  </section>;
}

export function AssessmentReveal({ score, maximum, mastered, review }: {
  score: number | null; maximum: number; mastered: string[]; review: string[];
}) {
  const share = Math.max(0, Math.min(1, (score ?? 0) / (maximum || 1)));
  return <div className="zx-assessment-reveal">
    <div className="zx-assessment-score" style={{ "--cue-score": share } as CSSProperties}>
      <div><span>本次得分</span><strong>{score ?? "—"}<small> / {maximum}</small></strong></div>
    </div>
    <div className="zx-assessment-groups">
      <p className="zx-connected-muted">{mastered.length || review.length ? "按本次摸底涉及的题目归类" : "本次试题暂无可核对的知识点"}</p>
      {(mastered.length || review.length ? [
        { title: "已掌握", icon: RiCheckLine, topics: mastered, tone: "positive", empty: "本次还没有全部答对的知识点" },
        { title: "待巩固", icon: RiCompass3Line, topics: review, tone: "review", empty: "本次没有失分知识点" },
      ] : []).map(({ title, icon: Icon, topics, tone, empty }) => <section key={title}>
        <h3><Icon size={16} aria-hidden />{title}</h3>
        {topics.length ? <ul className="zx-connected-actions">{topics.map((name, index) =>
          <li key={name} style={stagger(index)} className="zx-status-tag" data-tone={tone}>{name}</li>)}</ul>
          : <p className="zx-connected-muted">{empty}</p>}
      </section>)}
    </div>
  </div>;
}
