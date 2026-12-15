"use client";

import katex from "katex";
import { useMemo } from "react";

/**
 * SVG 里的 KaTeX 标注。
 *
 * plot.tsx 原来的轴标签（x、y）、Δx/Δy、刻度数字都是 SVG <text> + italic，
 * 排版很粗糙：负号和数字挤在一起、Δ 不是真的希腊字母大写、上下标没法写。
 * 但 KaTeX 输出的是 HTML（<span> + CSS），不能直接塞进 <svg>，所以用
 * <foreignObject> 承载。
 *
 * 关键约束：
 * - foreignObject 需要显式宽高，否则内容会被裁掉。宽度按内容估，够用即可；
 * - 必须用 style 里的 transform 定位，因为 SVG 元素的 CSS transform-origin
 *   行为和 HTML 不同；
 * - 解析失败退回纯文本，不让整张图崩掉。
 */

interface SvgTexProps {
  /** LaTeX 代码。 */
  code: string;
  /** 左上角像素坐标（SVG 坐标系）。 */
  x: number;
  y: number;
  /** 锚点：文字相对 (x, y) 的对齐方式。 */
  anchor?: "start" | "middle" | "end";
  /** 垂直对齐。 */
  baseline?: "top" | "middle" | "bottom";
  /** 字号（像素）。 */
  fontSize?: number;
  /** 颜色，CSS 变量或色值。 */
  color?: string;
  /** 描边颜色，用来在曲线/网格上垫一层底色，避免文字被线条穿过。 */
  halo?: string;
  className?: string;
}

/** 估算 KaTeX 渲染后的像素宽度，用于 foreignObject 的 width。 */
function estimateWidth(code: string, fontSize: number): number {
  // 经验值：每个字符约 0.55em，LaTeX 命令按 2 字符算
  const stripped = code.replace(/\\[a-zA-Z]+/g, "xx").replace(/[{}]/g, "");
  return Math.max(fontSize * 1.2, stripped.length * fontSize * 0.58);
}

export function SvgTex({
  code,
  x,
  y,
  anchor = "middle",
  baseline = "middle",
  fontSize = 12,
  color = "currentColor",
  halo,
  className,
}: SvgTexProps) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(code, {
        displayMode: false,
        throwOnError: true,
        strict: "ignore",
        output: "html",
      });
    } catch {
      return null;
    }
  }, [code]);

  const width = estimateWidth(code, fontSize);
  const height = fontSize * 1.6;

  // foreignObject 的 (x, y) 是左上角，按锚点换算
  const left = anchor === "middle" ? x - width / 2 : anchor === "end" ? x - width : x;
  const top = baseline === "middle" ? y - height / 2 : baseline === "bottom" ? y - height : y;

  return (
    <foreignObject x={left} y={top} width={width} height={height} className={className} style={{ overflow: "visible" }}>
      <div
        // 内部用 flex 精确对齐，避免 baseline 在不同浏览器下偏移
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: baseline === "middle" ? "center" : baseline === "bottom" ? "flex-end" : "flex-start",
          justifyContent: anchor === "middle" ? "center" : anchor === "end" ? "flex-end" : "flex-start",
          fontSize: `${fontSize}px`,
          lineHeight: 1,
          color,
          whiteSpace: "nowrap",
          // text-shadow 做描边效果，比 SVG stroke 更适合 HTML 文字
          textShadow: halo
            ? `0 0 2px ${halo}, 0 0 2px ${halo}, 0 0 3px ${halo}, 0 0 3px ${halo}`
            : undefined,
          pointerEvents: "none",
        }}
        aria-hidden
        dangerouslySetInnerHTML={html ? { __html: html } : undefined}
      >
        {html ? undefined : <span>{code}</span>}
      </div>
    </foreignObject>
  );
}

/**
 * 轴标签专用：带轴名的 KaTeX 标注，例如 x、y、f(x)。
 * 单独包一层是因为轴标签位置固定在轴末端，需要跟着轴走。
 */
export function AxisLabel({
  code,
  x,
  y,
  anchor,
  baseline,
  color,
  halo,
}: {
  code: string;
  x: number;
  y: number;
  anchor?: "start" | "middle" | "end";
  baseline?: "top" | "middle" | "bottom";
  color?: string;
  halo?: string;
}) {
  return <SvgTex code={code} x={x} y={y} anchor={anchor} baseline={baseline} fontSize={13} color={color} halo={halo} />;
}
