import type { Metadata } from "next";

import "@/styles/globals.css";
import "katex/dist/katex.min.css";
import "./zhixu.css";
import "./connected.css";

export const metadata: Metadata = {
  title: "CUE",
  description: "个性化可视化 AI 家教智能体 —— 学习对话界面",
};

// 首帧前恢复深色模式，避免刷新时先亮后暗。
// ?theme=dark / ?theme=light 会写入存储，方便演示和截深色图。
const themeScript = `try{var p=new URLSearchParams(location.search).get("theme");if(p==="dark"||p==="light"){localStorage.setItem("boardui:theme",p)}if(localStorage.getItem("boardui:theme")==="dark"){document.documentElement.classList.add("dark")}}catch(e){}`;

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@500;600&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-dvh bg-[var(--zx-page)] text-[var(--zx-ink)] antialiased">
        {children}
      </body>
    </html>
  );
}
