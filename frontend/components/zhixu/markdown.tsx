"use client";

import { Fragment, useMemo, useState, type ReactNode } from "react";
import { RiFileCopyLine } from "@remixicon/react";

import katex from "katex";
import { cx } from "@/utils/cx";
import { highlight } from "@/components/zhixu/highlight";

/**
 * 轻量 Markdown 渲染器。
 *
 * 为什么不用 react-markdown：整条管线已经有一套自己的行内语法
 * （$...$ 数学、`代码`、[[重点|…]] 标记），再引一个解析器会打架。
 * 这里只实现教学消息真正用到的子集，并把解析顺序控制在自己手里：
 *
 *   块级：标题 / 段落 / 有序·无序列表（可嵌套）/ 引用 / 表格 / 代码围栏 / 分割线 / $$公式$$
 *   行内：**加粗** *斜体* ~~删除~~ ++下划线++ ^^波浪线^^ `代码` $公式$ [链接](url) [[重点|…]]
 */

type Align = "left" | "center" | "right";

type MarkdownBlock =
  | { kind: "heading"; level: 1 | 2 | 3 | 4; text: string }
  | { kind: "paragraph"; lines: string[] }
  | { kind: "list"; ordered: boolean; items: { text: string; depth: number }[] }
  | { kind: "quote"; lines: string[] }
  | { kind: "table"; header: string[]; rows: string[][]; align: Align[] }
  | { kind: "code"; lang?: string; code: string }
  | { kind: "math"; code: string }
  | { kind: "hr" };

const LIST_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const TABLE_RE = /^\s*\|(.+)\|\s*$/;
const TABLE_DIVIDER_RE = /^\s*\|?(\s*:?-{2,}:?\s*\|)+(\s*:?-{2,}:?\s*)?\|?\s*$/;
const HEADING_RE = /^(#{1,4})\s+(.*)$/;
const HR_RE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;

function splitRow(line: string) {
  let body = line.trim();
  if (body.startsWith("|")) body = body.slice(1);
  if (body.endsWith("|")) body = body.slice(0, -1);
  return body.split("|").map((cell) => cell.trim());
}

/** 先把代码围栏换成占位符，避免里面的 $$ 被当成公式切开 */
function protectFences(source: string) {
  const store: string[] = [];
  const text = source.replace(
    /^( {0,3})(`{3,}|~{3,})([^\n]*)\n([\s\S]*?)^\1\2\s*$/gm,
    (match) => {
      store.push(match);
      return `@@ZXFENCE${store.length - 1}@@`;
    },
  );
  return {
    text,
    restore: (value: string) =>
      value.replace(/@@ZXFENCE(\d+)@@/g, (_, index: string) => store[Number(index)] ?? ""),
  };
}

function parseMarkdown(source: string): MarkdownBlock[] {
  const { text: rawText, restore } = protectFences(source.replace(/\r\n?/g, "\n"));

  // 夹在一句话中间的 $$…$$：按行内公式处理，别拆成独立块把句子断开
  const text = rawText.replace(
    /([^\s])[ \t]*\$\$([^\n]*?)\$\$[ \t]*(?=[^\s])/g,
    (_match, lead: string, body: string) => `${lead}$${body}$`,
  );

  const blocks: MarkdownBlock[] = [];
  const mathRe = /\$\$([\s\S]*?)\$\$/g;

  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = mathRe.exec(text))) {
    const before = text.slice(last, match.index);
    if (before.trim()) blocks.push(...parseBlocks(restore(before)));
    blocks.push({ kind: "math", code: restore(match[1]).trim() });
    last = match.index + match[0].length;
  }

  const rest = text.slice(last);
  if (rest.trim()) blocks.push(...parseBlocks(restore(rest)));
  return blocks;
}

function parseBlocks(source: string): MarkdownBlock[] {
  const lines = source.split("\n");
  const blocks: MarkdownBlock[] = [];

  let index = 0;
  while (index < lines.length) {
    const line = lines[index];

    if (!line.trim()) {
      index += 1;
      continue;
    }

    // 代码围栏
    const fence = line.match(/^ {0,3}(`{3,}|~{3,})\s*([^\s]*)\s*$/);
    if (fence) {
      const marker = fence[1][0];
      const body: string[] = [];
      index += 1;
      while (index < lines.length && !new RegExp(`^ {0,3}${marker}{3,}\\s*$`).test(lines[index])) {
        body.push(lines[index]);
        index += 1;
      }
      index += 1;
      blocks.push({ kind: "code", lang: fence[2] || undefined, code: body.join("\n") });
      continue;
    }

    // 独立成行的 $$ 公式
    if (/^\s*\$\$/.test(line) && line.trim() !== "$$") {
      const body = [line.replace(/^\s*\$\$/, "")];
      index += 1;
      while (index < lines.length && !/\$\$/.test(lines[index])) {
        body.push(lines[index]);
        index += 1;
      }
      if (index < lines.length) body.push(lines[index].replace(/\$\$\s*$/, ""));
      index += 1;
      blocks.push({ kind: "math", code: body.join("\n").trim() });
      continue;
    }
    if (line.trim() === "$$") {
      const body: string[] = [];
      index += 1;
      while (index < lines.length && lines[index].trim() !== "$$") {
        body.push(lines[index]);
        index += 1;
      }
      index += 1;
      blocks.push({ kind: "math", code: body.join("\n").trim() });
      continue;
    }

    // 标题
    const heading = line.match(HEADING_RE);
    if (heading) {
      blocks.push({
        kind: "heading",
        level: Math.min(4, heading[1].length) as 1 | 2 | 3 | 4,
        text: heading[2].trim(),
      });
      index += 1;
      continue;
    }

    // 分割线
    if (HR_RE.test(line)) {
      blocks.push({ kind: "hr" });
      index += 1;
      continue;
    }

    // 引用
    if (/^\s*>\s?/.test(line)) {
      const body: string[] = [];
      while (index < lines.length && /^\s*>\s?/.test(lines[index])) {
        body.push(lines[index].replace(/^\s*>\s?/, ""));
        index += 1;
      }
      blocks.push({ kind: "quote", lines: body });
      continue;
    }

    // 表格：表头 + 分隔线
    if (TABLE_RE.test(line) && index + 1 < lines.length && TABLE_DIVIDER_RE.test(lines[index + 1])) {
      const header = splitRow(line);
      const align = splitRow(lines[index + 1]).map((cell) => {
        const left = cell.startsWith(":");
        const right = cell.endsWith(":");
        return left && right ? "center" : right ? "right" : "left";
      });
      index += 2;
      const rows: string[][] = [];
      while (index < lines.length && TABLE_RE.test(lines[index])) {
        rows.push(splitRow(lines[index]));
        index += 1;
      }
      blocks.push({ kind: "table", header, rows, align });
      continue;
    }

    // 列表
    if (LIST_RE.test(line)) {
      const items: { text: string; depth: number }[] = [];
      const ordered = /^\s*\d+[.)]/.test(line);
      while (index < lines.length && LIST_RE.test(lines[index])) {
        const match = lines[index].match(LIST_RE)!;
        const indent = match[1].replace(/\t/g, "  ").length;
        items.push({ text: match[3], depth: Math.floor(indent / 2) });
        index += 1;
      }
      blocks.push({ kind: "list", ordered, items });
      continue;
    }

    // 段落：连续的普通行
    const paragraph: string[] = [];
    while (
      index < lines.length &&
      lines[index].trim() &&
      !LIST_RE.test(lines[index]) &&
      !HEADING_RE.test(lines[index]) &&
      !TABLE_RE.test(lines[index]) &&
      !/^\s*>/.test(lines[index]) &&
      !HR_RE.test(lines[index]) &&
      !/^ {0,3}(`{3,}|~{3,})/.test(lines[index])
    ) {
      paragraph.push(lines[index]);
      index += 1;
    }
    if (paragraph.length) blocks.push({ kind: "paragraph", lines: paragraph });
    else index += 1;
  }

  return blocks;
}

/* ------------------------------------------------------------------ 行内 */

type InlinePattern = {
  kind: "strong" | "em" | "del" | "underline" | "wavy" | "code" | "math" | "mark" | "link";
  re: RegExp;
};

const INLINE: InlinePattern[] = [
  { kind: "code", re: /`([^`\n]+)`/ },
  { kind: "math", re: /\$([^$\n]+)\$/ },
  { kind: "mark", re: /\[\[(重点|易错|结论)\|([^\]]+)\]\]/ },
  { kind: "strong", re: /\*\*([^*\n]+)\*\*/ },
  { kind: "em", re: /(?<!\*)\*([^*\n]+)\*(?!\*)/ },
  { kind: "del", re: /~~([^~\n]+)~~/ },
  { kind: "underline", re: /\+\+([^+\n]+)\+\+/ },
  { kind: "wavy", re: /\^\^([^^\n]+)\^\^/ },
  { kind: "link", re: /\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/ },
];

function renderMath(code: string, key: string) {
  let html: string | null = null;
  try {
    html = katex.renderToString(code, {
      displayMode: false,
      throwOnError: false,
      strict: "ignore",
      output: "htmlAndMathml",
      errorColor: "#b42318",
    });
  } catch {
    html = null;
  }
  if (!html) {
    return (
      <code key={key} className="rounded bg-[var(--zx-panel-2)] px-1 py-0.5 text-[0.92em]">
        {code}
      </code>
    );
  }
  // eslint-disable-next-line react/no-danger
  return <span key={key} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** 把一段文本按行内语法拆成 React 节点；强调类语法内部递归处理（允许套公式） */
export function renderInline(source: string, keyBase = "i"): ReactNode[] {
  const nodes: ReactNode[] = [];
  let rest = source;
  let counter = 0;

  while (rest) {
    let earliest: { index: number; match: RegExpExecArray; pattern: InlinePattern } | null = null;

    for (const pattern of INLINE) {
      const match = pattern.re.exec(rest);
      if (match && (!earliest || match.index < earliest.index)) {
        earliest = { index: match.index, match, pattern };
      }
    }

    if (!earliest) {
      nodes.push(<Fragment key={`${keyBase}-t${counter++}`}>{rest}</Fragment>);
      break;
    }

    const { index, match, pattern } = earliest;
    if (index > 0) {
      nodes.push(<Fragment key={`${keyBase}-t${counter++}`}>{rest.slice(0, index)}</Fragment>);
    }

    const key = `${keyBase}-${pattern.kind}-${counter++}`;
    const content = match[1] ?? "";
    const inner = () => renderInline(match[2] ?? match[1] ?? "", `${key}-in`);

    switch (pattern.kind) {
      case "strong":
        nodes.push(<strong key={key} className="font-semibold text-[var(--zx-ink)]">{inner()}</strong>);
        break;
      case "em":
        nodes.push(<em key={key}>{inner()}</em>);
        break;
      case "del":
        nodes.push(<del key={key} className="text-[var(--zx-ink-3)]">{inner()}</del>);
        break;
      case "underline":
        nodes.push(<u key={key} className="zx-underline">{inner()}</u>);
        break;
      case "wavy":
        nodes.push(<span key={key} className="zx-wavy">{inner()}</span>);
        break;
      case "code":
        nodes.push(<code key={key} className="zx-inline-code">{content}</code>);
        break;
      case "math":
        nodes.push(renderMath(content, key));
        break;
      case "mark":
        nodes.push(
          <mark key={key} className="zx-study-mark" data-tone={match[1]} title={match[1]}>
            {renderInline(match[2] ?? "", `${key}-mark`)}
          </mark>,
        );
        break;
      case "link":
        nodes.push(
          <a key={key} href={match[2]} target="_blank" rel="noreferrer noopener" className="zx-link">
            {match[1]}
          </a>,
        );
        break;
      default:
        nodes.push(<Fragment key={key}>{match[0]}</Fragment>);
    }

    rest = rest.slice(index + match[0].length);
  }

  return nodes;
}

/* ------------------------------------------------------------------ 块级 */

function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  const [copied, setCopied] = useState(false);
  const tokens = useMemo(() => highlight(code, lang), [code, lang]);

  return (
    <div className="zx-code-block">
      <div className="zx-code-head">
        <span>{lang || "code"}</span>
        <button
          type="button"
          className="zx-code-copy"
          aria-label="复制代码"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(code);
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            } catch {
              /* 忽略剪贴板失败 */
            }
          }}
        >
          <RiFileCopyLine className="size-3.5" aria-hidden />
          {copied ? "已复制" : "复制"}
        </button>
      </div>
      <pre>
        <code>
          {tokens.map((token, index) => (
            <span key={index} className={`zx-tok-${token.type}`}>
              {token.text}
            </span>
          ))}
        </code>
      </pre>
    </div>
  );
}

function ListBlock({ block }: { block: Extract<MarkdownBlock, { kind: "list" }> }) {
  const Tag = block.ordered ? "ol" : "ul";
  return (
    <Tag className={cx("zx-md-list", block.ordered ? "is-ordered" : "is-bullet")}>
      {block.items.map((item, index) => (
        <li key={index} style={{ marginInlineStart: `${item.depth * 18}px` }}>
          {renderInline(item.text, `li-${index}`)}
        </li>
      ))}
    </Tag>
  );
}

function TableBlock({ block }: { block: Extract<MarkdownBlock, { kind: "table" }> }) {
  return (
    <div className="zx-md-table-wrap">
      <table className="zx-md-table">
        <thead>
          <tr>
            {block.header.map((cell, index) => (
              <th key={index} style={{ textAlign: block.align[index] ?? "left" }}>
                {renderInline(cell, `th-${index}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {row.map((cell, index) => (
                <td key={index} style={{ textAlign: block.align[index] ?? "left" }}>
                  {renderInline(cell, `td-${rowIndex}-${index}`)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export interface MarkdownTextProps {
  text: string;
  streaming?: boolean;
  className?: string;
}

export function MarkdownText({ text, streaming = false, className }: MarkdownTextProps) {
  const blocks = parseMarkdown(text);

  return (
    <div className={cx("zx-md", className)} data-streaming={streaming || undefined}>
      {blocks.map((block, index) => {
        switch (block.kind) {
          case "heading": {
            const Tag = `h${block.level}` as "h1" | "h2" | "h3" | "h4";
            return (
              <Tag key={index} className={`zx-md-h zx-md-h${block.level}`}>
                {renderInline(block.text, `h-${index}`)}
              </Tag>
            );
          }
          case "paragraph":
            return (
              <p key={index} className="zx-md-p">
                {block.lines.map((line, lineIndex) => (
                  <Fragment key={lineIndex}>
                    {lineIndex > 0 && <br />}
                    {renderInline(line, `p-${index}-${lineIndex}`)}
                  </Fragment>
                ))}
              </p>
            );
          case "list":
            return <ListBlock key={index} block={block} />;
          case "quote":
            return (
              <blockquote key={index} className="zx-md-quote">
                {renderInline(block.lines.join("\n"), `q-${index}`)}
              </blockquote>
            );
          case "table":
            return <TableBlock key={index} block={block} />;
          case "code":
            return <CodeBlock key={index} code={block.code} lang={block.lang} />;
          case "math":
            return (
              <div key={index} className="zx-math-display my-4 overflow-x-auto rounded-xl border border-[var(--zx-line)] bg-[var(--zx-panel)] px-4 py-4 text-center">
                {renderMathBlock(block.code)}
              </div>
            );
          case "hr":
            return <hr key={index} className="zx-md-hr" />;
          default:
            return null;
        }
      })}
    </div>
  );
}

function renderMathBlock(code: string) {
  try {
    const html = katex.renderToString(code, {
      displayMode: true,
      throwOnError: false,
      strict: "ignore",
      output: "htmlAndMathml",
      errorColor: "#b42318",
    });
    // eslint-disable-next-line react/no-danger
    return <div className="zx-math-equation" dangerouslySetInnerHTML={{ __html: html }} />;
  } catch {
    return <pre className="text-left text-[12px]">{code}</pre>;
  }
}

/** 只渲染行内语法，用于表格单元、卡片标题等单行场景 */
export function InlineMarkdown({ text }: { text: string }) {
  return <>{renderInline(text)}</>;
}
