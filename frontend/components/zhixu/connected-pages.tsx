"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { RiArrowRightLine, RiBookOpenLine, RiFileUploadLine } from "@remixicon/react";

import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Textarea } from "@/components/base/textarea/textarea";
import { Select, SelectItem } from "@/components/base/select/select";
import { Radio, RadioGroup } from "@/components/base/radio/radio";
import { ProgressBar } from "@/components/base/progress/progress";
import { AssessmentReveal, MaterialOutline, PlanRoute, sourceLocation } from "@/components/zhixu/learning-visuals";
import { MaterialGraph } from "@/components/zhixu/material-graph";
import { backend, type Concept, type Material, type MaterialRelation, type Outline, type Portrait, type PortraitLine, type Profile, type Results,
  type Plan, type PlanCollection, type PlanPreview, type Space } from "@/components/zhixu/backend-api";

export const statusLabels: Record<string, string> = {
  unseen: "待摸底", learning: "学习中", doubt: "需巩固", mastered: "已掌握",
  consolidating: "正在巩固", priority_support: "建议优先复习", imported_mistakes: "有错题依据",
  understood: "已理解", needs_review: "还需复习", misclassified: "归类有误",
};

export function useOperation() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await operation();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "本次请求失败，请重试。");
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}

export function Panel({ children, title }: { children: ReactNode; title?: string }) {
  return <section className="zx-connected-panel">{title && <h2>{title}</h2>}{children}</section>;
}

export function ErrorNotice({ message }: { message?: string }) {
  return message ? <p className="zx-connected-error" role="alert">{message}</p> : null;
}

export function Headline({ title, children }: { title: string; children?: ReactNode }) {
  return <header className="zx-connected-heading"><h1>{title}</h1>{children && <div>{children}</div>}</header>;
}

const foundations = { beginning: "刚入门", developing: "了解基本概念", strong: "能应用基本方法" };
const styles = { analogy: "直观类比", deduction: "严谨推导", guided: "提示与追问" };
const paces = { slow: "小步讲解", steady: "讲练适中", fast: "直达核心" };

function Choice({ name, label, values, initial }: { name: string; label: string; values: Record<string, string>; initial: string }) {
  return <Select label={label} name={name} defaultSelectedKey={initial} className="min-w-0" triggerClassName="w-full">
    {Object.entries(values).map(([key, value]) => <SelectItem key={key} id={key}>{value}</SelectItem>)}
  </Select>;
}

function PortraitPanel({ portrait, endpoint, refresh, children, assessmentUpdates }: {
  portrait: Portrait; endpoint: string; refresh: () => Promise<void>; children?: ReactNode; assessmentUpdates: string[];
}) {
  const discussion = useOperation();
  const summary = useOperation();
  const [selected, setSelected] = useState<PortraitLine>();
  const [reply, setReply] = useState("");
  const [message, setMessage] = useState("");

  function generate() {
    void summary.run(async () => {
      await backend(endpoint, "POST", { action: "generate" });
      await refresh();
    });
  }

  useEffect(() => {
    if (portrait.can_generate) generate();
    // The course key resets the panel when switching workspaces.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endpoint, portrait.can_generate]);

  function send(action: "ask" | "correct") {
    if (!selected || !message.trim()) return;
    void discussion.run(async () => {
      const result = await backend<{ reply: string }>(endpoint, "POST", {
        action, key: selected.key, quote: selected.text, message: message.trim(),
      });
      setReply(result.reply);
      setMessage("");
      if (action === "correct") await refresh();
    });
  }

  return <Panel title="学习画像">
    <div className="zx-connected-row">
      <p className="zx-connected-muted" aria-live="polite">{summary.busy ? "正在总结学习记录…" : portrait.mode === "ai" ? "AI 总结" : "根据档案和学习记录整理"}</p>
      {portrait.can_generate && !summary.busy && <Button size="xs" variant="secondary" onClick={generate}>更新 AI 总结</Button>}
    </div>
    <ErrorNotice message={summary.error} />
    <ul className="zx-connected-stack">
      {portrait.lines.map(line => <li key={line.key} className="zx-connected-topic"
        data-assessment-update={line.key === "weakness" && assessmentUpdates.length > 0 || undefined}>
        <div className="zx-connected-row">
          <strong>{line.label}</strong>
          {line.feedback && <span className="zx-status-tag" data-tone="review">待核对</span>}
        </div>
        <p className={line.feedback ? "zx-connected-muted" : undefined}>{line.text}</p>
        {line.key === "weakness" && assessmentUpdates.length > 0 && <div className="zx-connected-actions" aria-label="本次摸底新增待巩固">
          <small>本次摸底新增</small>
          {assessmentUpdates.map((name) => <span key={name} className="zx-status-tag" data-tone="review">{name}</span>)}
        </div>}
        <div className="zx-connected-row">
          <details>
            <summary>查看依据</summary>
            <p className="whitespace-pre-line">{line.detail}</p>
            {line.feedback && <p>你的纠正：{line.feedback}</p>}
          </details>
          <Button size="xs" variant="secondary" disabled={discussion.busy} aria-label={"引用" + line.label} onClick={() => {
            setSelected(line); setMessage(""); setReply("");
          }}>引用</Button>
        </div>
      </li>)}
    </ul>
    {selected && <form className="zx-connected-stack" aria-label="讨论画像引用" onSubmit={(event) => {
      event.preventDefault();
      send("ask");
    }}>
      <blockquote className="zx-connected-topic">引用 · {selected.text}</blockquote>
      <Textarea label="关于这句话" placeholder="可以询问含义、判断依据，或说明哪里不对" rows={2} maxLength={500}
        value={message} onChange={setMessage} />
      <div className="zx-connected-actions">
        <Button type="submit" size="small" variant="primary" disabled={discussion.busy || !message.trim()}>发送提问</Button>
        <Button type="button" size="small" variant="secondary" disabled={discussion.busy || !message.trim()}
          onClick={() => send("correct")}>提交纠正</Button>
        <Button type="button" size="small" variant="ghost" disabled={discussion.busy} onClick={() => setSelected(undefined)}>取消引用</Button>
      </div>
      <ErrorNotice message={discussion.error} />
      {reply && <p role="status" className="whitespace-pre-line">{reply}</p>}
    </form>}
    {children}
  </Panel>;
}

export function ProfilePage({ space, profile, refresh, onMaterials, assessmentUpdates }: {
  space: Space; profile: Profile | null; refresh: () => Promise<void>;
  onMaterials: () => void; assessmentUpdates: string[];
}) {
  const task = useOperation();
  const [editing, setEditing] = useState(false);
  const [selection, setSelection] = useState<Concept | null>(null);
  const [notice, setNotice] = useState("");
  if (!profile) return <p className="zx-connected-muted">正在读取学习档案…</p>;
  const prefs = profile.questionnaire;
  const established = Boolean(prefs.foundation);
  const cards = [...profile.concept_cards].sort((a, b) => priority(a) - priority(b));
  const revisionOptions = { understood: "已理解", needs_review: "还需复习", misclassified: "归类有误" };

  function savePreferences(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    void task.run(async () => {
      await backend(space.base_url + "/intake/", "POST", data);
      await refresh();
      setEditing(false);
      setNotice("学习偏好已保存。");
    });
  }

  function saveRevision(method: string, data: object) {
    void task.run(async () => {
      await backend(profile!.revision_url, method, data);
      await refresh();
      setSelection(null);
      setNotice(method === "DELETE" ? "已撤回修订。" : "已保存修订。");
    });
  }

  function concept(card: Concept) {
    return <article className="zx-connected-topic" key={card.key} data-assessment-update={assessmentUpdates.includes(card.name) || undefined}>
      <div className="zx-connected-row"><strong>{card.name}</strong><span className="zx-status-tag" data-tone={card.system_state === "mastered" ? "positive" : card.system_state === "priority_support" ? "review" : "accent"}>{statusLabels[card.system_state]}</span></div>
      <p className="zx-connected-muted">{card.mastery == null ? card.mistake_ids.length + " 条错题" : "掌握度 " + Math.round(card.mastery * 100) + "%"}
        {card.revision && " · 我的修订：" + statusLabels[card.revision.state]}</p>
      {card.mastery != null && <ProgressBar size="sm" aria-label={card.name + "掌握度"} value={Math.round(card.mastery * 100)} />}
      <details>
        <summary>查看依据或修订</summary>
        {card.attempted_count > 0 && <p>作答 {card.attempted_count} 次，答对 {card.correct_count} 次。</p>}
        {profile!.imported_mistakes.filter((row) => card.mistake_ids.includes(row.id)).map((row) =>
          <blockquote key={row.id}>{row.question}</blockquote>)}
        {card.revision?.reason && <p>修订理由：{card.revision.reason}</p>}
        <Button size="xs" variant="secondary" onClick={() => setSelection(card)}>修订判断</Button>
      </details>
    </article>;
  }

  return <>
    <header className="zx-home-hero zx-profile-hero">
      <div className="zx-profile-title"><span className="zx-connected-muted">学习档案</span>
        <h1>{space.name}</h1>
      </div>
    </header>
    <Panel>
      {established && !editing ? <>
        <p className="zx-connected-goal">{prefs.goal || "学习偏好"}</p>
        <p className="zx-connected-muted">{foundations[prefs.foundation as keyof typeof foundations]} · {styles[prefs.style as keyof typeof styles]} · {paces[prefs.pace as keyof typeof paces] || paces.steady} · 每天 {prefs.daily_minutes} 分钟</p>
        <Button variant="secondary" size="small" onClick={() => setEditing(true)}>修改学习偏好</Button>
      </> : <form className="zx-connected-form" onSubmit={savePreferences}>
        <Input className="full" label="学习目标" name="goal" defaultValue={prefs.goal} maxLength={400} placeholder="例如：掌握梯度下降" />
        <div className="zx-preference-fields">
          <Choice name="foundation" label="当前基础" values={foundations} initial={prefs.foundation || "beginning"} />
          <label className="zx-number-field">每天学习时长（分钟）<input name="daily_minutes" type="number" min={5} max={480} defaultValue={prefs.daily_minutes || 40} required /></label>
        </div>
        <div className="zx-preference-fields">
          <Choice name="style" label="讲解偏好" values={styles} initial={prefs.style || "analogy"} />
          <Choice name="pace" label="互动节奏" values={paces} initial={prefs.pace || "steady"} />
        </div>
        <details className="full"><summary>补充信息（可选）</summary><div className="zx-connected-form">
          <Input label="年级" name="grade" maxLength={80} defaultValue={prefs.grade} />
          <Input label="专业" name="major" maxLength={100} defaultValue={prefs.major} />
          <Input label="已有成绩或自评" name="prior_score" maxLength={150} defaultValue={prefs.prior_score} />
          <Input label="常错知识点" name="weak_areas" maxLength={600} defaultValue={prefs.weak_areas} />
          <Textarea className="full" label="已学先修课程" name="prerequisites" rows={2} maxLength={800} defaultValue={prefs.prerequisites} />
        </div></details>
        <div className="full zx-connected-actions"><Button type="submit" variant="primary" disabled={task.busy}>保存学习偏好</Button>
          {established && <Button variant="ghost" onClick={() => setEditing(false)}>取消</Button>}</div>
      </form>}
    </Panel>
    <PortraitPanel portrait={profile.portrait} endpoint={space.base_url + "/profile/portrait/"} refresh={refresh}
      assessmentUpdates={assessmentUpdates}>
      {cards.length > 0 && <details><summary>查看知识点依据</summary>
        <div className="zx-connected-stack">{cards.map(concept)}</div>
      </details>}
    </PortraitPanel>
    <Panel>
      <div className="zx-connected-row">
        <p className="zx-connected-muted">导入课件、笔记、练习或错题。</p>
        <Button variant="secondary" trailingIcon={RiArrowRightLine} onClick={onMaterials}>前往课堂资料</Button>
      </div>
    </Panel>
    {selection && <Panel title={selection.name + " · 修订判断"}>
      <form className="zx-connected-form" key={selection.key} onSubmit={(event) => {
        event.preventDefault();
        saveRevision("POST", { target_key: selection.key, ...Object.fromEntries(new FormData(event.currentTarget)) });
      }}>
        <Choice name="state" label="我的判断" values={revisionOptions} initial={selection.revision?.state || "needs_review"} />
        <Input label="理由（可选）" name="reason" maxLength={500} defaultValue={selection.revision?.reason} />
        <div className="full zx-connected-actions"><Button type="submit" variant="primary" disabled={task.busy}>保存修订</Button>
          {selection.revision && <Button variant="secondary" disabled={task.busy} onClick={() => saveRevision("DELETE", { target_key: selection.key })}>撤回修订</Button>}
          <Button variant="ghost" onClick={() => setSelection(null)}>取消</Button></div>
      </form>
    </Panel>}
    <ErrorNotice message={task.error} />
    <p role="status" className="zx-connected-muted">{notice}</p>
  </>;
}

function priority(card: Concept) {
  if (card.revision?.state === "needs_review") return 0;
  if (card.revision) return 4;
  return { priority_support: 1, imported_mistakes: 1, consolidating: 2, mastered: 3, unseen: 3 }[card.system_state];
}

export function MaterialsPage({ space, onPlan, onBaseline, onMistakes }: {
  space: Space; onPlan: () => void; onBaseline: () => void; onMistakes: () => void;
}) {
  const task = useOperation();
  const base = space.base_url + "/files/";
  const [files, setFiles] = useState<Material[]>([]);
  const [selected, setSelected] = useState<Material>();
  const [outline, setOutline] = useState<Outline>();
  const [loadingOutline, setLoadingOutline] = useState(false);
  const [queue, setQueue] = useState<File[]>([]);
  const [uploadProgress, setUploadProgress] = useState("");
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const [links, setLinks] = useState<MaterialRelation[]>([]);
  const [graphRevision, setGraphRevision] = useState(0);
  const [graphError, setGraphError] = useState("");
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    let current = true;
    void backend<{ files: Material[] }>(base).then((data) => {
      if (!current) return;
      setFiles(data.files);
      setSelected(data.files[0]);
    }).catch(() => { if (current) void task.run(async () => { throw new Error("无法读取资料，请重新进入本页。"); }); });
    return () => { current = false; };
  // The course key resets this page when the course changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base]);
  useEffect(() => {
    let current = true;
    void backend<{ links: MaterialRelation[] }>(base + "graph/")
      .then(({ links }) => { if (current) { setLinks(links); setGraphError(""); } })
      .catch(() => { if (current) setGraphError("暂时无法读取资料关联。"); });
    return () => { current = false; };
  }, [base, graphRevision]);
  useEffect(() => {
    let current = true;
    if (selected) {
      setLoadingOutline(true);
      setOutline(undefined);
      void backend<Outline>(selected.outline_url).then((data) => { if (current) setOutline(data); })
        .catch(() => { if (current) void task.run(async () => { throw new Error("无法读取此资料的梳理结果。"); }); })
        .finally(() => { if (current) setLoadingOutline(false); });
    }
    return () => { current = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  function importFiles(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!queue.length || task.busy) return;
    void task.run(async () => {
      const accepted: Material[] = [];
      const failed: File[] = [];
      const messages: string[] = [];
      setUploadErrors([]);
      for (const [index, file] of queue.entries()) {
        if (!mounted.current) return;
        setUploadProgress("正在导入 " + (index + 1) + " / " + queue.length + " · " + file.name);
        const data = new FormData();
        data.set("file", file);
        try {
          const material = await backend<Material>(base, "POST", data);
          accepted.push(material);
          setFiles((old) => old.some((row) => row.id === material.id) ? old : [...old, material]);
        } catch (error) {
          failed.push(file);
          messages.push(file.name + " · " + (error instanceof Error ? error.message : "导入失败，请重试。"));
        }
      }
      const first = accepted[0];
      if (first) {
        choose(first.id, first);
        setGraphRevision((revision) => revision + 1);
      }
      setQueue(failed);
      setUploadErrors(messages);
      setUploadProgress("已导入 " + accepted.length + " 份" + (failed.length ? " · " + failed.length + " 份可重试" : "。"));
    });
  }

  function startOutline(material: Material) {
    void task.run(async () => {
      while (mounted.current) {
        const update = await backend<Outline>(material.outline_url, "POST");
        setOutline((current) => current && update.mode === "local" ? { ...current, generation: update.generation } : update);
        if (update.mode === "ai" || !update.generation) {
          setGraphRevision((revision) => revision + 1);
          return;
        }
        if (update.generation.running) await new Promise((resolve) => window.setTimeout(resolve, 1500));
      }
    });
  }

  function choose(id: string, file = files.find((row) => row.id === id)) {
    if (file && selected?.id !== id) { setOutline(undefined); setSelected(file); }
  }

  const related = links.filter(({ source, target }) => source === selected?.id || target === selected?.id);

  return <>
    <Headline title="课堂资料">
      <div className="zx-connected-actions">
        <Button variant="secondary" trailingIcon={RiArrowRightLine} onClick={onPlan}>制定课程计划</Button>
        <Button variant="secondary" trailingIcon={RiArrowRightLine} onClick={onBaseline}>前往摸底</Button>
      </div>
    </Headline>
    <Panel title="资料库">
      <form className="zx-connected-form" onSubmit={importFiles}>
        <label className="full zx-file-field">
          <span className="zx-file-art" aria-hidden />上传课件、笔记或练习
          <small>PDF、PPTX、DOCX、Markdown 或 TXT · 可多选 · 单份最多 25 MB</small>
          <span className="zx-material-picker">选择文件</span>
          <input className="sr-only" name="file" type="file" accept=".pdf,.pptx,.docx,.md,.txt" multiple disabled={task.busy}
            onChange={(event) => {
              const chosen = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = "";
              if (!chosen.length) return;
              setQueue(chosen);
              setUploadErrors([]);
              setUploadProgress("");
            }} />
        </label>
        {queue.length > 0 && <ul className="full zx-connected-stack" aria-label="待导入资料">
          {queue.map((file, index) => <li key={file.name + ":" + index} className="zx-connected-row">
            <span className="min-w-0 break-all">{file.name}</span>
            <Button size="xs" variant="ghost" disabled={task.busy} aria-label={"移除 " + file.name}
              onClick={() => setQueue((old) => old.filter((_, i) => i !== index))}>移除</Button>
          </li>)}
        </ul>}
        <div className="full zx-connected-actions">
          <Button type="submit" variant="primary" disabled={task.busy || !queue.length} leadingIcon={RiFileUploadLine}>
            {uploadErrors.length > 0 && queue.length > 0 ? "重试导入" : "导入资料"}
          </Button>
          <Button type="button" variant="secondary" disabled={task.busy} onClick={onMistakes}>导入错题</Button>
        </div>
        {uploadProgress && <p className="full zx-connected-muted" role="status">{uploadProgress}</p>}
        {uploadErrors.length > 0 && <ul className="full zx-connected-error" role="alert">
          {uploadErrors.map((message, index) => <li key={index}>{message}</li>)}
        </ul>}
      </form>
      <div className="zx-connected-stack">{files.map((file) =>
        <Button key={file.id} variant={selected?.id === file.id ? "primary" : "secondary"} size="small"
          className="justify-start" disabled={task.busy} onClick={() => choose(file.id)}>{file.name}</Button>)}</div>
    </Panel>
    {files.length > 0 && <Panel title="资料关系图">
      <MaterialGraph files={files} links={links} selected={selected?.id} onSelect={(id) => { if (!task.busy) choose(id); }} />
      {graphError && <div className="zx-connected-row">
        <ErrorNotice message={graphError} />
        <Button variant="secondary" size="xs" onClick={() => setGraphRevision((revision) => revision + 1)}>重新读取</Button>
      </div>}
      {selected && <div className="zx-connected-stack" aria-live="polite">
        <h3><strong>{selected.name}</strong></h3>
        {related.length === 0 && !graphError && <p className="zx-connected-muted">
          {files.length === 1 ? "导入更多资料后可查看彼此的关联。" : "还没有找到这份资料与其他资料的共同术语。"}
        </p>}
        {related.map(({ source, target, evidence }) => {
          const other = files.find((file) => file.id === (source === selected.id ? target : source));
          if (!other) return null;
          const fromFile = source === selected.id;
          return <details className="zx-material-reference" key={other.id}>
            <summary>{other.name} · {evidence.map(({ term }) => term).join("、")}</summary>
            {evidence.map(({ term, from, to }) => {
              const here = fromFile ? from : to;
              const there = fromFile ? to : from;
              return <section className="zx-material-evidence" key={term}>
                <h3>{term}</h3>
                <blockquote><small>{selected.name} · {sourceLocation(here.locator)}</small>{here.quote}</blockquote>
                <blockquote><small>{other.name} · {sourceLocation(there.locator)}</small>{there.quote}</blockquote>
              </section>;
            })}
            <Button variant="secondary" size="xs" disabled={task.busy} onClick={() => choose(other.id, other)}>查看此资料</Button>
          </details>;
        })}
      </div>}
    </Panel>}
    <Panel title={selected?.name || "资料梳理"}>
      {selected || task.busy ? <>
        {selected && <>
          <div className="zx-connected-actions"><a href={selected.download_url}>下载原文</a>
            {outline?.mode === "local" && outline.can_generate && <Button variant="secondary" size="small" disabled={task.busy} onClick={() =>
              startOutline(selected)}>{outline.generation ? "继续 AI 梳理" : "AI 梳理"}</Button>}</div>
          {outline && <p className="zx-connected-muted">{(outline.mode === "ai" ? "AI 梳理" : "本地原文结构") + " · " + outline.topics.length + " 项"}</p>}
          {outline?.generation && <div role="status">
            <ProgressBar label="AI 梳理进度" value={outline.generation.completed} maxValue={outline.generation.total} />
            <p className="zx-connected-muted">{outline.generation.completed} / {outline.generation.total} 批已完成</p>
          </div>}
        </>}
        <MaterialOutline key={selected?.id + ":" + outline?.mode} outline={outline}
          building={task.busy || loadingOutline} />
      </> : <p className="zx-connected-muted">导入资料后可浏览要点和原文位置。</p>}
    </Panel>
    <ErrorNotice message={task.error} />
  </>;
}

export function PlanPage({ space, onLearn }: { space: Space; onLearn: (topic: string) => void }) {
  const task = useOperation();
  const endpoint = space.base_url + "/plan/";
  const [plans, setPlans] = useState<PlanCollection | null>(null);
  const [revision, setRevision] = useState<{ plan: string; topics: string[] }>();
  useEffect(() => {
    let current = true;
    void backend<PlanCollection>(endpoint).then((value) => { if (current) setPlans(value); })
      .catch(() => { if (current) void task.run(async () => { throw new Error("无法读取课程计划，请重新进入本页。"); }); });
    return () => { current = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endpoint]);
  const [notice, setNotice] = useState("");
  return <>
    <Headline title="课程计划" />
    <Panel>
      <form className="zx-connected-form" onSubmit={(event) => {
        event.preventDefault();
        const data = Object.fromEntries(new FormData(event.currentTarget));
        void task.run(async () => {
          setPlans(await backend<PlanCollection>(endpoint, "POST", data));
          setNotice("");
        });
      }}>
        <Input label="课题" name="title" defaultValue={space.name} maxLength={100} isRequired />
        <label className="zx-number-field">学习周期（周）<input name="weeks" type="number" min={1} max={52} defaultValue={2} required /></label>
        <Textarea className="full" label="教材目录（可选）" name="syllabus" rows={3} maxLength={6000} placeholder="也可以按已导入的资料生成" />
        <div className="full"><Button type="submit" variant="primary" disabled={task.busy}>生成课程计划</Button></div>
      </form>
    </Panel>
    {notice && <p role="status" className="zx-status-tag" data-tone="positive">{notice}</p>}
    {plans?.draft && <PlanCard key={plans.draft.id} plan={plans.draft} active={false} endpoint={endpoint} onLearn={onLearn}
      changed={revision?.plan === plans.draft.id ? revision.topics : undefined}
      onUpdate={(value, message, topics) => {
        setPlans(value); setNotice(message);
        if (topics && value.draft) setRevision({ plan: value.draft.id, topics });
      }} />}
    {plans?.active && <PlanCard key={plans.active.id} plan={plans.active} active endpoint={endpoint} onLearn={onLearn}
      changed={revision?.plan === plans.active.id ? revision.topics : undefined}
      onUpdate={(value, message, topics) => {
        setPlans(value); setNotice(message);
        if (topics && value.active) setRevision({ plan: value.active.id, topics });
      }} />}
    <ErrorNotice message={task.error} />
  </>;
}

const difficultyLabels = { basic: "基础", key: "重点", challenge: "进阶" };
const revisionLabels = { minutes: "计划时长", difficulty: "难度", prerequisite: "前置知识", activity: "学习安排" };
type EditablePlanField = keyof typeof revisionLabels;

function revisionValue(field: EditablePlanField, value: string | number | undefined) {
  if (value === undefined || value === "") return "未设置";
  if (field === "minutes") return value + " 分钟";
  if (field === "difficulty") return difficultyLabels[value as keyof typeof difficultyLabels];
  return value;
}

function PlanCard({ plan, active, endpoint, onLearn, onUpdate, changed }: {
  plan: Plan;
  active: boolean;
  endpoint: string;
  onLearn: (topic: string) => void;
  onUpdate: (plans: PlanCollection, message: string, changed?: string[]) => void;
  changed?: string[];
}) {
  const task = useOperation();
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [feedback, setFeedback] = useState("");
  const [preview, setPreview] = useState<PlanPreview>();
  const chapters = useRef<(HTMLDetailsElement | null)[]>([]);
  const topics = plan.chapters.flatMap((chapter) => chapter.topics);
  const quoted = topics.filter((topic) => selected.includes(topic.key));
  const mastered = plan.overview.mastered || 0;

  function cancelRevision() {
    setEditing(false);
    setPreview(undefined);
    setSelected([]);
    setFeedback("");
  }

  return <Panel title={plan.title + (active ? " · 当前计划" : " · 待确认")}>
    <p className="zx-connected-muted">{plan.weeks} 周 · {topics.length} 个知识点 · 已掌握 {mastered} 项</p>
    <ProgressBar aria-label="计划进度" value={mastered} maxValue={Math.max(1, topics.length)} />
    <PlanRoute plan={plan} reveal={!changed?.length} openChapter={(index) => {
      const detail = chapters.current[index];
      if (!detail) return;
      detail.open = true;
      detail.querySelector("summary")?.focus({ preventScroll: true });
      detail.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    }} />
    <div className="zx-connected-actions">
      {!editing && <Button variant="secondary" size="small" onClick={() => setEditing(true)}>调整计划</Button>}
      {!active && !editing && <Button variant="primary" size="small" disabled={task.busy} onClick={() =>
        void task.run(async () => onUpdate(
          await backend<PlanCollection>(endpoint, "POST", { action: "confirm", plan_id: plan.id }), "已确认课程计划。",
        ))}>确认计划</Button>}
    </div>
    {editing && <p className="zx-connected-muted">勾选要引用的计划项，再写下你希望怎样调整。</p>}
    {plan.chapters.map((chapter, index) => <details key={index + ":" + chapter.title}
      ref={(detail) => { chapters.current[index] = detail; }} open={index === 0 || chapter.topics.some(({ key }) => changed?.includes(key))}
      className="zx-connected-topic">
      <summary>{chapter.title}</summary>
      {chapter.topics.map((topic) => <div className="zx-connected-topic zx-connected-row" key={topic.key}
        data-revised={changed?.includes(topic.key) || preview?.changes.some(({ key }) => key === topic.key) || undefined}>
        <div className="min-w-0">
          {editing ? <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" className="size-4 shrink-0 accent-[var(--zx-accent)]"
              checked={selected.includes(topic.key)} disabled={task.busy} onChange={(event) => {
                const checked = event.currentTarget.checked;
                setPreview(undefined);
                setSelected((old) => checked ? [...old, topic.key] : old.filter((key) => key !== topic.key));
              }} />
            <strong>{topic.name}</strong>
          </label> : <strong>{topic.name}</strong>}
          <p className="zx-connected-muted">
            {topic.adjusted_minutes} 分钟 · {statusLabels[topic.status]} · {difficultyLabels[topic.difficulty]}
            {topic.minutes !== topic.adjusted_minutes && " · 原计划 " + topic.minutes + " 分钟"}
          </p>
          {topic.prerequisite && <p className="zx-connected-muted">前置知识 · {topic.prerequisite}</p>}
          {topic.activity && <p className="zx-connected-muted">学习安排 · {topic.activity}</p>}
          {active && <p className="zx-connected-muted">{topic.next_action}</p>}
        </div>
        {active && !editing && <Button size="small" variant="secondary" leadingIcon={RiBookOpenLine} onClick={() => onLearn(topic.name)}>开始学习</Button>}
      </div>)}
    </details>)}
    {editing && <form className="mt-4 space-y-3 border-t border-[var(--zx-line)] pt-4" onSubmit={(event) => {
      event.preventDefault();
      void task.run(async () => setPreview(await backend<PlanPreview>(endpoint, "POST", {
        action: "preview_revision", plan_id: plan.id, topic_keys: selected, feedback,
      })));
    }}>
      {quoted.length > 0 && <ul aria-label="已引用计划项" className="zx-connected-actions">
        {quoted.map((topic) => <li key={topic.key} className="zx-status-tag" data-tone="accent">{topic.name}</li>)}
      </ul>}
      <Textarea label="修改意见" placeholder="例如，改为 30 分钟，难度改为基础" value={feedback}
        onChange={(text) => { setFeedback(text); setPreview(undefined); }} maxLength={1500} isRequired isDisabled={task.busy} />
      <div className="zx-connected-actions">
        <Button type="submit" variant="primary" size="small" disabled={task.busy || !selected.length || !feedback.trim()}>生成调整预览</Button>
        <Button variant="secondary" size="small" disabled={task.busy} onClick={cancelRevision}>取消调整</Button>
      </div>
      {preview && <section aria-label="调整预览" aria-live="polite" className="rounded-xl border border-[var(--zx-line)] p-3 sm:p-4">
        <h3 className="font-semibold">调整预览</h3>
        {preview.changes.map(({ key, name, chapter, after, before }) => <div className="zx-connected-topic" key={key}>
          <strong>{name}</strong> <small className="zx-connected-muted">{chapter}</small>
          <ul className="space-y-1">{(Object.keys(after) as EditablePlanField[]).map((field) => <li key={field}>
            <span className="zx-connected-muted">{revisionLabels[field]} · </span>
            <del className="text-[var(--zx-ink-3)]">{revisionValue(field, before[field])}</del>
            <span aria-hidden> → </span>
            <strong>{revisionValue(field, after[field])}</strong>
          </li>)}</ul>
        </div>)}
        <Button variant="primary" size="small" disabled={task.busy} onClick={() =>
          void task.run(async () => onUpdate(await backend<PlanCollection>(endpoint, "POST", {
            action: "apply_revision", token: preview.token,
          }), "已应用计划调整。", preview.changes.map(({ key }) => key)))}>应用调整</Button>
      </section>}
    </form>}
    <ErrorNotice message={editing || !active ? task.error : undefined} />
  </Panel>;
}

interface Question {
  field_name: string; stem: string; input_type: string;
  options?: { value: string; label: string }[];
}
interface Paper {
  paper: { sections: { items: Question[] }[] }; submit_url: string; flow_token: string;
}
interface Exercise {
  id: string; topic: string; questions: { index: number; stem: string; options: string[] }[];
}
interface ExerciseResult {
  correct: number; total: number; status: string;
  details: { index: number; correct: boolean; hint: string; feedback: string }[];
}

function needsReview(card: Concept) {
  return card.revision ? card.revision.state === "needs_review" :
    ["priority_support", "consolidating", "imported_mistakes"].includes(card.system_state);
}

function assessmentTopics(result?: Results) {
  const scores = new Map<string, boolean>();
  if (result?.status === "complete") {
    for (const question of result.questions ?? []) {
      if (question.student_score == null || question.max_score == null) continue;
      for (const name of question.concept_names ?? []) {
        scores.set(name, (scores.get(name) ?? true) && question.student_score >= question.max_score);
      }
    }
  }
  return {
    mastered: [...scores].filter(([, correct]) => correct).map(([name]) => name),
    review: [...scores].filter(([, correct]) => !correct).map(([name]) => name),
  };
}

export function TrainingPage({ space, topic, onProfile, onAssessment }: {
  space: Space; topic: string; onProfile: () => void; onAssessment: (profile: Profile, newReview: string[]) => void;
}) {
  const task = useOperation();
  const [paper, setPaper] = useState<Paper>();
  const [result, setResult] = useState<Results>();
  const [exercise, setExercise] = useState<Exercise>();
  const [exerciseResult, setExerciseResult] = useState<ExerciseResult>();
  const [collected, setCollected] = useState<number[]>([]);
  const report = useRef<HTMLDivElement>(null);
  const [previousReview, setPreviousReview] = useState<string[] | null>(null);
  const [newReview, setNewReview] = useState<string[]>([]);
  const topics = assessmentTopics(result);

  useEffect(() => {
    if (result) report.current?.scrollIntoView({
      block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }, [result]);

  async function baseline() {
    setExercise(undefined);
    setExerciseResult(undefined);
    setResult(undefined);
    setNewReview([]);
    const [start, prior] = await Promise.all([
      backend<{ ready: boolean; flow_token: string }>(space.baseline_url),
      backend<Profile>(space.profile_url).catch(() => null),
    ]);
    setPreviousReview(prior?.concept_cards.filter(needsReview).map(({ name }) => name) ?? null);
    if (!start.ready) throw new Error("当前课程缺少可用题目。请导入包含定义的资料，或使用机器学习示例。");
    const { next } = await backend<{ next: string }>(space.baseline_url, "POST", { flow_token: start.flow_token });
    setPaper(await backend<Paper>(next));
  }
  return <>
    <Headline title="练习与反馈" />
    <div className="zx-connected-grid">
      <Panel title="摸底练习"><p className="zx-connected-muted">完成一组基础题，看看哪些知识点还需要练习。</p><Button variant="primary" disabled={task.busy} onClick={() => void task.run(baseline)}>开始摸底</Button></Panel>
      <Panel title="知识点练习">
        <form className="zx-connected-form" onSubmit={(event) => {
          event.preventDefault();
          const data = Object.fromEntries(new FormData(event.currentTarget));
          void task.run(async () => {
            setPaper(undefined);
            setResult(undefined);
            setExerciseResult(undefined);
            setCollected([]);
            setExercise(await backend<Exercise>(space.base_url + "/practice/", "POST", data));
          });
        }}>
          <Input className="full" label="知识点" name="topic" defaultValue={topic} placeholder="例如：梯度下降" key={topic} maxLength={100} isRequired />
          <div className="full"><Button type="submit" variant="secondary" disabled={task.busy}>出一组练习</Button></div>
        </form>
      </Panel>
    </div>
    {paper && <Panel title="摸底试卷"><form onSubmit={(event) => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(event.currentTarget));
      void task.run(async () => {
        const { next } = await backend<{ next: string }>(paper.submit_url, "POST", { ...data, flow_token: paper.flow_token });
        const scored = await backend<Results>(next);
        setResult(scored);
        setPaper(undefined);
        if (scored.status === "complete") {
          const updated = await backend<Profile>(space.profile_url);
          const missed = assessmentTopics(scored).review;
          const fresh = previousReview ? [...new Set(updated.concept_cards.filter((card) =>
            needsReview(card) && missed.includes(card.name) && !previousReview.includes(card.name),
          ).map(({ name }) => name))] : [];
          setNewReview(fresh);
          onAssessment(updated, fresh);
        }
      });
    }}>
      {paper.paper.sections.flatMap((section) => section.items).map((row) =>
        <fieldset key={row.field_name} className="zx-connected-topic"><legend>{row.stem}</legend>
          {row.options?.length ? <RadioGroup aria-label={row.stem} name={row.field_name} isRequired>
            {row.options.map(option => <Radio key={option.value} value={option.value}>{option.label}</Radio>)}
          </RadioGroup>
            : <input name={row.field_name} aria-label="答案" type={row.input_type === "text" ? "text" : "number"} step={row.input_type === "integer" ? "1" : "any"} required />}</fieldset>)}
      <Button type="submit" variant="primary" disabled={task.busy}>提交并查看反馈</Button>
    </form></Panel>}
    {result && <div ref={report} className="zx-assessment-report"><Panel title={result.status === "complete" ? "摸底结果" : "正在判分"}>
      {result.status === "complete" && result.result && <AssessmentReveal key={result.result.attempt_id}
        score={result.result.total_score} maximum={result.result.max_score} mastered={topics.mastered} review={topics.review} />}
      {newReview.length > 0 && <p role="status" className="zx-connected-muted">已将「{newReview.join("、")}」同步到学习画像。</p>}
      {result.questions?.map((row, i) => <details key={i}><summary>{row.stem}</summary>
        <p>得分 {row.student_score} / {row.max_score} · 我的答案 {row.student_answer} · 正确答案 {row.correct_answer}</p></details>)}
      <Button variant="secondary" onClick={onProfile}>查看学习档案</Button></Panel></div>}
    {exercise && !exerciseResult && <Panel title={exercise.topic}>
      <form onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const answers = exercise.questions.map((item) => Number(data.get("q-" + item.index)));
        void task.run(async () => setExerciseResult(await backend<ExerciseResult>(
          space.base_url + "/practice/" + exercise.id + "/submit/", "POST", { answers })));
      }}>
        {exercise.questions.map((row) => <fieldset className="zx-connected-topic" key={row.index}><legend>{row.stem}</legend>
          {row.options.length ? <RadioGroup aria-label={row.stem} name={"q-" + row.index} isRequired>
            {row.options.map((label, index) => <Radio key={index} value={String(index)}>{label}</Radio>)}
          </RadioGroup>
            : <input name={"q-" + row.index} type="number" step="any" aria-label="答案" required />}</fieldset>)}
        <Button type="submit" variant="primary" disabled={task.busy}>提交练习</Button>
      </form></Panel>}
    {exercise && exerciseResult && <Panel title={"答对 " + exerciseResult.correct + " / " + exerciseResult.total}>
      {exerciseResult.details.map((row) => <div className="zx-connected-topic" key={row.index}>
        <p>第 {row.index + 1} 题 · {row.correct ? "正确" : "待订正"}。{row.hint || row.feedback}</p>
        {!row.correct && <Button variant="secondary" size="small" disabled={task.busy || collected.includes(row.index)} onClick={() =>
          void task.run(async () => {
            await backend(space.base_url + "/mistakes/", "POST", {
              topic: exercise.topic, question: exercise.questions.find((item) => item.index === row.index)?.stem + "\n提示：" + row.hint,
            });
            setCollected((old) => [...old, row.index]);
          })}>{collected.includes(row.index) ? "已记入错题" : "记入错题"}</Button>}
      </div>)}
      <Button variant="secondary" onClick={onProfile}>查看更新后的学习档案</Button></Panel>}
    <ErrorNotice message={task.error} />
  </>;
}
