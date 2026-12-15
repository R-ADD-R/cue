"use client";

import { useDeferredValue, useId, useRef, useState } from "react";
import {
  RiArrowDownSLine,
  RiBookShelfLine,
  RiCloseLine,
  RiFileTextLine,
  RiFolderOpenLine,
  RiLinkUnlink,
  RiQuillPenLine,
  RiRefreshLine,
  RiUpload2Line,
} from "@remixicon/react";

import { Button } from "@/components/base/buttons/button";
import { Chip } from "@/components/base/badges/chip";
import { ProgressBar } from "@/components/base/progress/progress";
import { SearchField } from "@/components/base/search-field/search-field";
import { NOTE_EXTENSIONS, NOTE_FORMATS, matchesNote, noteExcerpt, type NoteReference } from "@/components/zhixu/local-notes";
import type { LocalLibrary } from "@/components/zhixu/use-local-library";
import { cx } from "@/utils/cx";

export function LibraryPanel({
  library,
  onQuote,
  className,
}: {
  library: LocalLibrary;
  onQuote: (reference: NoteReference) => void;
  className?: string;
}) {
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const { notes, busy, progress, error, folderAvailable, folderName } = library;
  const matching = notes.filter((note) => matchesNote(note, deferredQuery));
  const visible = showAll ? matching : matching.slice(0, 4);

  return (
    <section aria-labelledby={titleId} className={cx("min-w-0", className)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="zx-icon-tile size-9" data-tone="positive" aria-hidden>
            <RiBookShelfLine className="size-5" />
          </span>
          <h2 id={titleId} className="text-[16px] font-semibold text-[var(--zx-ink)]">本地知识库</h2>
        </div>
        <input
          type="file"
          multiple
          hidden
          aria-label="选择本地资料"
          ref={fileInput}
          accept={NOTE_EXTENSIONS.join(",")}
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = "";
            if (files.length) void library.importFiles(files);
          }}
        />
        <Button variant="secondary" size="small" leadingIcon={RiUpload2Line} disabled={busy} onClick={() => fileInput.current?.click()}>
          导入资料
        </Button>
      </div>

      <SearchField
        fieldClassName="zx-workspace-search"
        aria-label="搜索本地资料"
        placeholder="搜索资料名称或正文"
        clearLabel="清空资料搜索"
        shape="rounded"
        value={query}
        onChange={(value) => { setQuery(value); setShowAll(false); }}
        isLoading={deferredQuery !== query}
        className="mt-4"
      />

      {folderName ? (
        <div className="mt-2.5 flex items-center gap-1 rounded-lg bg-[var(--zx-positive-soft)] py-1 ps-2 pe-1" role="group" aria-label="已连接的文件夹">
          <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[12px] text-[var(--zx-positive)]">
            <RiFolderOpenLine className="size-4 shrink-0" aria-hidden />
            <span title={folderName} className="truncate">{folderName}</span>
          </span>
          <Button variant="ghost" size="xs" leadingIcon={RiRefreshLine} disabled={busy} onClick={() => void library.syncFolder()}>同步</Button>
          <Button variant="ghost" size="xs" iconOnly aria-label="断开文件夹" title="断开文件夹" leadingIcon={RiLinkUnlink} disabled={busy} onClick={() => void library.disconnectFolder()} />
        </div>
      ) : folderAvailable && (
        <div className="mt-1.5">
          <Button variant="ghost" size="xs" className="zx-icon-button" leadingIcon={RiFolderOpenLine} disabled={busy} onClick={() => void library.connectFolder()}>
            连接文件夹
          </Button>
        </div>
      )}

      {progress && (
        <div className="mt-3" role="status">
          <ProgressBar
            label={progress.total ? "读取资料 · " + progress.value + " / " + progress.total : "准备读取资料"}
            size="sm"
            className="zx-progress"
            isIndeterminate={progress.total === 0}
            maxValue={progress.total || 100}
            value={progress.value}
            showValueLabel={false}
          />
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 whitespace-pre-line rounded-lg bg-[var(--zx-review-soft)] px-3 py-2 text-[12px] leading-relaxed text-[var(--zx-review)] [overflow-wrap:anywhere]">
          {error}
        </p>
      )}

      {!notes.length && !busy ? (
        <button
          type="button"
          className="zx-library-empty mt-3 flex w-full flex-col items-center gap-2 rounded-xl border border-dashed border-[var(--zx-line-strong)] px-4 py-6 text-center"
          onClick={() => fileInput.current?.click()}
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes("Files")) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
          }}
          onDrop={(event) => {
            event.preventDefault();
            const files = Array.from(event.dataTransfer.files);
            if (files.length) void library.importFiles(files);
          }}
        >
          <RiFileTextLine className="size-6 text-[var(--zx-positive)]" aria-hidden />
          <span className="text-[13px] font-medium text-[var(--zx-ink)]">拖入或选择资料</span>
          <span className="text-[12px] leading-relaxed text-[var(--zx-ink-3)]">{NOTE_FORMATS}</span>
        </button>
      ) : matching.length === 0 && !busy ? (
        <p className="mt-4 rounded-lg bg-[var(--zx-panel-2)] px-3 py-4 text-center text-[12px] text-[var(--zx-ink-2)]" role="status">没有匹配的资料</p>
      ) : visible.length > 0 && (
        <>
          <p className="mb-1 mt-3 text-[11px] text-[var(--zx-ink-3)]" role="status">
            {deferredQuery.trim() ? "匹配 " + matching.length : notes.length} 份资料
          </p>
          <ul className="divide-y divide-[var(--zx-line)]">
            {visible.map((note) => {
              const open = expanded === note.id;
              const excerpt = noteExcerpt(note, deferredQuery);
              return (
                <li key={note.id} className="py-1.5">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-expanded={open}
                      title={note.title}
                      className="zx-chat-row group flex min-w-0 flex-1 items-center gap-2 rounded-lg p-1.5 text-left"
                      onClick={() => setExpanded(open ? null : note.id)}
                    >
                      <span className="zx-icon-tile size-7" data-tone="positive" aria-hidden><RiFileTextLine className="size-4" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium">{note.title}</span>
                        <span className="block text-[11px] text-[var(--zx-ink-3)]">
                          {note.format}{note.source === "answer" ? " · 对话收录" : ""}
                        </span>
                      </span>
                      <RiArrowDownSLine className={cx("size-4 shrink-0 text-[var(--zx-icon)]", open && "rotate-180")} aria-hidden />
                    </button>
                    <Button
                      variant="ghost"
                      size="xs"
                      leadingIcon={RiQuillPenLine}
                      aria-label={"引用「" + note.title + "」"}
                      onClick={() => onQuote({ title: note.title, text: excerpt })}
                    >
                      引用
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      iconOnly
                      className="zx-icon-button"
                      leadingIcon={RiCloseLine}
                      disabled={busy}
                      aria-label={"移除「" + note.title + "」"}
                      title="移除资料"
                      onClick={() => library.removeNote(note.id)}
                    />
                  </div>
                  {open && (
                    <div className="mx-1 mt-1 rounded-lg border border-[var(--zx-line)] bg-[var(--zx-page)] px-3 py-2">
                      <Chip variant="subtle" color="neutral" className="zx-status-tag">引用预览</Chip>
                      <p className="mt-1.5 max-h-48 overflow-y-auto whitespace-pre-wrap text-[12px] leading-relaxed text-[var(--zx-ink-2)] [overflow-wrap:anywhere]">{excerpt}</p>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {matching.length > 4 && (
            <Button variant="ghost" size="xs" onClick={() => setShowAll(!showAll)}>
              {showAll ? "收起资料" : "查看全部 " + matching.length + " 份资料"}
            </Button>
          )}
        </>
      )}

      <p className="mt-3 text-[11.5px] leading-relaxed text-[var(--zx-ink-3)]">
        资料在浏览器本地读取和检索，刷新后可重新导入或同步文件夹。发送问题时会附上选中的摘录。
      </p>
    </section>
  );
}
