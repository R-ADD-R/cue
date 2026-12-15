"use client";

import katex from "katex";
import { useMemo } from "react";

import { InlineMarkdown, MarkdownText } from "@/components/zhixu/markdown";
import { cx } from "@/utils/cx";

interface TexProps {
  code: string;
  display?: boolean;
  className?: string;
}

/** 模型偶尔会吐这些写法：统一成 KaTeX 能吃的形式，而不是直接降级 */
function normalize(code: string, display: boolean) {
  let value = code.trim();

  if (display) {
    value = value.replace(/^(?:\\\[|\$\$)/, "").replace(/(?:\\\]|\$\$)$/, "").trim();
  } else {
    value = value.replace(/^\\\(/, "").replace(/\\\)$/, "").trim();
  }

  return value
    .replace(/\\dfrac/g, "\\frac")
    .replace(/\\tfrac/g, "\\frac")
    .replace(/[×✕]/g, "\\times ")
    .replace(/[÷]/g, "\\div ")
    .replace(/[−–]/g, "-")
    .replace(/π/g, "\\pi ")
    .replace(/≤/g, "\\le ")
    .replace(/≥/g, "\\ge ")
    .replace(/≠/g, "\\ne ")
    .replace(/∞/g, "\\infty ")
    .replace(/√/g, "\\sqrt ")
    .replace(/·/g, "\\cdot ");
}

function render(code: string, display: boolean): string | null {
  try {
    return katex.renderToString(normalize(code, display), {
      displayMode: display,
      throwOnError: false,
      strict: "ignore",
      output: "htmlAndMathml",
      errorColor: "#b42318",
    });
  } catch {
    return null;
  }
}

export function Tex({ code, display = false, className }: TexProps) {
  const html = useMemo(() => render(code, display), [code, display]);

  if (display) {
    return (
      <div
        className={cx(
          "zx-math-display my-4 overflow-x-auto rounded-xl border border-[var(--zx-line)] bg-[var(--zx-panel)] px-4 py-4 text-center",
          className,
        )}
      >
        {html ? (
          <div className="zx-math-equation" dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <code className="whitespace-pre-wrap [overflow-wrap:anywhere]">{code}</code>
        )}
      </div>
    );
  }

  return html ? (
    <span className={className} dangerouslySetInnerHTML={{ __html: html }} />
  ) : (
    <code className={cx("zx-inline-code", className)}>{code}</code>
  );
}

/** 单行行内渲染（表格单元、图注、卡片标题） */
export function InlineStudyText({ text }: { text: string }) {
  return <InlineMarkdown text={text} />;
}

/** 消息正文：块级 Markdown + 行内公式 */
export function MathText({
  text,
  streaming = false,
}: {
  text: string;
  streaming?: boolean;
  marks?: boolean;
}) {
  return <MarkdownText text={text} streaming={streaming} />;
}
