"use client";

import { useState } from "react";
import { RiCloseLine } from "@remixicon/react";

import { Button } from "@/components/base/buttons/button";
import { Chip } from "@/components/base/badges/chip";
import { Drawer } from "@/components/base/drawer/drawer";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { LibraryPanel } from "@/components/zhixu/library-panel";
import type { NoteReference } from "@/components/zhixu/local-notes";
import type { LocalLibrary } from "@/components/zhixu/use-local-library";

export type LibraryTab = "notes" | "wrong";

const WRONG = [
  {
    title: "求 y = x² 在 x = 2 处的切线方程",
    tag: "切线方程",
    reason: "把斜率算成了 2，实际应为 2x₀ = 4",
  },
  {
    title: "判断 f(x) = |x| 在 x = 0 是否可导",
    tag: "左右导数",
    reason: "只算了右导数，漏了左导数",
  },
  {
    title: "求 y = sin(2x) 的导数",
    tag: "复合函数",
    reason: "漏乘内层导数 2",
  },
];

export function LibraryDrawer({
  isOpen,
  onOpenChange,
  onQuote,
  onPractice,
  library,
  defaultTab,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onQuote: (reference: NoteReference) => void;
  onPractice: (prompt: string) => void;
  library: LocalLibrary;
  defaultTab: LibraryTab;
}) {
  const [tab, setTab] = useState<LibraryTab>(defaultTab);

  return (
    <Drawer
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      placement="end"
      size="md"
      aria-label="学习资料"
      className="rounded-2xl border border-[var(--zx-line)] bg-[var(--zx-panel)]"
    >
      <div className="flex h-full min-h-0 flex-col">
        <header className="flex items-center justify-between gap-3 px-5 pb-2 pt-4">
          <h2 className="text-[16px] font-semibold text-[var(--zx-ink)]">学习资料</h2>
          <Button variant="ghost" size="small" iconOnly aria-label="关闭学习资料" leadingIcon={RiCloseLine} className="zx-icon-button" onClick={() => onOpenChange(false)} />
        </header>

        <div className="border-b border-[var(--zx-line)] px-5 pb-3">
          <SegmentedControl
            aria-label="资料类型"
            selectedKeys={[tab]}
            onSelectionChange={(keys) => {
              if (keys.has("notes")) setTab("notes");
              if (keys.has("wrong")) setTab("wrong");
            }}
            className="zx-segmented flex w-full"
          >
            <SegmentedControlItem id="notes" className="zx-segment flex-1">知识库</SegmentedControlItem>
            <SegmentedControlItem id="wrong" className="zx-segment flex-1">错题示例</SegmentedControlItem>
          </SegmentedControl>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {tab === "notes" ? (
            <LibraryPanel library={library} onQuote={onQuote} />
          ) : (
            <ul className="flex flex-col gap-2.5">
              {WRONG.map((item) => (
                <li key={item.title} className="rounded-xl border border-[var(--zx-line)] p-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[13px] leading-snug text-[var(--zx-ink)]">{item.title}</p>
                    <Chip variant="subtle" color="neutral" className="zx-status-tag shrink-0" data-tone="review">{item.tag}</Chip>
                  </div>
                  <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--zx-ink-3)]">错因：{item.reason}</p>
                  <div className="mt-2 flex justify-end">
                    <Button variant="secondary" size="xs" onClick={() => onPractice("我想重练这道题：" + item.title + "。请先给提示。")}>
                      重练这道
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Drawer>
  );
}
