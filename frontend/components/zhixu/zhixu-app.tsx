"use client";

import { useEffect, useMemo, useRef, useState, type SetStateAction } from "react";
import {
  RiArrowRightLine,
  RiArrowRightSLine,
  RiDashboard3Line,
  RiFocus3Line,
  RiLayoutLeftLine,
  RiLayoutRightLine,
  RiMenu2Line,
} from "@remixicon/react";

import { Button } from "@/components/base/buttons/button";
import { Chip } from "@/components/base/badges/chip";
import { Drawer } from "@/components/base/drawer/drawer";
import { ProgressCircle } from "@/components/base/progress/progress";
import { cx } from "@/utils/cx";
import { Composer, type Attachment } from "@/components/zhixu/composer";
import { BootScreen } from "@/components/zhixu/boot-screen";
import { CourseSidebar } from "@/components/zhixu/course-sidebar";
import { HomeView } from "@/components/zhixu/home-view";
import { LibraryDrawer, type LibraryTab } from "@/components/zhixu/library-drawer";
import type { NoteReference } from "@/components/zhixu/local-notes";
import { PlanDrawer } from "@/components/zhixu/plan-drawer";
import { SettingsModal, type TeachStyle } from "@/components/zhixu/settings-modal";
import { StatusRail } from "@/components/zhixu/status-rail";
import { parseStudyReply, type StudyCard } from "@/components/zhixu/study-card-format";
import {
  dayKey, sampleActivity, SAMPLE_PROGRESS, updateActivity,
  type ContextUsage, type StudyActivity, type StudyProgress,
} from "@/components/zhixu/study-metrics";
import { Thread } from "@/components/zhixu/thread";
import { TrainingView } from "@/components/zhixu/training-view";
import { useLocalLibrary } from "@/components/zhixu/use-local-library";
import { WorkspaceDialog } from "@/components/zhixu/workspace-dialog";
import { ConversationMenu } from "@/components/zhixu/workspace-menu";
import {
  DEFAULT_WORKSPACE,
  EMPTY_WORKSPACE,
  FREE_COURSE_ID,
  SAMPLE_CHAT_ID,
  loadWorkspace,
  saveWorkspace,
  sortConversations,
  type AppView,
  type Workspace,
  type WorkspaceDialogState,
} from "@/components/zhixu/workspace";
import {
  EMPTY_PROFILE,
  ONBOARDING_QUESTIONS,
  buildUserMd,
  loadProfile,
  saveProfile,
  type UserProfile,
} from "@/components/zhixu/profile";
import { INITIAL_MESSAGES, STREAM_TEXT, type Block, type Message, type Mode } from "@/components/zhixu/types";
import { interpretAnswer } from "@/components/zhixu/onboarding";
import { askOnboarding, streamChat, type ChatMessage } from "@/components/zhixu/api";

const STYLE_LABEL: Record<string, string> = {
  socratic: "苏格拉底模式",
  intuitive: "直观类比",
  rigorous: "严谨推导",
};

const PREF_TO_STYLE: Record<string, string> = {
  生活类比: "intuitive",
  严谨推导: "rigorous",
  先问我: "socratic",
};

const DEMO_PROFILE: UserProfile = {
  name: "林同学",
  education: "本科",
  grade: "大二",
  major: "计算机",
  preference: "生活类比",
  foundation: "一般",
};

interface ChatSession {
  messages: Message[];
  history: ChatMessage[];
  draft: string;
  reference?: NoteReference;
  mode: Mode;
  connection?: "live" | "unavailable" | "example";
  context?: ContextUsage;
  progressChecks?: Record<string, readonly number[]>;
}

const EMPTY_CHAT: ChatSession = { messages: [], history: [], draft: "", mode: "讲解" };

const DEMO_REPLIES: Record<string, string> = {
  c2: "想象你一步步接近一扇门。最后停在哪个位置，是在问函数值。沿着这条路径会趋向哪里，是在问极限。",
  c3: "批改时可以把求导、代入求斜率、写点斜式分开。这样就能找到错误发生在哪一步。",
  c4: "矩阵乘法的每一个结果，都是左边矩阵的一行与右边矩阵的一列做点积。你可以先算左上角这一格。",
  c5: "先把要复习的章节列出来，每章做一道代表题。把卡住的知识点排在前面，再给它们各留一段重练时间。",
};

const DEMO_CARDS: Record<string, StudyCard> = {
  c2: {
    type: "viz",
    viz: {
      type: "function",
      title: "S 型曲线：水平渐近线怎么移动",
      expression: "\\frac{a}{1+e^{-x}}+b",
      params: [
        { name: "a", label: "振幅 a", value: 2, min: 0.2, max: 4, step: 0.1 },
        { name: "b", label: "偏移 b", value: 0, min: -3, max: 3, step: 0.1 },
      ],
      curves: [{ expression: "0", label: "y = 0", tone: "muted", dashed: true }],
      annotations: [
        { kind: "hline", y: "b", label: "下渐近线" },
        { kind: "hline", y: "a+b", label: "上渐近线" },
        { kind: "point", x: 0, label: "中点" },
      ],
      question: "把 $b$ 拖到 2，观察两条水平渐近线一起上移了多少？",
      caption: "这条曲线在两侧各自贴近一条水平线。$b$ 整体平移图像，$a$ 拉开两条渐近线的距离。",
    },
  },
  c4: { type: "answer", variant: "fill", question: "向量 $(1, 2)$ 和 $(3, 4)$ 的点积是 ____ 。", answer: "11", explanation: "$1\\times 3 + 2\\times 4 = 11$。" },
  c5: {
    type: "paper", title: "期末复习手记",
    text: "复习不必从第一页开始。先合上书，写下你还记得什么，再翻到卡住的地方。\n\n"
      + "把[[重点|还能独立讲清的内容]]放到下一轮，把只能认出来的概念做成小题。第二天再看一遍，试着用一句话把它讲给别人听。",
    source: "CUE示例材料",
  },
};

function initialSession(id: string): ChatSession {
  if (id === SAMPLE_CHAT_ID) {
    return {
      ...EMPTY_CHAT,
      messages: INITIAL_MESSAGES,
      history: INITIAL_MESSAGES.map((message) => ({
        role: message.role,
        content: message.blocks.flatMap((block) => block.kind === "text" ? [block.text] : []).join("\n"),
      })),
      progressChecks: Object.fromEntries(INITIAL_MESSAGES.flatMap((message) =>
        message.blocks.flatMap((block, index) => block.kind === "card" && block.card.type === "progress"
          ? [[message.id + ":" + index, SAMPLE_PROGRESS.completed]] : []),
      )),
    };
  }
  const example = Object.hasOwn(DEMO_REPLIES, id) ? DEMO_REPLIES[id] : undefined;
  if (!example) return EMPTY_CHAT;
  const card = DEMO_CARDS[id];
  const blocks: Block[] = [{ kind: "text", text: example }];
  if (card) blocks.push({ kind: "card", card });
  return { ...EMPTY_CHAT, messages: [{ id: id + "-example", role: "assistant", blocks }] };
}

const SAMPLE_CONTEXT: ContextUsage = { estimate: { system: 6000, history: 8000, reference: 22000 } };

function latestProgress(session: ChatSession): (StudyProgress & { id: string }) | undefined {
  for (let i = session.messages.length - 1; i >= 0; i--) {
    const message = session.messages[i];
    for (let j = message.blocks.length - 1; j >= 0; j--) {
      const block = message.blocks[j];
      if (block.kind === "card" && block.card.type === "progress") {
        const id = message.id + ":" + j;
        return {
          id, title: block.card.title, steps: block.card.steps,
          completed: session.progressChecks?.[id] ?? [],
          sample: message.id === "m2",
        };
      }
    }
  }
}

function askMessage(i: number): Message {
  const q = ONBOARDING_QUESTIONS[i];
  return {
    id: `q-${i}-${Date.now()}`,
    role: "assistant",
    blocks: [
      { kind: "text", text: `${q.question}\n\n${q.hint}` },
      { kind: "choices", options: q.options },
    ],
  };
}

export default function ZhixuApp() {
  const [view, setView] = useState<AppView>("home");
  const [workspace, setWorkspace] = useState<Workspace>(EMPTY_WORKSPACE);
  const [workspaceLoaded, setWorkspaceLoaded] = useState(false);
  const [sessions, setSessions] = useState<Record<string, ChatSession>>({});
  const [workspaceAction, setWorkspaceAction] = useState<WorkspaceDialogState | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [activity, setActivity] = useState<StudyActivity>({});
  const [demo, setDemo] = useState(false);
  const [today, setToday] = useState<Date>();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [railOpen, setRailOpen] = useState(true);
  const [panelsLoaded, setPanelsLoaded] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileStatusOpen, setMobileStatusOpen] = useState(false);
  const [dx, setDx] = useState(0.68);
  /** 待发送的附件。发送后清空，已发的会留在消息里。 */
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  /** 首屏入场动画播完后置 true，之后不再挂动画 class（避免重渲染时重播）。 */
  const [booted, setBooted] = useState(false);
  /** 启动遮罩已卸载。遮罩期间主内容 inert，卸载后恢复可交互。 */
  const [maskGone, setMaskGone] = useState(false);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [onboardingId, setOnboardingId] = useState<string | null>(null);
  const [onboardingStep, setOnboardingStep] = useState<number | null>(null);
  const [onboardingMode, setOnboardingMode] = useState<"off" | "ai" | "local">("off");
  const [onbHistory, setOnbHistory] = useState<ChatMessage[]>([]);
  const [answers, setAnswers] = useState<Partial<UserProfile>>({});

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<"general" | "teach" | "study" | "profile">("general");
  const [planOpen, setPlanOpen] = useState(false);
  const [libraryTab, setLibraryTab] = useState<LibraryTab | null>(null);
  const [teach, setTeach] = useState<TeachStyle>({ style: "socratic", level: "adaptive" });

  const scrollRef = useRef<HTMLDivElement>(null);
  const pendingProgressScroll = useRef<string | null>(null);
  const stickToBottom = useRef(true);
  const replyRef = useRef<{ controller: AbortController; chatId: string } | null>(null);
  const library = useLocalLibrary();
  const chatId = onboardingId ?? workspace.activeId;
  const activeChat = workspace.conversations.find((chat) => chat.id === chatId);
  const session = chatId ? sessions[chatId] ?? initialSession(chatId) : EMPTY_CHAT;
  const { messages, draft, mode, reference, connection } = session;
  const course = workspace.courses.find((item) => item.id === activeChat?.courseId);
  const courseName = course?.name ?? "自由对话";
  const sample = activeChat?.time === "示例";
  const title = onboardingId ? "学习档案" : activeChat?.title ?? "新对话";
  const focusMode = !sidebarOpen && !railOpen;
  const showRail = view === "chat" && !onboardingId;
  const profileName = profile?.name ?? "未建档";
  const profileSummary = profile ? profile.education + " · " + profile.grade : "学习档案";
  const onboardingAnswered = Object.values(answers).filter(Boolean).length;
  const loadingFirstQuestion = !streaming && onboardingId !== null && Boolean(messages.at(-1)?.streaming);
  const progress = showRail ? latestProgress(session) : undefined;
  const examples = useMemo(() => demo && today ? sampleActivity(today) : undefined, [demo, today]);
  const sampleChat = demo && chatId === SAMPLE_CHAT_ID;
  const hasExampleStats = sampleChat && Boolean(examples) && Object.keys(activity).length === 0;
  const hasExampleContext = sampleChat && !session.context && !connection && !streaming;
  const homeProgress = view === "home"
    ? workspace.conversations
      .toSorted((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
      .flatMap((chat) => {
        if (!sessions[chat.id] && chat.id !== SAMPLE_CHAT_ID) return [];
        const checklist = latestProgress(sessions[chat.id] ?? initialSession(chat.id));
        return checklist ? [{ ...checklist, chatId: chat.id }] : [];
      }).sort((a, b) => Number(Boolean(a.sample)) - Number(Boolean(b.sample)))[0]
    : undefined;

  useEffect(() => {
    const isDemo = new URLSearchParams(window.location.search).get("demo") === "1";
    setDemo(isDemo);
    setToday(new Date());
    setWorkspace(loadWorkspace(isDemo ? DEFAULT_WORKSPACE : EMPTY_WORKSPACE));
    setWorkspaceLoaded(true);

    const saved = loadProfile() ?? (isDemo ? DEMO_PROFILE : null);
    if (saved) {
      setProfile(saved);
      const mapped = PREF_TO_STYLE[saved.preference];
      if (mapped) setTeach((current) => ({ ...current, style: mapped }));
    } else {
      beginOnboarding();
    }

    try {
      const saved = JSON.parse(localStorage.getItem("zhixu:panels") ?? "{}");
      if (typeof saved.sidebar === "boolean") setSidebarOpen(saved.sidebar);
      if (typeof saved.rail === "boolean") setRailOpen(saved.rail);
    } catch {
      // 存储不可用时使用默认折叠状态。
    }
    setPanelsLoaded(true);

    const refreshDate = window.setInterval(() => {
      const now = new Date();
      setToday((current) => current && dayKey(current) === dayKey(now) ? current : now);
    }, 60_000);
    return () => {
      window.clearInterval(refreshDate);
      replyRef.current?.controller.abort();
    };
  }, []);

  useEffect(() => {
    if (workspaceLoaded) saveWorkspace(workspace);
  }, [workspace, workspaceLoaded]);

  // 入场动画播完就摘掉 class。560ms 是 zx-content-in 的时长，
  // 留一点余量避免动画还没结束就摘掉。
  // 注意 inert 不用这个 state —— 它要跟遮罩卸载同步（见 BootScreen 的 onGone）。
  useEffect(() => {
    if (!workspaceLoaded || !panelsLoaded) return;
    const timer = window.setTimeout(() => setBooted(true), 700);
    return () => window.clearTimeout(timer);
  }, [workspaceLoaded, panelsLoaded]);

  useEffect(() => {
    if (!panelsLoaded) return;
    try {
      localStorage.setItem("zhixu:panels", JSON.stringify({ sidebar: sidebarOpen, rail: railOpen }));
    } catch {
      // 关闭标签页后恢复默认布局。
    }
  }, [sidebarOpen, railOpen, panelsLoaded]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (pendingProgressScroll.current) {
      const card = document.getElementById(pendingProgressScroll.current);
      pendingProgressScroll.current = null;
      if (card) {
        stickToBottom.current = false;
        card.scrollIntoView({ block: "start" });
        return;
      }
    }
    if (stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages, chatId, view]);

  function updateSession(id: string, changes: (session: ChatSession) => Partial<ChatSession>) {
    setSessions((current) => {
      const before = current[id] ?? initialSession(id);
      return { ...current, [id]: { ...before, ...changes(before) } };
    });
  }

  function updateMessages(id: string, action: SetStateAction<Message[]>) {
    updateSession(id, (current) => ({
      messages: typeof action === "function" ? action(current.messages) : action,
    }));
  }

  function setProgressStep(id: string, index: number, selected: boolean) {
    if (!chatId) return;
    updateSession(chatId, (current) => {
      const checks = current.progressChecks ?? {};
      const completed = checks[id] ?? [];
      const updated = selected ? [...new Set([...completed, index])] : completed.filter((step) => step !== index);
      return { progressChecks: { ...checks, [id]: updated } };
    });
  }

  function recordPractice() {
    const now = new Date();
    setToday(now);
    setActivity((current) => updateActivity(current, now, { attempts: 1 }));
  }

  function setMessages(action: SetStateAction<Message[]>) {
    if (chatId) updateMessages(chatId, action);
  }

  function setDraft(value: string) {
    if (chatId) updateSession(chatId, () => ({ draft: value }));
  }

  function removeSession(id: string) {
    setSessions((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  }

  function toggleFocus() {
    setSidebarOpen(focusMode);
    setRailOpen(focusMode);
  }

  async function startOnboarding(id: string) {
    const request = new AbortController();
    replyRef.current = { controller: request, chatId: id };

    updateMessages(id, [{
      id: "boot-" + id,
      role: "assistant",
      streaming: true,
      blocks: [{ kind: "text", text: "" }],
    }]);

    const result = await askOnboarding({ profile: {}, history: [] }, request.signal);
    if (request.signal.aborted) return;
    replyRef.current = null;

    setOnboardingMode(result ? "ai" : "local");
    if (result) {
      setOnbHistory([{ role: "assistant", content: result.reply }]);
      updateMessages(id, [{
        id: "q-" + id,
        role: "assistant",
        blocks: [
          { kind: "text", text: result.reply },
          ...(result.options.length ? [{ kind: "choices" as const, options: result.options }] : []),
        ],
      }]);
    } else {
      updateMessages(id, [askMessage(0)]);
    }
  }

  function beginOnboarding() {
    stopStreaming();
    if (onboardingId) removeSession(onboardingId);
    const id = crypto.randomUUID();
    setOnboardingId(id);
    setOnboardingStep(0);
    setOnboardingMode("off");
    setAnswers({});
    setOnbHistory([]);
    setView("chat");
    stickToBottom.current = true;
    void startOnboarding(id);
  }

  function commitProfile(values: Partial<UserProfile>): UserProfile {
    const done: UserProfile = {
      name: values.name || "同学",
      education: values.education || "未填写",
      grade: values.grade || "未填写",
      major: values.major || "未填写",
      preference: values.preference || "先问我",
      foundation: values.foundation || "一般",
    };
    setProfile(done);
    saveProfile(done);
    if (onboardingId) {
      const chat = { id: onboardingId, title: "学习档案", courseId: FREE_COURSE_ID, time: "", updatedAt: Date.now() };
      setWorkspace((current) => ({
        ...current,
        activeId: chat.id,
        conversations: [chat, ...current.conversations],
      }));
    }
    setOnboardingId(null);
    setOnboardingStep(null);
    setOnboardingMode("off");
    setOnbHistory([]);
    setAnswers({});

    const mapped = PREF_TO_STYLE[done.preference];
    if (mapped) setTeach((t) => ({ ...t, style: mapped }));

    return done;
  }

  function finalizeProfile(values: Partial<UserProfile>, transcript: Message[]) {
    const done = commitProfile(values);
    const md = buildUserMd(done);
    setMessages([
      ...transcript,
      {
        id: `a-${Date.now()}`,
        role: "assistant",
        blocks: [
          {
            kind: "text",
            text:
              `档案整理好了，${done.name}。之后我会按「${done.preference}」的方式讲；`
              + `遇到「${done.foundation}」的地方会放慢。\n\n`
              + "这些信息写在下面这份 USER.md 里，随时可以在设置里改。",
          },
          { kind: "userfile", markdown: md },
          { kind: "text", text: "想从哪开始？可以直接问，也可以点一个示例。" },
          { kind: "choices", options: ["讲讲导数的几何意义", "先出一道题试试", "帮我看看我的笔记"] },
        ],
      },
    ]);
  }

  function retryMessage(reply: string, options: string[]): Message {
    return {
      id: `r-${Date.now()}`,
      role: "assistant",
      blocks: [
        { kind: "text", text: reply },
        { kind: "choices", options },
      ],
    };
  }

  function nextUnanswered(from: number, values: Partial<UserProfile>): number | null {
    for (let i = from; i < ONBOARDING_QUESTIONS.length; i++) {
      if (!values[ONBOARDING_QUESTIONS[i].field]) return i;
    }
    for (let i = 0; i < from; i++) {
      if (!values[ONBOARDING_QUESTIONS[i].field]) return i;
    }
    return null;
  }

  function skipOnboarding() {
    stopStreaming();
    finalizeProfile(answers, [
      ...messages.filter((message) => !message.streaming),
      {
        id: `s-${Date.now()}`,
        role: "assistant",
        blocks: [
          {
            kind: "text",
            text: "好，先用一份默认档案开始。之后随时可以在「设置 → 档案」里补，或让我重新问一遍。",
          },
        ],
      },
    ]);
  }

  function answerOnboarding(value: string) {
    if (onboardingMode === "ai") {
      void answerOnboardingAi(value);
      return;
    }
    if (onboardingStep === null) return;
    const question = ONBOARDING_QUESTIONS[onboardingStep];
    const userMsg: Message = {
      id: `u-${Date.now()}`,
      role: "user",
      blocks: [{ kind: "text", text: value }],
    };
    const transcript = [...messages, userMsg];
    const result = interpretAnswer(question, value, answers);

    if (result.status === "skipAll") {
      finalizeProfile(answers, [
        ...transcript,
        {
          id: `s-${Date.now()}`,
          role: "assistant",
          blocks: [
            {
              kind: "text",
              text: "好，先用一份默认档案开始。之后随时可以在「设置 → 档案」里补，或让我重新问一遍。",
            },
          ],
        },
      ]);
      return;
    }

    const merged = { ...answers, ...result.values };
    setAnswers(merged);

    if (result.status === "retry") {
      setMessages([...transcript, retryMessage(result.reply ?? question.question, question.options)]);
      return;
    }

    const next = nextUnanswered(onboardingStep + 1, merged);
    if (next === null) {
      finalizeProfile(merged, transcript);
      return;
    }

    setOnboardingStep(next);
    setMessages([...transcript, askMessage(next)]);
  }

  async function answerOnboardingAi(value: string) {
    const request = new AbortController();
    if (!chatId) return;
    replyRef.current = { controller: request, chatId };
    const userMsg: Message = {
      id: `u-${Date.now()}`,
      role: "user",
      blocks: [{ kind: "text", text: value }],
    };
    const placeholderId = `a-${Date.now()}`;
    const history: ChatMessage[] = [...onbHistory, { role: "user", content: value }];

    setOnbHistory(history);
    setDraft("");
    setMessages((prev) => [
      ...prev,
      userMsg,
      { id: placeholderId, role: "assistant", streaming: true, blocks: [{ kind: "text", text: "" }] },
    ]);
    setStreaming(true);

    const res = await askOnboarding({ profile: answers, history }, request.signal);
    if (request.signal.aborted) return;
    replyRef.current = null;
    setStreaming(false);

    if (!res) {
      setOnboardingMode("local");
      const next = nextUnanswered(0, answers) ?? 0;
      setOnboardingStep(next);
      setMessages((prev) => [
        ...prev.filter((m) => m.id !== placeholderId),
        {
          id: `n-${Date.now()}`,
          role: "assistant",
          blocks: [{ kind: "text", text: "网络有点问题，我先用离线方式继续问。" }],
        },
        askMessage(next),
      ]);
      return;
    }

    const merged = { ...answers, ...res.profile };
    setAnswers(merged);
    setOnbHistory([...history, { role: "assistant", content: res.reply }]);

    const blocks: Block[] = [{ kind: "text", text: res.reply }];

    if (res.complete) {
      const done = commitProfile(merged);
      blocks.push({ kind: "userfile", markdown: buildUserMd(done) });
      blocks.push({
        kind: "choices",
        options: res.options.length
          ? res.options
          : ["讲讲导数的几何意义", "先出一道题试试", "帮我看看我的笔记"],
      });
      setMessages((prev) =>
        prev.map((m) => (m.id === placeholderId ? { ...m, streaming: false, blocks } : m)),
      );
      return;
    }

    if (res.options.length) blocks.push({ kind: "choices", options: res.options });

    setMessages((prev) =>
      prev.map((m) => (m.id === placeholderId ? { ...m, streaming: false, blocks } : m)),
    );
  }

  function stopStreaming() {
    const request = replyRef.current;
    if (!request) return;
    request.controller.abort();
    replyRef.current = null;
    setStreaming(false);
    updateMessages(request.chatId, (current) =>
      current.flatMap((message) => {
        if (!message.streaming) return [message];
        const hasText = message.blocks.some((block) => block.kind !== "text" || block.text.trim());
        return hasText ? [{ ...message, streaming: false }] : [];
      }),
    );
  }

  async function sendText(text: string, note?: NoteReference, attachments: Attachment[] = []) {
    if (!chatId || replyRef.current) return;
    const request = new AbortController();
    replyRef.current = { controller: request, chatId };
    const userTurn: ChatMessage = { role: "user", content: text };
    const history = [...session.history.slice(-19), userTurn];
    const userId = crypto.randomUUID();
    const assistantId = crypto.randomUUID();

    updateSession(chatId, (current) => ({
      history,
      messages: [
        ...current.messages,
        { id: userId, role: "user", blocks: [{ kind: "text", text }], reference: note, attachments: attachments.length ? attachments : undefined },
        { id: assistantId, role: "assistant", streaming: true, blocks: [{ kind: "text", text: "" }] },
      ],
    }));

    const started = new Date();
    setToday(started);
    setActivity((current) => updateActivity(current, started, { turns: 1 }));
    const updatedAt = started.getTime();
    setWorkspace((current) => ({
      ...current,
      conversations: current.conversations.map((chat) => chat.id === chatId ? { ...chat, updatedAt } : chat),
    }));
    setStreaming(true);
    stickToBottom.current = true;

    let content = "";
    const { ok, context } = await streamChat(
      {
        messages: history,
        profile,
        topic: [course?.name, activeChat?.title].filter(Boolean).join(" · "),
        mode,
        reference: note,
        attachments: attachments.length ? attachments.map((item) => ({ name: item.name, mime: item.mime, dataUrl: item.dataUrl })) : undefined,
      },
      (delta) => {
        if (request.signal.aborted) return;
        content += delta;
        const blocks = parseStudyReply(content, true);
        updateMessages(chatId, (current) =>
          current.map((message) => message.id === assistantId ? { ...message, blocks } : message),
        );
      },
      request.signal,
    );
    if (request.signal.aborted) return;

    const hasReply = Boolean(content.trim());
    const example = !hasReply && !note && chatId === SAMPLE_CHAT_ID && /负|左侧|左边/.test(text);
    const response = hasReply
      ? content
      : example ? STREAM_TEXT : "暂时连接不上家教服务。请稍后重试。";
    const blocks = parseStudyReply(response, false);
    const usage = context.usage;
    if (usage) setActivity((current) => updateActivity(current, started, { ...usage, reported: 1 }));
    replyRef.current = null;
    setStreaming(false);
    updateSession(chatId, (current) => ({
      connection: ok && hasReply ? "live" : example ? "example" : "unavailable",
      context: context.estimate || usage ? context : undefined,
      history: hasReply ? [...history, { role: "assistant", content }] : history,
      messages: current.messages.map((message) => message.id === assistantId
        ? { ...message, streaming: false, blocks }
        : message),
    }));
  }

  function send() {
    const text = draft.trim();
    const pending = attachments;
    // 有附件时允许文字为空 —— 「就这张图，帮我看看」也可以只发图
    if ((!text && pending.length === 0) || replyRef.current || !chatId) return;
    updateSession(chatId, () => ({ draft: "", reference: undefined }));
    setAttachments([]);
    if (onboardingStep !== null) {
      answerOnboarding(text);
    } else {
      // 只有图没有文字时给一句默认提问，模型才知道要干什么
      void sendText(text || "请看这张图，帮我讲解一下。", reference, pending);
    }
  }

  function handleChoose(value: string) {
    if (replyRef.current) return;
    if (onboardingStep !== null) {
      setDraft("");
      answerOnboarding(value);
    } else {
      void sendText(value);
    }
  }

  function discardOnboarding() {
    if (!onboardingId) return;
    removeSession(onboardingId);
    setOnboardingId(null);
    setOnboardingStep(null);
    setOnboardingMode("off");
    setAnswers({});
    setOnbHistory([]);
  }

  function createConversation(courseId = FREE_COURSE_ID, draft = "", mode: Mode = "讲解", note?: NoteReference) {
    stopStreaming();
    discardOnboarding();
    const id = crypto.randomUUID();
    const updatedAt = Date.now();
    setWorkspace((current) => {
      const titles = new Set(current.conversations.map((chat) => chat.title));
      let title = "新对话";
      for (let number = 2; titles.has(title); number++) title = "新对话 " + number;
      const group = current.courses.some((course) => course.id === courseId) ? courseId : FREE_COURSE_ID;
      return {
        ...current,
        conversations: [{ id, courseId: group, title, time: "", updatedAt }, ...current.conversations],
        activeId: id,
      };
    });
    updateSession(id, () => ({ draft, mode, reference: note }));
    stickToBottom.current = true;
    setView("chat");
    setMobileOpen(false);
  }

  function openStudyProgress() {
    if (!homeProgress) return;
    pendingProgressScroll.current = homeProgress.id;
    selectConversation(homeProgress.chatId);
  }

  function selectConversation(id: string) {
    if (!workspace.conversations.some((chat) => chat.id === id)) return;
    if (id !== chatId) {
      stopStreaming();
      discardOnboarding();
      stickToBottom.current = true;
      setWorkspace((current) => ({ ...current, activeId: id }));
    }
    setView("chat");
    setMobileOpen(false);
  }

  function navigate(next: AppView) {
    setMobileOpen(false);
    if (next === "chat") {
      if (onboardingId) setView("chat");
      else if (workspace.activeId) selectConversation(workspace.activeId);
      else createConversation();
      return;
    }
    if (onboardingId) {
      stopStreaming();
      discardOnboarding();
    }
    setMobileStatusOpen(false);
    setView(next);
  }

  function togglePin(id: string) {
    setWorkspace((current) => ({
      ...current,
      conversations: current.conversations.map((chat) => chat.id === id ? { ...chat, pinned: !chat.pinned } : chat),
    }));
  }

  function applyWorkspaceAction(name: string, courseId: string) {
    const action = workspaceAction;
    if (!action) return;
    setWorkspaceAction(null);
    if (action.kind === "add-course") {
      const id = crypto.randomUUID();
      setWorkspace((current) => ({ ...current, courses: [...current.courses, { id, name }] }));
    } else if (action.kind === "rename-course") {
      setWorkspace((current) => ({
        ...current,
        courses: current.courses.map((item) => item.id === action.id ? { ...item, name } : item),
      }));
    } else if (action.kind === "delete-course") {
      setWorkspace((current) => ({
        ...current,
        courses: current.courses.filter((item) => item.id !== action.id),
        conversations: current.conversations.map((chat) => chat.courseId === action.id ? { ...chat, courseId: FREE_COURSE_ID } : chat),
      }));
    } else if (action.kind === "edit-chat") {
      setWorkspace((current) => ({
        ...current,
        conversations: current.conversations.map((chat) => chat.id === action.id ? { ...chat, title: name, courseId } : chat),
      }));
    } else {
      if (replyRef.current?.chatId === action.id) stopStreaming();
      removeSession(action.id);
      const wasOpen = action.id === workspace.activeId;
      const next = sortConversations(workspace.conversations.filter((chat) => chat.id !== action.id), true)[0];
      if (wasOpen) {
        stickToBottom.current = true;
        if (!next && !onboardingId && view === "chat") setView("home");
      }
      setWorkspace((current) => ({
        ...current,
        conversations: current.conversations.filter((chat) => chat.id !== action.id),
        activeId: wasOpen ? next?.id ?? null : current.activeId,
      }));
    }
  }

  function openSettings(section: "general" | "profile") {
    setMobileOpen(false);
    setSettingsSection(section);
    setSettingsOpen(true);
  }

  function quoteNote(note: NoteReference) {
    setLibraryTab(null);
    const prompt = "请结合这份笔记，讲讲其中的要点。";
    if (view === "chat" && activeChat) {
      updateSession(activeChat.id, (current) => ({ reference: note, draft: current.draft.trim() ? current.draft : prompt }));
    } else {
      createConversation(FREE_COURSE_ID, prompt, "讲解", note);
    }
  }

  function startTraining(prompt: string) {
    setLibraryTab(null);
    createConversation(FREE_COURSE_ID, prompt, "出题");
  }

  const railProps = {
    title,
    course: courseName,
    context: session.context ?? (hasExampleContext ? SAMPLE_CONTEXT : undefined),
    hasAsked: Boolean(connection) || (chatId !== SAMPLE_CHAT_ID && session.history.some((turn) => turn.role === "user")),
    contextPending: streaming,
    sampleContext: hasExampleContext,
    activity: hasExampleStats && examples ? examples : activity,
    sampleActivity: hasExampleStats,
    today,
    progress,
    onStepToggle: (index: number, selected: boolean) => {
      if (progress) setProgressStep(progress.id, index, selected);
    },
    onOpenLibrary: () => {
      setMobileStatusOpen(false);
      setLibraryTab("notes");
    },
    noteCount: library.notes.length,
  };

  const sidebarProps = {
    view,
    onViewChange: navigate,
    profile: { name: profileName, summary: profileSummary, onOpen: () => openSettings("profile"), onSettings: () => openSettings("general") },
    workspace: onboardingId ? { ...workspace, activeId: null } : workspace,
    onSelectConversation: selectConversation,
    onNewConversation: createConversation,
    onWorkspaceAction: setWorkspaceAction,
    onTogglePin: togglePin,
  };

  return (
    <>
      {/* 启动遮罩：数据读完后淡出；动画结束后自动卸载，不留 backdrop-filter。
          onGone 在遮罩真正卸载时触发，用来同步解除主内容的 inert。 */}
      <BootScreen ready={workspaceLoaded && panelsLoaded} onGone={() => setMaskGone(true)} />
      <div
        // 遮罩期间把主内容整体 inert：既不可点击、不可键盘聚焦，也对屏幕阅读器
        // 隐藏。只靠遮罩挡点击是不够的 —— Tab 键能穿过遮罩聚焦到下面的按钮，
        // 用户会以为按了没反应。遮罩卸载后立刻恢复。
        inert={!maskGone || undefined}
        className={cx(
          "zx-workspace flex h-dvh overflow-hidden bg-[var(--zx-backdrop)] p-2 sm:p-3",
          // 内容在遮罩退场时淡入。只在首屏播一次，避免后续重渲染重播。
          !booted && "zx-boot-content",
        )}
      >
        <div
          id="course-sidebar"
          className={cx(
            "hidden shrink-0 overflow-hidden transition-[width] duration-200 ease-[cubic-bezier(.2,.7,.2,1)] motion-reduce:transition-none lg:block",
            sidebarOpen ? "w-[var(--zx-sidebar-width)]" : "w-0",
          )}
          aria-hidden={!sidebarOpen}
          inert={!sidebarOpen}
        >
          <div className="h-full w-[var(--zx-sidebar-width)] pe-[var(--zx-panel-gap)]"><CourseSidebar {...sidebarProps} /></div>
        </div>

        <main className="zx-workspace-panel flex min-w-0 flex-1 flex-col bg-[var(--zx-page)]">
          <header className="z-10 flex h-[52px] shrink-0 items-center gap-2.5 px-3 sm:px-4">
            <Button
              variant="ghost"
              size="small"
              iconOnly
              aria-label="打开工作区"
              aria-expanded={mobileOpen}
              leadingIcon={RiMenu2Line}
              onClick={() => setMobileOpen(true)}
              className="zx-icon-button lg:hidden"
            />
            <Button
              variant="ghost"
              size="small"
              iconOnly
              aria-label={sidebarOpen ? "收起课程栏" : "展开课程栏"}
              aria-controls="course-sidebar"
              aria-expanded={sidebarOpen}
              title={sidebarOpen ? "收起课程栏" : "展开课程栏"}
              leadingIcon={RiLayoutLeftLine}
              onClick={() => setSidebarOpen((value) => !value)}
              className="zx-icon-button hidden lg:inline-flex"
            />

            {view === "chat" ? (
              <nav aria-label="位置" className="flex min-w-0 items-center gap-1.5 text-[13px] text-[var(--zx-ink-3)]">
                {!onboardingId && (
                  <>
                    <span className="hidden max-w-[11rem] truncate sm:block">{courseName}</span>
                    <RiArrowRightSLine className="hidden size-3.5 shrink-0 text-[var(--zx-icon)] sm:block" aria-hidden />
                  </>
                )}
                <span className="truncate font-medium text-[var(--zx-ink)]">{title}</span>
              </nav>
            ) : (
              <span className="font-serif text-[16px] font-semibold text-[var(--zx-ink)]">
                {view === "home" ? "主页" : "训练"}
              </span>
            )}

            <div className="ms-auto flex shrink-0 items-center gap-1.5">
              {view === "chat" && (
                onboardingId ? (
                  <Chip variant="subtle" color="neutral" className="zx-status-tag zx-progress inline-flex gap-1" data-tone="accent">
                    <ProgressCircle aria-label="建档进度" size="sm" maxValue={ONBOARDING_QUESTIONS.length} value={onboardingAnswered} />
                    <span aria-hidden>建档 {onboardingAnswered} / {ONBOARDING_QUESTIONS.length}</span>
                  </Chip>
                ) : (
                  <>
                    {sample && <Chip variant="subtle" color="neutral" className="zx-status-tag" data-tone="accent">示例对话</Chip>}
                    <Chip variant="subtle" color="neutral" className="zx-status-tag hidden md:inline-flex">
                      {STYLE_LABEL[teach.style] ?? "苏格拉底模式"}
                    </Chip>
                    {connection && (
                      <Chip variant="subtle" color="neutral" className="zx-status-tag hidden sm:inline-flex" data-tone={connection === "live" ? "positive" : "review"}>
                        {connection === "live" ? "DeepSeek 在线" : connection === "example" ? "示例回复" : "服务暂不可用"}
                      </Chip>
                    )}
                    {activeChat && (
                      <ConversationMenu chat={activeChat} label="当前对话选项" onAction={setWorkspaceAction} onTogglePin={togglePin} />
                    )}
                    <Button
                      variant="ghost"
                      size="small"
                      iconOnly
                      aria-label={focusMode ? "退出聚焦阅读" : "聚焦阅读"}
                      aria-pressed={focusMode}
                      title={focusMode ? "退出聚焦阅读" : "聚焦阅读"}
                      leadingIcon={RiFocus3Line}
                      onClick={toggleFocus}
                      className="zx-icon-button hidden lg:inline-flex"
                    />
                    <Button
                      variant="ghost"
                      size="small"
                      iconOnly
                      aria-label={railOpen ? "收起学习状态栏" : "展开学习状态栏"}
                      aria-controls="study-status-panel"
                      aria-expanded={railOpen}
                      leadingIcon={RiLayoutRightLine}
                      onClick={() => setRailOpen((value) => !value)}
                      className="zx-icon-button hidden xl:inline-flex"
                    />
                    <Button
                      variant="ghost"
                      size="small"
                      iconOnly
                      aria-label="打开学习状态"
                      aria-haspopup="dialog"
                      leadingIcon={RiDashboard3Line}
                      onClick={() => setMobileStatusOpen(true)}
                      className="zx-icon-button xl:hidden"
                    />
                  </>
                )
              )}
            </div>
          </header>

          {view === "home" && (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <HomeView
                profile={profile}
                workspace={workspace}
                library={library}
                today={today}
                activity={activity}
                example={examples}
                progress={homeProgress}
                onOpenProgress={homeProgress ? openStudyProgress : undefined}
                onNewConversation={() => createConversation()}
                onEditProfile={() => openSettings("profile")}
                onOpenConversation={selectConversation}
                onOpenPlan={() => setPlanOpen(true)}
                onQuote={quoteNote}
              />
            </div>
          )}

          {view === "training" && (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <TrainingView onStart={startTraining} onOpenWrong={() => setLibraryTab("wrong")} />
            </div>
          )}

          {view === "chat" && (
            <section aria-label="对话" className="flex min-h-0 flex-1 flex-col">
              <div
                ref={scrollRef}
                id="thread-scroll"
                onScroll={(event) => {
                  const el = event.currentTarget;
                  stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
                }}
                className="min-h-0 flex-1 overflow-y-auto"
              >
                <div className={cx(
                  "mx-auto w-full px-3.5 py-5 transition-[max-width] duration-200 motion-reduce:transition-none sm:px-6",
                  focusMode ? "max-w-[820px]" : "max-w-[760px]",
                )}>
                  {messages.length === 0 ? (
                    <EmptyState onPick={(text, nextMode) => {
                      if (chatId) updateSession(chatId, () => ({ draft: text, mode: nextMode }));
                    }} />
                  ) : (
                    <Thread
                      key={chatId}
                      messages={messages}
                      dx={dx}
                      onDxChange={setDx}
                      onChoose={handleChoose}
                      profile={profile}
                      progressChecks={session.progressChecks}
                      onStudyCheck={setProgressStep}
                      onPracticeAttempt={onboardingId ? undefined : recordPractice}
                      onEditProfile={() => openSettings("profile")}
                      onCollect={onboardingId ? undefined : (id, text) => library.collectAnswer(id, title + " · 回复", text)}
                      collectedIds={library.notes.filter((note) => note.source === "answer").map((note) => note.id.slice("answer:".length))}
                    />
                  )}
                </div>
              </div>

              <div className="shrink-0 pb-3">
                <div className={cx(
                  "mx-auto w-full px-3.5 transition-[max-width] duration-200 motion-reduce:transition-none sm:px-6",
                  focusMode ? "max-w-[820px]" : "max-w-[760px]",
                )}>
                  <Composer
                    key={chatId}
                    value={draft}
                    onChange={setDraft}
                    mode={mode}
                    onModeChange={(next) => { if (chatId) updateSession(chatId, () => ({ mode: next })); }}
                    onSend={send}
                    onStop={stopStreaming}
                    streaming={streaming}
                    initializing={loadingFirstQuestion}
                    showModes={onboardingStep === null}
                    placeholder={onboardingStep !== null ? "输入你的回答，或点上面的选项…" : undefined}
                    reference={reference}
                    onRemoveReference={() => { if (chatId) updateSession(chatId, () => ({ reference: undefined })); }}
                    onOpenLibrary={onboardingId ? undefined : () => setLibraryTab("notes")}
                    attachments={attachments}
                    onAttachmentsChange={setAttachments}
                  />
                  {onboardingStep !== null && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-1">
                      <p className="text-[11px] text-[var(--zx-ink-3)]">也可以直接说「跳过」或「先做题」。</p>
                      <button
                        type="button"
                        onClick={skipOnboarding}
                        className="text-[11.5px] text-[var(--zx-ink-3)] underline-offset-2 hover:text-[var(--zx-ink)] hover:underline"
                      >
                        跳过建档
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}
        </main>

        {showRail && (
          <div
            id="study-status-panel"
            className={cx(
              "hidden shrink-0 overflow-hidden transition-[width] duration-200 ease-[cubic-bezier(.2,.7,.2,1)] motion-reduce:transition-none xl:block",
              railOpen ? "w-[var(--zx-status-width)]" : "w-0",
            )}
            aria-hidden={!railOpen}
            inert={!railOpen}
          >
            <div className="h-full w-[var(--zx-status-width)] ps-[var(--zx-panel-gap)]">
              <StatusRail {...railProps} />
            </div>
          </div>
        )}
      </div>

      <Drawer
        isOpen={mobileOpen}
        onOpenChange={setMobileOpen}
        placement="start"
        size="sm"
        aria-label="工作区"
        className="rounded-none border-none bg-transparent shadow-none"
      >
        <CourseSidebar {...sidebarProps} onClose={() => setMobileOpen(false)} />
      </Drawer>
      <Drawer
        isOpen={showRail && mobileStatusOpen}
        onOpenChange={setMobileStatusOpen}
        placement="end"
        size="sm"
        aria-label="学习状态"
        className="rounded-none border-none bg-transparent shadow-none"
      >
        <StatusRail {...railProps} onClose={() => setMobileStatusOpen(false)} />
      </Drawer>
      <SettingsModal
        isOpen={settingsOpen}
        onOpenChange={setSettingsOpen}
        teach={teach}
        onTeachChange={setTeach}
        profile={profile ?? EMPTY_PROFILE}
        onProfileChange={(next) => {
          setProfile(next);
          saveProfile(next);
        }}
        onRestartOnboarding={() => {
          setSettingsOpen(false);
          beginOnboarding();
        }}
        initialSection={settingsSection}
      />
      {workspaceAction && (
        <WorkspaceDialog
          action={workspaceAction}
          workspace={workspace}
          onClose={() => setWorkspaceAction(null)}
          onSave={applyWorkspaceAction}
        />
      )}
      <PlanDrawer isOpen={planOpen} onOpenChange={setPlanOpen} />
      {libraryTab && (
        <LibraryDrawer
          defaultTab={libraryTab}
          isOpen
          onOpenChange={(open) => { if (!open) setLibraryTab(null); }}
          library={library}
          onQuote={quoteNote}
          onPractice={startTraining}
        />
      )}
    </>
  );
}

const STARTERS: { title: string; desc: string; text: string; mode: Mode }[] = [
  { mode: "讲解", title: "讲清一个概念", desc: "从一个生活类比开始", text: "能不能用一个生活中的例子讲讲导数？" },
  { mode: "出题", title: "陪我刷一道题", desc: "按我的水平出题", text: "出一道求切线方程的题，中等难度。" },
  { mode: "批改", title: "帮我改答案", desc: "指出错在第几步", text: "我写了一个答案，帮我看看哪一步错了。" },
  { mode: "画图", title: "画给我看", desc: "把关系画出来", text: "画图解释一下割线和切线的关系。" },
];

function EmptyState({ onPick }: { onPick: (text: string, mode: Mode) => void }) {
  return (
    <div className="flex min-h-[52vh] flex-col items-center justify-center text-center">
      <h2 className="font-serif text-[26px] font-semibold tracking-tight text-[var(--zx-ink)]">
        今天想弄懂什么？
      </h2>
      <p className="mt-2 max-w-[420px] text-[13.5px] leading-relaxed text-[var(--zx-ink-3)]">
        可以直接问概念、贴一道题，或者让我画给你看。我会按你的档案调整讲法。
      </p>

      <div className="mt-7 grid w-full max-w-[560px] grid-cols-1 gap-2 sm:grid-cols-2">
        {STARTERS.map((s) => (
          <button
            key={s.title}
            type="button"
            onClick={() => onPick(s.text, s.mode)}
            className="group flex items-start justify-between gap-3 rounded-xl border border-[var(--zx-line)] bg-[var(--zx-panel)] p-3.5 text-left transition-colors hover:border-[var(--zx-line-strong)]"
          >
            <span>
              <span className="block text-[13.5px] font-medium text-[var(--zx-ink)]">{s.title}</span>
              <span className="mt-0.5 block text-[12px] text-[var(--zx-ink-3)]">{s.desc}</span>
            </span>
            <RiArrowRightLine
              className="mt-1 size-4 shrink-0 text-[var(--zx-ink-3)] transition-transform group-hover:translate-x-0.5"
              aria-hidden
            />
          </button>
        ))}
      </div>
    </div>
  );
}
