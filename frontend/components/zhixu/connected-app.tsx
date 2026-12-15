"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { LayoutGroup, motion, useReducedMotion } from "motion/react";
import { RiAddLine, RiArrowRightSLine, RiBookOpenLine, RiMenu2Line, RiCalendarLine, RiFolderOpenLine, RiRouteLine, RiTaskLine, RiChat3Line, RiUserLine, RiArrowRightUpLine, RiArchiveLine, RiDeleteBinLine, RiListCheck2 } from "@remixicon/react";

import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Textarea } from "@/components/base/textarea/textarea";
import { Modal as BoardModal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";
import { Select, SelectItem } from "@/components/base/select/select";
import { ProgressBar } from "@/components/base/progress/progress";
import { BootScreen } from "@/components/zhixu/boot-screen";
import { CourseSidebar } from "@/components/zhixu/course-sidebar";
import { ConnectedChat } from "@/components/zhixu/connected-chat";
import { ErrorNotice, MaterialsPage, Panel, PlanPage, ProfilePage, TrainingPage, statusLabels, useOperation } from "@/components/zhixu/connected-pages";
import { backend, type Chat, type ChatList, type PlanCollection, type Profile, type Skill, type Space } from "@/components/zhixu/backend-api";
import { FREE_COURSE_ID, type AppView, type WorkspaceDialogState } from "@/components/zhixu/workspace";
import { WelcomeVisual } from "@/components/zhixu/welcome-visual";
import { AIConnection } from "@/components/zhixu/ai-connection";

type View = AppView | "materials" | "plan";
type CourseAction = "archive-course" | "restore-course" | "purge-course";
type Modal = Exclude<WorkspaceDialogState, { kind: "add-course" }> | { kind: "add-course"; next?: View }
  | { kind: "mistake" } | { kind: "purge-chat"; chat: Chat } | { kind: CourseAction; course: Space };
const nav = [
  { id: "home", label: "学习档案", icon: RiUserLine },
  { id: "materials", label: "课堂资料", icon: RiFolderOpenLine },
  { id: "plan", label: "课程计划", icon: RiRouteLine },
  { id: "chat", label: "互动学习", icon: RiChat3Line },
  { id: "training", label: "练习与反馈", icon: RiTaskLine },
] as const;

const shortcuts = [
  { id: "materials", title: "导入课堂资料", note: "上传课件或笔记，梳理知识点", icon: RiFolderOpenLine },
  { id: "plan", title: "制定学习计划", note: "按教材目录和可用时间安排进度", icon: RiRouteLine },
  { id: "training", title: "开始摸底练习", note: "做一组题，找到需要巩固的内容", icon: RiTaskLine },
] as const;

function Welcome({ busy, start, demo, openSettings }: {
  busy: boolean; start: (next: View) => void; demo: () => void; openSettings: () => void;
}) {
  return <div className="zx-welcome">
    <div className="zx-welcome-art">
      <div className="zx-welcome-copy">
        <h1>今天想学点什么？</h1>
        <p>让 CUE 陪你读课件、解难题、做练习。</p>
        <div className="zx-connected-actions">
          <Button variant="primary" leadingIcon={RiAddLine} disabled={busy} onClick={() => start("home")}>新建课程</Button>
          <Button variant="secondary" leadingIcon={RiBookOpenLine} disabled={busy} onClick={demo}>打开机器学习示例</Button>
        </div>
      </div>
      <WelcomeVisual />
    </div>
    <div className="zx-quick-heading">
      <h2>快速开始</h2>
      <button type="button" onClick={openSettings}>AI 设置</button>
    </div>
    <div className="zx-quick-grid">{shortcuts.map(({ id, title, note, icon: Icon }) =>
      <button type="button" key={id} disabled={busy} onClick={() => start(id)}>
        <span className="zx-icon-tile size-10" data-tone="accent"><Icon size={21} aria-hidden /></span>
        <RiArrowRightUpLine className="zx-quick-arrow" size={18} aria-hidden />
        <strong>{title}</strong><span className="zx-connected-muted">{note}</span>
      </button>)}
    </div>
  </div>;
}

export default function ConnectedApp() {
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [archivedCourses, setArchivedCourses] = useState<Space[]>([]);
  const [spaceId, setSpaceId] = useState("");
  const [chats, setChats] = useState<Record<string, Chat[]>>({});
  const [activeId, setActiveId] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [assessmentUpdates, setAssessmentUpdates] = useState<Record<string, string[]>>({});
  const [skills, setSkills] = useState<Skill[]>([]);
  const [view, setView] = useState<View>("home");
  const [modal, setModal] = useState<Modal | null>(null);
  const [mobile, setMobile] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aiLabel, setAiLabel] = useState("");
  const [pins, setPins] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const [practicing, setPracticing] = useState("");
  const [archive, setArchive] = useState<Chat[] | null>(null);
  const [archiveChat, setArchiveChat] = useState<Chat | null>(null);
  const reducedMotion = useReducedMotion();
  const task = useOperation();
  const space = spaces.find((row) => row.course_id === spaceId);
  const profile = profiles[spaceId];
  const currentChats = chats[spaceId] || [];
  const chat = archiveChat || currentChats.find((row) => row.id === activeId);

  async function start() {
    const home = await backend<{ workspaces: Space[] }>("/api/v1/student/");
    const archived = await backend<{ workspaces: Space[] }>("/api/v1/student/?archived=1");
    const entries = await Promise.all(home.workspaces.map(async (row) =>
      [row.course_id, await backend<ChatList>(row.base_url + "/conversations/")] as const));
    setSpaces(home.workspaces);
    setArchivedCourses(archived.workspaces);
    setChats(Object.fromEntries(entries.map(([key, list]) => [key, list.items])));
    setSkills(entries[0]?.[1].skills || []);
    const stored = localStorage.getItem("zhixu:active-course");
    const lastView = localStorage.getItem("zhixu:last-view");
    const next = lastView === "welcome" ? undefined : home.workspaces.find((row) => row.course_id === stored) || home.workspaces[0];
    if (next) {
      setSpaceId(next.course_id);
      const list = entries.find(([key]) => key === next.course_id)?.[1].items || [];
      const last = localStorage.getItem("zhixu:active-chat:" + next.course_id);
      setActiveId(list.find((row) => row.id === last)?.id || list[0]?.id || null);
      if (last && list.some((row) => row.id === last) && lastView === "chat") setView("chat");
    }
    const raw = localStorage.getItem("zhixu:pinned-chats");
    if (raw) {
      try {
        const values: unknown = JSON.parse(raw);
        if (Array.isArray(values)) setPins(values.filter((item): item is string => typeof item === "string"));
      } catch {}
    }
    setReady(true);
  }

  useEffect(() => { void task.run(start); /* The stored workspace is read once per browser load. */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function refreshProfile(target: Space) {
    const updated = await backend<Profile>(target.profile_url);
    setProfiles((old) => ({ ...old, [target.course_id]: updated }));
  }

  useEffect(() => {
    if (space && view === "home") void task.run(() => refreshProfile(space));
  // Profile data is refreshed when entering this specific course's home.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [space, view]);

  function navigate(next: View) {
    setView(next);
    setMobile(false);
    localStorage.setItem("zhixu:last-view", next);
    if (next !== "chat") { setArchive(null); setArchiveChat(null); }
  }

  function returnHome() {
    navigate("home");
    setSpaceId("");
    setActiveId(null);
    setPracticing("");
    localStorage.setItem("zhixu:last-view", "welcome");
  }

  function selectSpace(id: string) {
    setPracticing("");
    setSpaceId(id);
    setActiveId(chats[id]?.[0]?.id || null);
    setArchive(null);
    setArchiveChat(null);
    localStorage.setItem("zhixu:active-course", id);
  }

  function rememberChat(id: string, courseId: string) {
    if (courseId !== spaceId) setPracticing("");
    setSpaceId(courseId);
    setActiveId(id);
    localStorage.setItem("zhixu:active-course", courseId);
    localStorage.setItem("zhixu:active-chat:" + courseId, id);
  }

  function selectConversation(id: string) {
    const courseId = Object.keys(chats).find((key) => chats[key].some((row) => row.id === id));
    if (!courseId) return;
    setArchive(null);
    setArchiveChat(null);
    rememberChat(id, courseId);
    navigate("chat");
  }

  function putChat(target: Space, updated: Chat) {
    setChats((old) => {
      const entries = (old[target.course_id] || []).filter((row) => row.id !== updated.id);
      return { ...old, [target.course_id]: updated.archived ? entries : [updated, ...entries] };
    });
  }

  async function createSpace(name: string, example = false, next: View = "home") {
    const created = await backend<Space>("/api/v1/student/", "POST", { name, use_demo: example });
    const list = await backend<ChatList>(created.base_url + "/conversations/");
    setSpaces((old) => [...old, created]);
    setSkills(list.skills);
    setChats((old) => ({ ...old, [created.course_id]: list.items }));
    setPracticing("");
    setSpaceId(created.course_id);
    setActiveId(null);
    setModal(null);
    localStorage.setItem("zhixu:active-course", created.course_id);
    navigate(next);
    if (next === "chat") await openChat(created);
  }

  async function openChat(target: Space, topic = "") {
    const existing = topic && chats[target.course_id]?.find((row) => row.topic === topic);
    const joined = existing || await backend<Chat>(target.base_url + "/conversations/", "POST", { topic });
    putChat(target, joined);
    setArchive(null);
    setArchiveChat(null);
    rememberChat(joined.id, target.course_id);
    navigate("chat");
  }

  function newConversation(courseId = spaceId) {
    const target = spaces.find((row) => row.course_id === courseId && row.course_id !== FREE_COURSE_ID);
    if (target) void task.run(() => openChat(target));
    else setModal({ kind: "add-course", next: "chat" });
  }

  const workspace = {
    courses: spaces.map((row) => ({ id: row.course_id, name: row.name })),
    conversations: spaces.flatMap((row) => (chats[row.course_id] || []).map((item) => ({
      id: item.id, title: item.title, courseId: row.course_id, time: "",
      updatedAt: Date.parse(item.updated_at), pinned: pins.includes(item.id),
    }))),
    activeId,
  };

  function togglePin(id: string) {
    const updated = pins.includes(id) ? pins.filter((value) => value !== id) : [...pins, id];
    setPins(updated);
    localStorage.setItem("zhixu:pinned-chats", JSON.stringify(updated));
  }

  async function manageCourse(kind: CourseAction, course: Space) {
    const endpoint = course.base_url + "/workspace/";
    const id = course.course_id;
    if (kind === "restore-course") {
      const restored = await backend<Space>(endpoint, "PATCH", { archived: false });
      setArchivedCourses((old) => old.filter((row) => row.course_id !== id));
      setSpaces((old) => [...old, restored]);
      setModal(null);
      const list = await backend<ChatList>(course.base_url + "/conversations/");
      setChats((old) => ({ ...old, [id]: list.items }));
      setSkills(list.skills);
      return;
    }
    if (kind === "archive-course") {
      const archived = await backend<Space>(endpoint, "PATCH", { archived: true });
      setArchivedCourses((old) => [...old, archived]);
    } else {
      await backend(endpoint, "DELETE");
      setArchivedCourses((old) => old.filter((row) => row.course_id !== id));
      localStorage.removeItem("zhixu:active-chat:" + id);
    }
    setSpaces((old) => old.filter((row) => row.course_id !== id));
    if (spaceId === id) {
      localStorage.removeItem("zhixu:active-course");
      returnHome();
      setMobile(mobile);
    }
  }

  function submitModal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") || "").trim();
    const action = modal;
    if (!action) return;
    void task.run(async () => {
      if (action.kind === "add-course") return createSpace(name, false, action.next);
      if ("course" in action) {
        await manageCourse(action.kind, action.course);
      } else if (action.kind === "purge-chat") {
        if (!space) return;
        await backend(space.base_url + "/conversations/" + action.chat.id + "/", "DELETE");
        setArchive((previous) => previous?.filter((item) => item.id !== action.chat.id) ?? null);
        if (archiveChat?.id === action.chat.id) setArchiveChat(null);
      } else if (action.kind === "mistake") {
        if (!space) return;
        if (!(data.get("file") as File | null)?.size) data.delete("file");
        await backend(space.base_url + "/mistakes/", "POST", data);
        await refreshProfile(space);
      } else if (action.kind === "rename-course") {
        const target = spaces.find((row) => row.course_id === action.id);
        if (!target) return;
        const updated = await backend<Space>(target.base_url + "/workspace/", "PATCH", { name });
        setSpaces((old) => old.map((row) => row.course_id === updated.course_id ? updated : row));
      } else if (action.kind === "edit-chat" || action.kind === "delete-chat") {
        const course = workspace.conversations.find((row) => row.id === action.id)?.courseId;
        const target = spaces.find((row) => row.course_id === course);
        if (!target) return;
        const updated = await backend<Chat>(target.base_url + "/conversations/" + action.id + "/", "PATCH",
          action.kind === "edit-chat" ? { title: name } : { archived: true });
        putChat(target, updated);
        if (updated.archived && activeId === updated.id) setActiveId(null);
      }
      setModal(null);
    });
  }

  const searchConversations = useCallback(async (query: string) => {
    const filter = new URLSearchParams({ q: query });
    const results = await Promise.all(spaces.map((row) =>
      backend<ChatList>(row.base_url + "/conversations/?" + filter)));
    return new Set(results.flatMap((row) => row.items.map((chat) => chat.id)));
  }, [spaces]);

  const sidebarProps = {
    connected: true,
    settings: ready ? { onOpen: () => { setMobile(false); setSettingsOpen(true); }, status: aiLabel } : undefined,
    onHome: returnHome,
    searchConversations,
    view: (view === "chat" || view === "training" ? view : "home") as AppView,
    onViewChange: (next: AppView) => !space && next !== "home" ? setModal({ kind: "add-course", next }) : navigate(next),
    activeCourse: spaceId,
    archivedCourses: archivedCourses.map((row) => ({ id: row.course_id, name: row.name })),
    onCourseAction: (kind: CourseAction, id: string) => {
      const course = [...spaces, ...archivedCourses].find((row) => row.course_id === id);
      if (course) setModal({ kind, course });
    },
    onCourse: (id: string) => { selectSpace(id); navigate("home"); },
    workspace,
    onSelectConversation: selectConversation,
    onNewConversation: newConversation,
    onWorkspaceAction: setModal,
    onTogglePin: togglePin,
  };

  const formTitle = modal ? ({
    "add-course": "新建课程", "rename-course": "重命名课程", "edit-chat": "重命名对话", "delete-chat": "归档对话",
    "delete-course": "课程", mistake: "导入错题", "purge-chat": "删除对话",
    "archive-course": "归档课程", "restore-course": "恢复课程", "purge-course": "删除课程",
  })[modal.kind] : "";
  const defaultName = modal?.kind === "rename-course" ? spaces.find((row) => row.course_id === modal.id)?.name
    : modal?.kind === "edit-chat" ? workspace.conversations.find((row) => row.id === modal.id)?.title : "";
  const creatingCourse = modal?.kind === "add-course";
  const purging = modal?.kind === "purge-chat" || modal?.kind === "purge-course";
  const archiving = modal?.kind === "delete-chat" || modal?.kind === "archive-course";
  const confirming = purging || archiving || modal?.kind === "restore-course";
  return <div className="zx-workspace zx-connected-workspace">
    <BootScreen ready={ready || Boolean(task.error)} />
    <div className="zx-connected-sidebar"><CourseSidebar {...sidebarProps} /></div>
    {mobile && <div className="zx-connected-overlay" onClick={() => setMobile(false)}>
      <div className="zx-connected-mobile" onClick={(event) => event.stopPropagation()}><CourseSidebar {...sidebarProps} onClose={() => setMobile(false)} /></div>
    </div>}
    <main className="zx-workspace-panel zx-connected-main">
      <header className="zx-connected-top">
        <Button iconOnly variant="ghost" size="small" leadingIcon={RiMenu2Line} className="lg:hidden" aria-label="打开工作区" onClick={() => setMobile(true)} />
        {space ? <>
          <LayoutGroup id="cue-course-navigation"><nav aria-label="课程学习流程">{nav.map(({ id, label, icon: Icon }) =>
            <button type="button" key={id} aria-current={view === id ? "page" : undefined}
              onClick={() => navigate(id)}>
              {view === id && !reducedMotion && <motion.span className="zx-nav-highlight" layoutId="current"
                transition={{ type: "spring", stiffness: 440, damping: 37 }} aria-hidden="true" />}
              <Icon size={16} aria-hidden />{label}
            </button>)}</nav></LayoutGroup>
          {view === "chat" && <div className="zx-chat-title">
            <h1 title={chat?.title}>{chat?.title || "互动学习"}</h1>
            <Button variant="ghost" size="small" iconOnly leadingIcon={RiArchiveLine} aria-label={archive ? "收起归档" : "查看归档"} title={archive ? "收起归档" : "查看归档"} onClick={() => void task.run(async () => {
            if (archive) { setArchive(null); setArchiveChat(null); }
            else setArchive((await backend<ChatList>(space.base_url + "/conversations/?archived=1")).items);
          })} />
          </div>}
          <Select aria-label="当前课程" className="zx-course-picker" size="sm" selectedKey={spaceId}
            onSelectionChange={(key) => { if (typeof key === "string" && key !== spaceId) selectSpace(key); }}>
            {spaces.map(row => <SelectItem key={row.course_id} id={row.course_id}>{row.name}</SelectItem>)}
          </Select>
        </> : <div className="zx-connected-row grow">
          <strong>学习空间</strong>
          {ready && <span className="zx-connected-actions zx-connected-muted"><RiCalendarLine size={16} aria-hidden />
            {new Date().toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "long" }).replace("星期", " · 星期")}</span>}
        </div>}
      </header>
      <div className="zx-connected-scroll" key={spaceId + view}>
        {modal === null && <ErrorNotice message={task.error} />}
        {!ready ? <div className="zx-connected-empty"><h1>CUE</h1><p>{task.busy ? "正在连接学习服务…" : "准备进入学习工作区。"}</p>
          {!task.busy && <Button variant="secondary" onClick={() => void task.run(start)}>重试连接</Button>}</div>
        : !space ? <Welcome busy={task.busy} start={(next) => setModal({ kind: "add-course", next })}
            demo={() => void task.run(() => createSpace("机器学习入门", true))} openSettings={() => setSettingsOpen(true)} />
        : view === "home" ? <ProfilePage key={spaceId} space={space} profile={profile || null} refresh={() => refreshProfile(space)}
          onMaterials={() => navigate("materials")} assessmentUpdates={assessmentUpdates[spaceId] || []} />
        : view === "materials" ? <MaterialsPage key={spaceId} space={space} onPlan={() => navigate("plan")}
          onBaseline={() => { setPracticing(""); navigate("training"); }} onMistakes={() => setModal({ kind: "mistake" })} />
        : view === "plan" ? <PlanPage key={spaceId} space={space} onLearn={(topic) => void task.run(() => openChat(space, topic))} />
        : view === "training" ? <TrainingPage key={spaceId} space={space} topic={practicing} onProfile={() => navigate("home")}
          onAssessment={(updated, topics) => {
            setProfiles((old) => ({ ...old, [spaceId]: updated }));
            setAssessmentUpdates((old) => ({ ...old, [spaceId]: topics }));
          }} />
        : <>
          
          {archive && <Panel title="已归档对话">
            {archive.length ? archive.map((row) => <div key={row.id} className="zx-connected-row zx-connected-topic">
              <Button variant="ghost" onClick={() => setArchiveChat(row)}>{row.title}</Button>
              <div className="zx-connected-actions">
                <Button variant="secondary" size="xs" disabled={task.busy} onClick={() => void task.run(async () => {
                  const updated = await backend<Chat>(space.base_url + "/conversations/" + row.id + "/", "PATCH", { archived: false });
                  putChat(space, updated);
                  setArchive((old) => old?.filter((item) => item.id !== row.id) || []);
                  setArchiveChat(null);
                  rememberChat(row.id, spaceId);
                })}>恢复对话</Button>
                <Button variant="danger" size="xs" disabled={task.busy} onClick={() => setModal({ kind: "purge-chat", chat: row })}>删除对话</Button>
              </div>
            </div>) : <p className="zx-connected-muted">暂无归档对话。</p>}
          </Panel>}
          {chat ? <ConnectedChat key={chat.id + String(chat.archived)} space={space} chat={chat} skills={skills}
            onChange={(updated) => putChat(space, updated)}
            onFork={(branch) => { putChat(space, branch); setArchiveChat(null); setArchive(null); rememberChat(branch.id, spaceId); }}
            onLibrary={() => navigate("materials")}
            onPractice={(topic) => { setPracticing(topic); navigate("training"); }} />
          : <Panel title="开始互动学习"><div className="zx-connected-actions"><Button variant="primary" onClick={() => newConversation()}>新建对话</Button>
            <Button variant="secondary" trailingIcon={RiArrowRightSLine} onClick={() => navigate("plan")}>从课程计划开始</Button></div></Panel>}
        </>}
      </div>
    </main>
    {ready && <AIConnection open={settingsOpen} setOpen={setSettingsOpen} onStatus={setAiLabel} />}
    {space && <LiveStatus key={spaceId + chat?.updated_at + view} space={space} onPlan={() => navigate("plan")} />}
    {modal && <BoardModal isOpen size="sm" aria-label={creatingCourse ? formTitle : undefined}
      onOpenChange={(open) => { if (!open && !task.busy) setModal(null); }}>
      <ModalHeader title={creatingCourse ? undefined : formTitle}
        icon={purging ? RiDeleteBinLine : archiving ? RiArchiveLine : modal.kind === "edit-chat" ? RiChat3Line : RiBookOpenLine}
        description={modal.kind === "purge-chat" ? "将永久删除「" + modal.chat.title + "」及其中的消息。删除后无法恢复。"
          : modal.kind === "purge-course" ? "将永久删除「" + modal.course.name + "」及其课堂资料、对话、计划和学习记录。删除后无法恢复。"
          : modal.kind === "archive-course" ? "「" + modal.course.name + "」将移入侧栏的「已归档课程」，资料和学习记录会保留。"
          : modal.kind === "restore-course" ? "将「" + modal.course.name + "」移回课程列表。"
          : modal.kind === "delete-chat" ? "归档后可从「查看归档」恢复这段对话。" : undefined} />
      <form onSubmit={submitModal}>
        <ModalBody className="space-y-3 px-4">
          {modal.kind === "mistake" ? <>
            <Input label="知识点（可选）" name="topic" maxLength={100} autoFocus />
            <Textarea label="错题内容" name="question" rows={3} maxLength={16000} />
            <label className="zx-file-field">或上传错题文件<input name="file" type="file" accept=".md,.txt,.pdf,.docx,.pptx" /></label>
          </> : !confirming && <Input label={modal.kind === "edit-chat" ? "对话标题" : "课程名称"}
            placeholder={modal.kind === "edit-chat" ? "例如，第三章错题复盘" : "例如，人工智能导论"}
            name="name" defaultValue={defaultName} maxLength={100} isRequired pattern={String.raw`.*\S.*`} autoFocus />}
          <ErrorNotice message={task.error} />
        </ModalBody>
        <ModalFooter className="px-4">
          <Button variant="secondary" size="small" disabled={task.busy} onClick={() => setModal(null)}>取消</Button>
          <Button type="submit" variant={purging ? "danger" : "primary"} size="small" disabled={task.busy}>
            {purging ? "确认删除" : archiving ? "归档" : modal.kind === "restore-course" ? "恢复" : modal.kind === "add-course" ? "创建课程" : "保存"}
          </Button>
        </ModalFooter>
      </form>
    </BoardModal>}
  </div>;
}

function LiveStatus({ space, onPlan }: { space: Space; onPlan: () => void }) {
  const [plans, setPlans] = useState<PlanCollection>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    void backend<PlanCollection>(space.base_url + "/plan/").then((data) => { if (current) setPlans(data); })
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [space.base_url]);
  const topics = plans?.active?.chapters.flatMap((row) => row.topics) || [];
  return <aside aria-label="学习状态" className="zx-workspace-panel zx-connected-status">
    <h2>学习状态</h2>
    <section className="zx-rail-progress rounded-2xl border p-3">
      <h3 className="zx-connected-actions text-sm font-medium"><RiListCheck2 size={16} aria-hidden />学习进度</h3>
      <p className="zx-connected-muted">{space.name}</p>
    {topics.length ? <>
      <ProgressBar label="掌握进度" maxValue={topics.length} value={topics.filter((row) => row.status === "mastered").length} />
      {topics.map((topic) => <div className="zx-connected-row zx-connected-topic" key={topic.key}>
        <span>{topic.name}</span><small className="zx-status-tag" data-tone={topic.status === "mastered" ? "positive" : topic.status === "doubt" ? "review" : "accent"}>{statusLabels[topic.status]}</small></div>)}
    </> : <p className="zx-connected-muted">{failed ? "暂时无法读取进度。" : plans
      ? "确认课程计划后查看学习进度。" : "正在读取课程进度…"}</p>}
    </section>
    <Button variant="secondary" size="small" leadingIcon={RiRouteLine} onClick={onPlan}>打开课程计划</Button>
  </aside>;
}
