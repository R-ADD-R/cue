"use client";

import { useState } from "react";
import { RiDeleteBinLine, RiMoreLine, RiPencilLine, RiPushpinLine } from "@remixicon/react";
import { Dropdown, DropdownItem, DropdownPopover, DropdownTrigger } from "@/components/base/dropdown/dropdown";
import type { Conversation, WorkspaceDialogState } from "@/components/zhixu/workspace";

interface MenuAction {
  label: string;
  icon: typeof RiMoreLine;
  run: () => void;
  danger?: boolean;
}

export function WorkspaceMenu({ label, actions }: { label: string; actions: MenuAction[] }) {
  const [open, setOpen] = useState(false);
  return (
    <Dropdown isOpen={open} onOpenChange={setOpen}>
      <DropdownTrigger
        aria-label={label}
        className="zx-icon-button grid size-7 shrink-0 place-items-center rounded-lg"
      >
        <RiMoreLine className="size-4" aria-hidden />
      </DropdownTrigger>
      <DropdownPopover aria-label={label} placement="bottom end" variant="compact" className="w-40">
        {actions.map(({ label: text, icon: Icon, danger, run }) => (
          <DropdownItem
            key={text}
            className={danger ? "text-notification-error-foreground" : undefined}
            onSelect={() => {
              setOpen(false);
              run();
            }}
          >
            <Icon className="size-4 shrink-0" aria-hidden />
            {text}
          </DropdownItem>
        ))}
      </DropdownPopover>
    </Dropdown>
  );
}

export function ConversationMenu({
  chat,
  label = chat.title + "的对话选项",
  onAction,
  onTogglePin,
  connected = false,
}: {
  chat: Conversation;
  label?: string;
  onAction: (action: WorkspaceDialogState) => void;
  onTogglePin: (id: string) => void;
  connected?: boolean;
}) {
  return (
    <WorkspaceMenu
      label={label}
      actions={[
        { label: chat.pinned ? "取消置顶" : "置顶对话", icon: RiPushpinLine, run: () => onTogglePin(chat.id) },
        { label: connected ? "重命名对话" : "编辑标题与课程", icon: RiPencilLine, run: () => onAction({ kind: "edit-chat", id: chat.id }) },
        { label: connected ? "归档对话" : "删除对话", icon: RiDeleteBinLine, danger: !connected, run: () => onAction({ kind: "delete-chat", id: chat.id }) },
      ]}
    />
  );
}
