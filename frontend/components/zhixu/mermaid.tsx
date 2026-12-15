"use client";

import { useEffect, useId, useRef, useState } from "react";

interface MermaidProps {
  code: string;
  className?: string;
  activeStep?: number;
}

/**
 * Mermaid 流程图。
 * - 动态 import，mermaid 只在真正出现图时才加载（约 500KB，不进首屏）
 * - 主题用 .dark 的 class 判断，切换主题时重新渲染
 * - 语法错误时保留原文，方便作者改
 */
export function Mermaid({ code, className, activeStep }: MermaidProps) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [svg, setSvg] = useState("");
  const [error, setError] = useState("");
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;

    async function render() {
      const dark = document.documentElement.classList.contains("dark");
      try {
        const mermaid = (await import("mermaid")).default;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: dark ? "dark" : "base",
          fontFamily:
            'Inter, "Noto Sans SC", -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif',
          flowchart: { htmlLabels: true, curve: "basis", padding: 12, useMaxWidth: true },
          themeVariables: dark
            ? {
                background: "#151514",
                primaryColor: "#1f2430",
                primaryTextColor: "#f1f0eb",
                primaryBorderColor: "#3a3f4b",
                lineColor: "#8a8f98",
                secondaryColor: "#1d1d1b",
                tertiaryColor: "#1d1d1b",
                fontSize: "14px",
              }
            : {
                background: "#ffffff",
                primaryColor: "#eef2fe",
                primaryTextColor: "#17181a",
                primaryBorderColor: "#c7d2fe",
                lineColor: "#8b8f99",
                secondaryColor: "#f3f2ee",
                tertiaryColor: "#f8f7f4",
                fontSize: "14px",
              },
        });
        const { svg: out } = await mermaid.render(`mmd-${id}`, code.trim());
        if (!cancelled) {
          setSvg(out);
          setError("");
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "流程图渲染失败");
      }
    }

    render();

    // 主题切换后重画：mermaid 不读 CSS 变量，只能重新 render
    const observer = new MutationObserver(() => render());
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [code, id]);

  useEffect(() => {
    if (activeStep === undefined) return;
    const nodes = hostRef.current?.querySelectorAll<SVGElement>("g.node");
    if (!nodes) return;
    for (const node of nodes) {
      const state = [...node.classList].find((name) => name.startsWith("cue-step-"));
      const index = state ? Number(state.slice("cue-step-".length)) : -1;
      if (index >= 0) node.dataset.cueStep = index === activeStep ? "current" : index < activeStep ? "visited" : "upcoming";
    }
  }, [activeStep, svg]);

  if (error) {
    return (
      <pre className="overflow-x-auto rounded-xl bg-[var(--zx-panel-2)] p-3 text-[12px] leading-relaxed text-[var(--zx-ink-2)]">
        {code}
      </pre>
    );
  }

  return (
    <div
      ref={hostRef}
      className={className ?? "flex justify-center overflow-x-auto [&_svg]:h-auto [&_svg]:max-w-full"}
      data-cue-walkthrough={activeStep !== undefined || undefined}
      // mermaid 输出的 SVG 由库负责转义（securityLevel: strict）
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
