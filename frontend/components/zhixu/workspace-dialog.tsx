"use client";

import { useState } from "react";
import { RiBookOpenLine, RiChat3Line, RiDeleteBinLine } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";
import { Select, SelectItem } from "@/components/base/select/select";
import { FREE_COURSE_ID, type Workspace, type WorkspaceDialogState } from "@/components/zhixu/workspace";

const TITLES = {
  "add-course": "添加课程",
  "rename-course": "重命名课程",
  "delete-course": "删除课程",
  "edit-chat": "编辑对话",
  "delete-chat": "删除对话",
};

export function WorkspaceDialog({
  action,
  workspace,
  onClose,
  onSave,
}: {
  action: WorkspaceDialogState;
  workspace: Workspace;
  onClose: () => void;
  onSave: (name: string, courseId: string) => void;
}) {
  const course = "id" in action ? workspace.courses.find((item) => item.id === action.id) : undefined;
  const chat = "id" in action ? workspace.conversations.find((item) => item.id === action.id) : undefined;
  const deleting = action.kind === "delete-course" || action.kind === "delete-chat";
  const editingChat = action.kind === "edit-chat";
  const [name, setName] = useState(course?.name ?? chat?.title ?? "");
  const [courseId, setCourseId] = useState(chat?.courseId ?? FREE_COURSE_ID);
  const [submitted, setSubmitted] = useState(false);
  const count = workspace.conversations.filter((item) => item.courseId === course?.id).length;
  const duplicate = !editingChat && workspace.courses.some((item) =>
    item.id !== course?.id && item.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase(),
  );
  const error = !name.trim() ? "请输入名称。" : duplicate ? "已有同名课程。" : undefined;
  const description = action.kind === "delete-course"
    ? "删除「" + course?.name + "」？" + (count > 0 ? count + " 条对话会移到自由对话列表。" : "")
    : action.kind === "delete-chat" ? "删除「" + chat?.title + "」及此页中的消息？" : undefined;

  return (
    <Modal isOpen onOpenChange={(open) => { if (!open) onClose(); }} size="sm">
      <ModalHeader
        title={TITLES[action.kind]}
        icon={deleting ? RiDeleteBinLine : editingChat ? RiChat3Line : RiBookOpenLine}
        description={description}
      />
      <form onSubmit={(event) => {
        event.preventDefault();
        setSubmitted(true);
        if (!deleting && error) return;
        onSave(name.trim(), courseId);
      }}>
        {!deleting && (
          <ModalBody className="space-y-3 px-4">
            <Input
              autoFocus
              label={editingChat ? "对话标题" : "课程名称"}
              placeholder={editingChat ? "例如，第三章错题复盘" : "例如，人工智能导论"}
              value={name}
              maxLength={editingChat ? 96 : 60}
              onChange={setName}
              isInvalid={submitted && Boolean(error)}
              errorMessage={error}
            />
            {editingChat && (
              <Select
                label="所属课程"
                className="w-full"
                triggerClassName="w-full"
                selectedKey={courseId}
                onSelectionChange={(key) => { if (typeof key === "string") setCourseId(key); }}
              >
                <SelectItem id={FREE_COURSE_ID}>自由对话</SelectItem>
                {workspace.courses.map((item) => <SelectItem key={item.id} id={item.id}>{item.name}</SelectItem>)}
              </Select>
            )}
          </ModalBody>
        )}
        <ModalFooter className="px-4">
          <Button variant="secondary" size="small" onClick={onClose}>取消</Button>
          <Button variant={deleting ? "danger" : "primary"} size="small" type="submit">
            {deleting ? "确认删除" : action.kind === "add-course" ? "添加" : "保存"}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
