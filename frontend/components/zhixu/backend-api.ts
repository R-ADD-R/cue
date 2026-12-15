/** API shapes from the KeYeZhiXi self-study service. */
let session: Promise<string> | undefined;

function csrfToken() {
  session ??= fetch("/api/v1/session/", { cache: "no-store" })
    .then(async (response) => {
      if (!response.ok) throw new Error("后端连接失败，请确认家教服务正在运行。");
      return (await response.json()).csrf_token as string;
    })
    .catch((error) => { session = undefined; throw error; });
  return session;
}

export async function backend<T>(path: string, method = "GET", data?: object | FormData): Promise<T> {
  if (!path.startsWith("/api/v1/")) throw new Error("无效的学习服务地址。");
  const csrf = await csrfToken();
  const headers: Record<string, string> = { Accept: "application/json" };
  if (method !== "GET") headers["X-CSRFToken"] = csrf;
  let body: BodyInit | undefined;
  if (data instanceof FormData) body = data;
  else if (data) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(data);
  }
  const response = await fetch(path, { method, body, headers, cache: "no-store" });
  const reply = response.headers.get("content-type")?.includes("application/json")
    ? await response.json() : {};
  if (!response.ok) {
    if (response.status === 403 && !reply.error) session = undefined;
    const errors = (Object.values(reply.errors || {}).flat() as { message: string }[])
      .map((row) => row.message).join(" ");
    throw new Error(reply.message || errors || "请求未完成（" + response.status + "）");
  }
  return reply as T;
}

export interface Space {
  course_id: string;
  name: string;
  base_url: string;
  profile_url: string;
  baseline_url: string;
}

export interface Chat {
  id: string;
  title: string;
  topic: string;
  archived: boolean;
  forked_from: string | null;
  updated_at: string;
}

export interface Skill { id: string; label: string }
export interface ChatList { items: Chat[]; skills: Skill[] }
export interface Source { id: string; file_name?: string; locator: string; quote: string }
export interface Graph {
  nodes: { id: string; title: string; detail: string }[];
  edges: { from: string; to: string; label: string }[];
}
export interface Reply {
  reply?: string;
  hint?: string;
  check?: string;
  summary?: string;
  visual?: string | null;
  mode?: string;
  provider?: "local" | "deepseek" | "chatgpt" | "openai_api";
  message?: string;
  sources?: Source[];
  graph?: Graph;
  cards?: unknown[];
}

export interface Turn {
  id: number;
  request_id: string;
  question: string;
  skill: string;
  status: "pending" | "complete" | "failed";
  response: Reply;
  attachment: { name?: string; text?: string; locator?: string; engine?: string };
}
export interface Transcript { conversation: Chat; turns: Turn[]; older_before: number | null }

export interface Preferences {
  goal?: string;
  foundation?: string;
  style?: string;
  daily_minutes?: number;
  pace?: string;
  grade?: string;
  major?: string;
  prior_score?: string;
  weak_areas?: string;
  prerequisites?: string;
}
export interface Revision { state: string; reason: string }
export interface Concept {
  key: string; name: string; mastery: number | null; system_state: "priority_support" | "imported_mistakes" | "consolidating" | "mastered" | "unseen";
  attempted_count: number; correct_count: number; mistake_ids: string[];
  revision: Revision | null;
}
export interface PortraitLine {
  key: string;
  label: string;
  text: string;
  detail: string;
  feedback: string | null;
}
export interface Portrait {
  lines: PortraitLine[];
  mode: "local" | "ai";
  can_generate: boolean;
}
export interface Profile {
  questionnaire: Preferences;
  portrait: Portrait;
  concept_cards: Concept[];
  revision_url: string;
  imported_mistakes: { id: string; question: string; file_name: string; locator: string }[];
  next_step: { kind: string; title: string; reason: string };
  history: { paper_id: string; total_score: number; max_score: number; wrong_count: number; result_url: string }[];
}
export interface Material { id: string; name: string; outline_url: string; download_url: string }
export interface MaterialRelation {
  source: string;
  target: string;
  evidence: {
    term: string;
    from: { locator: string; quote: string };
    to: { locator: string; quote: string };
  }[];
}
export interface Outline {
  file_name: string; mode: "local" | "ai"; can_generate: boolean;
  topics: { title: string; summary: string; sources: Source[] }[];
  generation?: { completed: number; total: number; running: boolean };
}
export interface Topic {
  key: string; name: string; difficulty: "basic" | "key" | "challenge"; status: string; pace: string;
  minutes: number; adjusted_minutes: number; next_action: string; prerequisite: string; activity?: string;
}
export interface Plan {
  id: string; title: string; weeks: number; mode: string;
  chapters: { title: string; topics: Topic[] }[];
  overview: Record<string, number>;
}
export interface PlanCollection { active: Plan | null; draft: Plan | null }
type PlanEditFields = Pick<Topic, "minutes" | "difficulty" | "prerequisite" | "activity">;
export interface PlanPreview {
  token: string;
  changes: { key: string; name: string; chapter: string; before: Partial<PlanEditFields>; after: Partial<PlanEditFields> }[];
}
export interface Results {
  status: string; result?: { attempt_id: string; total_score: number | null; max_score: number };
  questions?: { stem: string; student_answer: string; correct_answer: string; student_score: number | null;
    max_score: number | null; concept_names?: string[] }[];
}

