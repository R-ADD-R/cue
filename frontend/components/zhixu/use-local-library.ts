"use client";

import { useEffect, useRef, useState } from "react";
import { readNote, supportedNote, type LocalNote } from "@/components/zhixu/local-notes";

type FolderHandle = FileSystemDirectoryHandle & {
  values(): AsyncIterableIterator<FileSystemHandle>;
  requestPermission(options: { mode: "read" }): Promise<PermissionState>;
};
type PickerWindow = Window & {
  showDirectoryPicker?: (options: { mode: "read"; id: string }) => Promise<FolderHandle>;
};

const FOLDER_KEY = "root";
const STORE = "folders";

async function folderStorage(action: "read" | "write" | "clear", folder?: FolderHandle) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("zhixu-library", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  try {
    return await new Promise<FolderHandle | undefined>((resolve, reject) => {
      const transaction = db.transaction(STORE, action === "read" ? "readonly" : "readwrite");
      const store = transaction.objectStore(STORE);
      const request = action === "read" ? store.get(FOLDER_KEY)
        : action === "write" ? store.put(folder, FOLDER_KEY) : store.delete(FOLDER_KEY);
      transaction.oncomplete = () => resolve(action === "read" ? request.result as FolderHandle | undefined : undefined);
      transaction.onabort = () => reject(transaction.error);
      transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export function useLocalLibrary() {
  const [notes, setNotes] = useState<LocalNote[]>([]);
  const [folder, setFolder] = useState<FolderHandle>();
  const [folderAvailable, setFolderAvailable] = useState(false);
  const [progress, setProgress] = useState<{ value: number; total: number } | null>(null);
  const [error, setError] = useState("");
  const operation = useRef(false);

  useEffect(() => {
    if (!(window as PickerWindow).showDirectoryPicker) return;
    setFolderAvailable(true);
    let active = true;
    void folderStorage("read").then((saved) => { if (active && !operation.current) setFolder(saved); }).catch(() => {});
    return () => { active = false; };
  }, []);

  async function run(task: () => Promise<void>) {
    if (operation.current) return;
    operation.current = true;
    setProgress({ value: 0, total: 0 });
    setError("");
    try {
      await task();
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        setError(err instanceof Error ? err.message : "读取资料时出错");
      }
    } finally {
      operation.current = false;
      setProgress(null);
    }
  }

  async function addFiles(files: File[], source: "import" | "folder") {
    const incoming: LocalNote[] = [];
    const failures: string[] = [];
    setProgress({ value: 0, total: files.length });
    for (const [index, file] of files.entries()) {
      try {
        incoming.push(await readNote(file, source));
      } catch (err) {
        failures.push(file.name + " · " + (err instanceof Error ? err.message : "无法读取"));
      }
      setProgress({ value: index + 1, total: files.length });
    }
    setNotes((current) => {
      const retained = source === "folder" ? current.filter((note) => note.source !== "folder") : current;
      return [...new Map([...incoming, ...retained].map((note) => [note.id, note])).values()];
    });
    if (failures.length) setError(failures.join("\n"));
  }

  async function readFolder(handle: FolderHandle) {
    const files: File[] = [];
    for await (const entry of handle.values()) {
      if (entry.kind === "file" && supportedNote(entry.name)) files.push(await (entry as FileSystemFileHandle).getFile());
    }
    await addFiles(files, "folder");
    if (!files.length) setError("此文件夹没有支持的资料。");
  }

  return {
    notes,
    busy: progress !== null,
    progress,
    error,
    folderAvailable,
    folderName: folder?.name,
    importFiles: (files: File[]) => run(() => addFiles(files, "import")),
    connectFolder: () => run(async () => {
      const handle = await (window as PickerWindow).showDirectoryPicker?.({ mode: "read", id: "zhixu-notes" });
      if (!handle) return;
      await readFolder(handle);
      setFolder(handle);
      try {
        await folderStorage("write", handle);
      } catch {
        setError("资料已读取，浏览器未能记住文件夹连接。");
      }
    }),
    syncFolder: () => run(async () => {
      if (!folder) return;
      if (await folder.requestPermission({ mode: "read" }) !== "granted") throw new Error("允许读取后即可同步资料。");
      await readFolder(folder);
    }),
    disconnectFolder: () => run(async () => {
      await folderStorage("clear");
      setFolder(undefined);
      setNotes((current) => current.filter((note) => note.source !== "folder"));
    }),
    removeNote: (id: string) => {
      setNotes((current) => current.filter((note) => note.id !== id));
      setError("");
    },
    collectAnswer: (messageId: string, title: string, text: string) => setNotes((current) => {
      const id = "answer:" + messageId;
      if (current.some((note) => note.id === id)) return current;
      return [{ id, title, text, format: "Markdown", source: "answer" }, ...current];
    }),
  };
}

export type LocalLibrary = ReturnType<typeof useLocalLibrary>;
