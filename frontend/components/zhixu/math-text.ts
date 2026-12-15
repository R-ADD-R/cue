const MARK_TYPES = ["重点", "易错", "结论"] as const;
type MarkType = (typeof MARK_TYPES)[number];

export type MathTextPart =
  | { kind: "text" | "inline" | "display" | "code" | "code-block"; value: string }
  | { kind: "mark"; value: string; tone: MarkType };

function escaped(text: string, index: number) {
  let count = 0;
  while (index > 0 && text[--index] === "\\") count++;
  return count % 2 === 1;
}

function closingIndex(text: string, from: number, token: string) {
  const lineEnd = token === "$" ? text.indexOf("\n", from) : -1;
  const backticks = token.startsWith("\x60");

  for (let index = text.indexOf(token, from); index !== -1; index = text.indexOf(token, index + token.length)) {
    if (lineEnd >= 0 && index > lineEnd) break;
    if (escaped(text, index)) continue;
    if (token === "$" && text.startsWith("$$", index)) break;
    if (token === "$" && /\d/.test(text[index + 1] ?? "")) continue;
    if (backticks && (text[index - 1] === "\x60" || text[index + token.length] === "\x60")) continue;
    return index;
  }
  return -1;
}

export function splitMathText(text: string, streaming = false, marks = true): MathTextPart[] {
  const parts: MathTextPart[] = [];
  let cursor = 0;

  function add(kind: Exclude<MathTextPart["kind"], "mark">, value: string) {
    if (value) parts.push({ kind, value });
  }

  for (const marker of text.matchAll(/\x60+|^ {0,3}~{3,}|\$\$|\$|\\\[|\\\(|\[\[/gm)) {
    const [open] = marker;
    const start = marker.index;
    if (start < cursor || escaped(text, start)) continue;
    const from = start + open.length;
    if (open === "[[") {
      if (!marks) continue;
      const line = text.slice(from).split(/\r?\n/, 1)[0];
      const tone = MARK_TYPES.find((type) => line.startsWith(type + "|"));
      const end = tone ? closingIndex(line, tone.length + 1, "]]") : -1;
      if (tone && end >= 0) {
        add("text", text.slice(cursor, start));
        const value = line.slice(tone.length + 1, end);
        if (value.trim()) parts.push({ kind: "mark", tone, value });
        cursor = from + end + 2;
      } else if (streaming && from + line.length === text.length &&
        (tone || MARK_TYPES.some((type) => (type + "|").startsWith(line)))) {
        add("text", text.slice(cursor, start));
        return parts;
      }
      continue;
    }

    const fence = open.trimStart();
    const isCode = fence.startsWith("\x60") || fence.startsWith("~");
    const close = open === "\\[" ? "\\]" : open === "\\(" ? "\\)" : fence;
    const end = closingIndex(text, from, close);
    const display = open === "$$" || open === "\\[";

    if (end === -1) {
      const tail = text.slice(from);
      const fenced = isCode && fence.length >= 3;
      const mathFence = fenced && /^(math|latex)[ \t]*(?:\r?\n|$)/i.test(tail);
      const currency = /^\d+(?:[.,]\d+)?(?:\s|[.,，。；]|$)/.test(tail);
      const pendingInline = open === "$" && !currency && !/[\n$]/.test(tail);

      if (streaming && (display || mathFence || open === "\\(" || pendingInline)) {
        add("text", text.slice(cursor, start));
        return parts;
      }
      if (display || mathFence || open === "\\(") {
        const content = (mathFence ? tail.replace(/^[^\r\n]*(?:\r?\n|$)/, "") : tail).trim();
        const nextParagraph = /\r?\n[ \t]*\r?\n/.exec(content);
        const endOfFormula = nextParagraph?.index ?? content.length;
        add("text", text.slice(cursor, start));
        add(display || mathFence ? "display" : "inline", content.slice(0, endOfFormula).trim());
        if (nextParagraph) parts.push(...splitMathText(content.slice(endOfFormula + nextParagraph[0].length), false, marks));
        return parts;
      }
      if (fenced) {
        add("text", text.slice(cursor, start));
        add("code-block", tail.replace(/^[^\r\n]*(?:\r?\n|$)/, "").trimEnd());
        return parts;
      }
      continue;
    }

    const value = text.slice(from, end);
    add("text", text.slice(cursor, start));
    if (isCode) {
      const mathFence = fence.length >= 3 && /^(math|latex)[ \t]*\r?\n/i.test(value);
      if (mathFence) {
        add("display", value.replace(/^[^\r\n]*\r?\n/, "").trim());
      } else if (fence.length >= 3 && value.includes("\n")) {
        add("code-block", value.replace(/^[^\r\n]*\r?\n/, "").trimEnd());
      } else {
        add("code", value);
      }
    } else {
      add(display ? "display" : "inline", value.trim());
    }
    cursor = end + close.length;
  }

  add("text", text.slice(cursor));
  return parts;
}
