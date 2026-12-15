export type AppView = "home" | "chat" | "training";
export const FREE_COURSE_ID = "free";
export const SAMPLE_CHAT_ID = "c1";

export interface Course {
  id: string;
  name: string;
}

export interface Conversation {
  id: string;
  title: string;
  courseId: string;
  time: string;
  updatedAt?: number;
  pinned?: boolean;
}

export interface Workspace {
  courses: Course[];
  conversations: Conversation[];
  activeId: string | null;
}

const WORKSPACE_KEY = "zhixu:workspace";

export const EMPTY_WORKSPACE: Workspace = { courses: [], conversations: [], activeId: null };

export const DEFAULT_WORKSPACE: Workspace = {
  courses: [
    { id: "gaoshu", name: "高等数学" },
    { id: "xiandai", name: "线性代数" },
  ],
  conversations: [
    { id: SAMPLE_CHAT_ID, title: "导数的几何意义", courseId: "gaoshu", time: "示例" },
    { id: "c2", title: "极限的直觉", courseId: "gaoshu", time: "示例" },
    { id: "c3", title: "第三章作业批改", courseId: "gaoshu", time: "示例" },
    { id: "c4", title: "矩阵乘法", courseId: "xiandai", time: "示例" },
    { id: "c5", title: "期末复习怎么安排", courseId: FREE_COURSE_ID, time: "示例" },
  ],
  activeId: SAMPLE_CHAT_ID,
};

export function loadWorkspace(fallback: Workspace): Workspace {
  try {
    const raw = localStorage.getItem(WORKSPACE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Workspace>;
    if (!Array.isArray(parsed?.courses) || !Array.isArray(parsed.conversations)) return fallback;

    const courses = parsed.courses.filter((course) =>
      course && typeof course.id === "string" && course.id !== FREE_COURSE_ID && typeof course.name === "string",
    );
    const courseIds = new Set(courses.map((course) => course.id));
    const conversations = parsed.conversations
      .filter((chat) => chat && typeof chat.id === "string" && typeof chat.title === "string")
      .map((chat) => ({
        id: chat.id,
        title: chat.title,
        courseId: courseIds.has(chat.courseId) ? chat.courseId : FREE_COURSE_ID,
        time: typeof chat.time === "string" ? chat.time : "",
        updatedAt: Number.isFinite(chat.updatedAt) ? chat.updatedAt : undefined,
        pinned: chat.pinned === true || undefined,
      }));
    const activeId = parsed.activeId === null || conversations.some((chat) => chat.id === parsed.activeId)
      ? parsed.activeId ?? null
      : conversations[0]?.id ?? null;

    return { courses, conversations, activeId };
  } catch {
    return fallback;
  }
}

export function saveWorkspace(workspace: Workspace) {
  try {
    localStorage.setItem(WORKSPACE_KEY, JSON.stringify(workspace));
  } catch {
    // 浏览器禁用存储时，当前页面仍可使用。
  }
}

const shortDate = new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric" });

export function conversationTime(chat: Conversation) {
  if (chat.updatedAt == null) return chat.time;
  const minutes = Math.max(0, Math.floor((Date.now() - chat.updatedAt) / 60_000));
  if (minutes === 0) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} 小时前`;
  return shortDate.format(chat.updatedAt);
}

export function sortConversations(chats: Conversation[], withPins = false) {
  return [...chats].sort((a, b) =>
    (withPins ? Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) : 0)
    || (b.updatedAt ?? 0) - (a.updatedAt ?? 0),
  );
}

export type WorkspaceDialogState =
  | { kind: "add-course" }
  | { kind: "rename-course" | "delete-course" | "edit-chat" | "delete-chat"; id: string };
