"use client";

import { useEffect, useRef, useState } from "react";
import {
  RiAddLine,
  RiArrowUpLine,
  RiCloseLine,
  RiImageLine,
  RiStopLine,
} from "@remixicon/react";

import { ComposerLoader } from "@/components/application/composer-loader/composer-loader";
import { Button } from "@/components/base/buttons/button";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import type { NoteReference } from "@/components/zhixu/local-notes";
import { MODES, PLACEHOLDER, type Mode } from "@/components/zhixu/types";
import { cx } from "@/utils/cx";

/** 一张已选中的图片。dataUrl 直接随消息发给后端。 */
export interface Attachment {
  id: string;
  name: string;
  /** 图片的 data URL；非图片文件时为空。 */
  dataUrl?: string;
  /** 非图片文件（课件 PDF 等）时保留类型，用于显示图标。 */
  mime: string;
  size: number;
  file?: File;
}

const MAX_ATTACHMENTS = 4;
const MAX_SIZE = 8 * 1024 * 1024;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const DOC_TYPES = ["application/pdf", "text/markdown", "text/plain"];

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function readAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("读取失败"));
    reader.readAsDataURL(file);
  });
}

interface ComposerProps {
  value: string;
  onChange: (v: string) => void;
  mode: Mode;
  onModeChange: (m: Mode) => void;
  onSend: () => void;
  onStop?: () => void;
  streaming: boolean;
  initializing?: boolean;
  placeholder?: string;
  showModes?: boolean;
  reference?: NoteReference;
  onRemoveReference?: () => void;
  onOpenLibrary?: () => void;
  /** 已选中的附件。 */
  attachments?: Attachment[];
  onAttachmentsChange?: (next: Attachment[]) => void;
  directUpload?: boolean;

}

const LOADER_COLORS: [string, string, string, string] = ["#687bd1", "#90acf3", "#8bc5b4", "#a0a7ee"];

export function Composer({
  value,
  onChange,
  mode,
  onModeChange,
  onSend,
  onStop,
  streaming,
  initializing = false,
  placeholder,
  showModes = true,
  reference,
  onRemoveReference,
  onOpenLibrary,
  attachments = [],
  onAttachmentsChange,
  directUpload = false,
}: ComposerProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [value]);

  const empty = value.trim().length === 0;
  const busy = streaming || initializing;
  const canAttach = Boolean(onAttachmentsChange);

  async function addFiles(files: FileList | File[]) {
    if (!onAttachmentsChange) return;
    setError("");
    const incoming: Attachment[] = [];
    for (const file of Array.from(files)) {
      if (attachments.length + incoming.length >= (directUpload ? 1 : MAX_ATTACHMENTS)) {
        setError(directUpload ? "每轮可上传一个附件" : `一次最多 ${MAX_ATTACHMENTS} 个附件`);
        break;
      }
      const limit = directUpload ? (file.type.startsWith("image/") ? 6 : 10) * 1024 * 1024 : MAX_SIZE;
      if (file.size > limit) {
        setError(`${file.name} 超过 ${limit / 1024 / 1024} MB`);
        continue;
      }
      const isImage = IMAGE_TYPES.includes(file.type) && (!directUpload || file.type !== "image/gif");
      const isDoc = DOC_TYPES.includes(file.type) || /\.(md|txt|pdf)$/i.test(file.name)
        || (directUpload && /\.(docx|pptx)$/i.test(file.name));
      if (!isImage && !isDoc) {
        setError(`${file.name} 的格式不支持`);
        continue;
      }
      try {
        incoming.push({
          id: `${file.name}-${file.size}-${file.lastModified}`,
          name: file.name,
          mime: file.type || (isImage ? "image/png" : "application/octet-stream"),
          size: file.size,
          file: directUpload ? file : undefined,
          dataUrl: isImage ? await readAsDataUrl(file) : undefined,
        });
      } catch {
        setError(`${file.name} 读取失败`);
      }
    }
    if (incoming.length) onAttachmentsChange([...attachments, ...incoming]);
  }

  const removeAttachment = (id: string) => {
    onAttachmentsChange?.(attachments.filter((item) => item.id !== id));
  };

  return (
    <div className="relative">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 -top-6 h-6 bg-gradient-to-t from-[var(--zx-page)] to-transparent"
      />
      {reference && (
        <div className="relative mb-2 flex items-start gap-1 rounded-xl border border-[var(--zx-line)] bg-[var(--zx-panel)] p-1.5">
          <details className="min-w-0 flex-1 px-1.5 py-1">
            <summary className="cursor-pointer truncate text-[12.5px] font-medium text-[var(--zx-positive)]">
              引用摘录 · {reference.title}
            </summary>
            <p className="mt-1.5 max-h-28 overflow-y-auto whitespace-pre-wrap text-[12px] leading-relaxed text-[var(--zx-ink-2)] [overflow-wrap:anywhere]">
              {reference.text}
            </p>
          </details>
          <Button
            variant="ghost"
            size="xs"
            iconOnly
            aria-label="移除引用摘录"
            leadingIcon={RiCloseLine}
            className="zx-icon-button"
            onClick={onRemoveReference}
          />
        </div>
      )}

      {/* 附件预览：图片给缩略图，文档给图标卡 */}
      {attachments.length > 0 && (
        <ul className="relative mb-2 flex flex-wrap gap-2">
          {attachments.map((item) => (
            <li
              key={item.id}
              className="group relative overflow-hidden rounded-xl border border-[var(--zx-line)] bg-[var(--zx-panel)]"
            >
              {item.dataUrl ? (
                <img
                  src={item.dataUrl}
                  alt={item.name}
                  className="block size-20 object-cover"
                />
              ) : (
                <div className="flex size-20 flex-col items-center justify-center gap-1 px-1.5 text-center">
                  <RiImageLine className="size-5 text-[var(--zx-icon)]" aria-hidden />
                  <span className="w-full truncate text-[10.5px] text-[var(--zx-ink-2)]">{item.name}</span>
                  <span className="text-[10px] text-[var(--zx-ink-3)]">{formatSize(item.size)}</span>
                </div>
              )}
              <button
                type="button"
                onClick={() => removeAttachment(item.id)}
                aria-label={`移除 ${item.name}`}
                className="absolute right-1 top-1 grid size-5 place-items-center rounded-full bg-[var(--zx-ink)]/70 text-white opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
              >
                <RiCloseLine className="size-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}

      {error && (
        <p role="alert" className="relative mb-2 px-1 text-[11.5px] text-[var(--zx-review)]">{error}</p>
      )}

      <ComposerLoader
        active={busy}
        colors={LOADER_COLORS}
        radius={27}
        surface={false}
        className={cx(
          "zx-composer transition-colors",
          busy && "zx-composer-active",
          dragging && "ring-2 ring-[var(--zx-accent)]",
        )}
      >
        <div
          aria-busy={busy}
          className="flex items-end gap-2 px-[7px] py-[7px]"
          onDragOver={(event) => {
            if (!canAttach) return;
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            if (!canAttach) return;
            event.preventDefault();
            setDragging(false);
            if (event.dataTransfer.files?.length) void addFiles(event.dataTransfer.files);
          }}
        >
          {onOpenLibrary && (
            <Button
              variant="ghost"
              size="medium"
              iconOnly
              aria-label="打开本地知识库"
              title="引用本地资料"
              leadingIcon={RiAddLine}
              className="zx-icon-button rounded-full"
              onClick={onOpenLibrary}
            />
          )}

          {canAttach && (
            <>
              <input
                ref={fileRef}
                type="file"
                multiple={!directUpload}
                accept={directUpload ? "image/png,image/jpeg,image/webp,.pdf,.md,.txt,.docx,.pptx"
                  : [...IMAGE_TYPES, ...DOC_TYPES, ".md", ".txt", ".pdf"].join(",")}
                className="sr-only"
                aria-label="选择图片或课件"
                onChange={(event) => {
                  if (event.target.files?.length) void addFiles(event.target.files);
                  // 允许重复选同一个文件
                  event.target.value = "";
                }}
              />
              <Button
                variant="ghost"
                size="medium"
                iconOnly
                aria-label="上传图片或课件"
                title="上传图片或课件（也可拖入、Ctrl+V 粘贴截图）"
                leadingIcon={RiImageLine}
                className="zx-icon-button rounded-full"
                onClick={() => fileRef.current?.click()}
              />
            </>
          )}

          <textarea
            ref={ref}
            rows={1}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if ((!empty || attachments.length > 0) && !busy) onSend();
              }
            }}
            onPaste={(event) => {
              // 截图粘贴：课件截图、板书照片直接 Ctrl+V 进来
              if (!canAttach) return;
              const files = Array.from(event.clipboardData.files);
              if (files.length) {
                event.preventDefault();
                void addFiles(files);
              }
            }}
            placeholder={placeholder ?? PLACEHOLDER[mode]}
            aria-label="给CUE发消息"
            className="block max-h-[200px] min-h-9 min-w-0 flex-1 resize-none bg-transparent py-1.5 text-[15px] leading-6 text-[var(--zx-ink)] outline-none placeholder:text-[var(--zx-ink-3)]"
          />

          {streaming ? (
            <Button
              variant="secondary"
              size="medium"
              iconOnly
              aria-label="停止生成"
              leadingIcon={RiStopLine}
              onClick={onStop}
              className="rounded-full"
            />
          ) : (
            <Button
              variant="primary"
              size="medium"
              iconOnly
              aria-label="发送"
              leadingIcon={RiArrowUpLine}
              onClick={onSend}
              disabled={(empty && attachments.length === 0) || busy}
              className="zx-send-button rounded-full"
            />
          )}
        </div>
      </ComposerLoader>

      <div role="status" className="sr-only">
        {initializing ? "正在准备建档" : streaming ? "CUE正在回复" : ""}
      </div>
      {showModes && (
        <div className="mt-2 flex min-w-0 items-center justify-between gap-2 px-1">
          <SegmentedControl
            aria-label="学习模式"
            selectedKeys={[mode]}
            onSelectionChange={(keys) => {
              const next = MODES.find((option) => keys.has(option));
              if (next) onModeChange(next);
            }}
            className="zx-segmented flex shrink-0"
          >
            {MODES.map((option) => (
              <SegmentedControlItem key={option} id={option} className="zx-segment px-2 py-0.5 sm:px-2.5">
                {option}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
          <span className="hidden shrink-0 text-[11px] text-[var(--zx-ink-3)] md:block">
            Enter 发送 · Shift+Enter 换行
          </span>
        </div>
      )}
    </div>
  );
}
