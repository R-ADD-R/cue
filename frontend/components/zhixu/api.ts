import type { NoteReference } from "@/components/zhixu/local-notes";
import type { Mode } from "@/components/zhixu/types";
import { tokenCount, type ContextEstimate, type ContextUsage } from "@/components/zhixu/study-metrics";
import type { UserProfile } from "@/components/zhixu/profile";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

function readContextEstimate(header: string | null): ContextEstimate | undefined {
  if (!header) return;
  try {
    const { window, system, history, reference } = JSON.parse(header);
    const parts = [tokenCount(system), tokenCount(history), tokenCount(reference)];
    if (parts[0] == null || parts[1] == null || parts[2] == null) return;
    return { window: tokenCount(window) || undefined, system: parts[0], history: parts[1], reference: parts[2] };
  } catch {
    return;
  }
}

/** 解析流式正文和模型在末尾回传的用量。 */
export async function streamChat(
  payload: {
    messages: ChatMessage[];
    profile: UserProfile | null;
    topic: string;
    mode?: Mode;
    reference?: NoteReference;
    /** 图片/课件附件。dataUrl 只对图片有值。 */
    attachments?: { name: string; mime: string; dataUrl?: string }[];
  },
  onDelta: (text: string) => void,
  signal?: AbortSignal,
): Promise<{ ok: boolean; context: ContextUsage }> {
  let res: Response;
  try {
    res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal,
    });
  } catch {
    return { ok: false, context: {} };
  }

  if (!res.ok || !res.body) return { ok: false, context: {} };
  const context: ContextUsage = { estimate: readContextEstimate(res.headers.get("X-Zhixu-Context-Estimate")) };

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  function consume(line: string) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return;
    const data = trimmed.slice(5).trim();
    if (!data || data === "[DONE]") return;

    let event: {
      choices?: { delta?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
    };
    try {
      event = JSON.parse(data);
    } catch {
      return;
    }
    const delta = event?.choices?.[0]?.delta?.content;
    if (typeof delta === "string" && delta) onDelta(delta);
    const input = tokenCount(event?.usage?.prompt_tokens);
    const output = tokenCount(event?.usage?.completion_tokens);
    if (input != null && output != null) context.usage = { input, output };
  }

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      lines.forEach(consume);
    }
    consume(buffer + decoder.decode());
    return { ok: true, context };
  } catch {
    return { ok: false, context };
  } finally {
    reader.releaseLock();
  }
}

export interface OnboardingResult {
  reply: string;
  options: string[];
  profile: Partial<UserProfile>;
  complete: boolean;
}

/** 建档：让模型从对话里抽取字段并决定下一个问题 */
export async function askOnboarding(
  payload: { profile: Partial<UserProfile>; history: ChatMessage[] },
  signal?: AbortSignal,
): Promise<OnboardingResult | null> {
  try {
    const res = await fetch("/api/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as OnboardingResult;
  } catch {
    return null;
  }
}
