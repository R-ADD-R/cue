"use client";

import { useState } from "react";
import { RiFileCopyLine, RiPencilLine } from "@remixicon/react";

import { Button } from "@/components/base/buttons/button";
import { Chip } from "@/components/base/badges/chip";
import type { UserProfile } from "@/components/zhixu/profile";

interface UserMdCardProps {
  profile: UserProfile;
  markdown: string;
  onEdit?: () => void;
}

const FIELDS: { key: keyof UserProfile; label: string }[] = [
  { key: "name", label: "称呼" },
  { key: "education", label: "学历" },
  { key: "grade", label: "年级" },
  { key: "major", label: "专业 / 选科" },
  { key: "preference", label: "讲解偏好" },
  { key: "foundation", label: "知识功底" },
];

/** 建档完成后落在对话里的 USER.md 卡片 */
export function UserMdCard({ profile, markdown, onEdit }: UserMdCardProps) {
  const [showMd, setShowMd] = useState(false);
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* 无剪贴板权限时忽略 */
    }
  }

  return (
    <section className="overflow-hidden rounded-[var(--zx-radius-card)] border border-[var(--zx-line)] bg-[var(--zx-panel)]">
      <header className="flex items-center justify-between gap-3 border-b border-[var(--zx-line)] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <p className="font-serif text-[13px] font-semibold text-[var(--zx-ink)]">USER.md</p>
          <Chip variant="subtle" color="blue">
            已保存
          </Chip>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="xs"
            leadingIcon={RiFileCopyLine}
            onClick={copy}
          >
            {copied ? "已复制" : "复制 Markdown"}
          </Button>
          {onEdit && (
            <Button variant="ghost" size="xs" leadingIcon={RiPencilLine} onClick={onEdit}>
              编辑
            </Button>
          )}
        </div>
      </header>

      <div className="grid grid-cols-2 gap-x-6 gap-y-3 px-4 py-3.5 sm:grid-cols-3">
        {FIELDS.map((f) => (
          <div key={f.key}>
            <p className="text-[10.5px] text-[var(--zx-ink-3)]">{f.label}</p>
            <p className="mt-0.5 text-[13px] text-[var(--zx-ink)]">{profile[f.key] || "未填写"}</p>
          </div>
        ))}
      </div>

      {showMd && (
        <pre className="max-h-64 overflow-auto border-t border-[var(--zx-line)] bg-[var(--zx-panel-2)] px-4 py-3 text-[11.5px] leading-relaxed text-[var(--zx-ink-2)]">
          {markdown}
        </pre>
      )}

      <footer className="flex items-center justify-between border-t border-[var(--zx-line)] px-4 py-2">
        <button
          type="button"
          onClick={() => setShowMd((v) => !v)}
          className="text-[11.5px] text-[var(--zx-ink-3)] hover:text-[var(--zx-ink)]"
        >
          {showMd ? "收起 Markdown" : "查看 Markdown"}
        </button>
        <span className="text-[11px] text-[var(--zx-ink-3)]">之后的回答都会参考这份档案</span>
      </footer>
    </section>
  );
}
