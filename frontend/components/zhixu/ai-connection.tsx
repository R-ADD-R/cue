"use client";

import { useCallback, useEffect, useState } from "react";
import { RiChat3Line, RiKey2Line, RiSettings3Line } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Modal, ModalBody, ModalHeader } from "@/components/base/modal/modal";
import { backend } from "@/components/zhixu/backend-api";

const endpoint = "/api/v1/student/ai-connection/";
const names = { chatgpt: "ChatGPT 套餐", deepseek: "DeepSeek", local: "本地教学" };
type Provider = keyof typeof names;
type KeyState = { configured: boolean; verified_model: string; saved: boolean };

interface Connection {
  provider: Provider;
  deepseek: KeyState;
  chatgpt: {
    available: boolean;
    pending: boolean;
    authorized: boolean;
    plan_allowed: boolean;
    verified_model: string;
    verified_tier?: string;
    preferences?: { model?: string; effort?: string; tier?: string };
    account: string;
    accounts: { id: string; label: string; active: boolean }[];
    notice: string;
  };
}

export function AIConnection({ open, setOpen, onStatus }: {
  open: boolean; setOpen: (open: boolean) => void; onStatus: (status: string) => void;
}) {
  const [connection, setConnection] = useState<Connection>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; provider?: Provider }>();
  const [authorizeUrl, setAuthorizeUrl] = useState("");
  const [editing, setEditing] = useState(false);
  const chatgpt = connection?.chatgpt;
  const deepseek = connection?.deepseek;
  const pending = chatgpt?.pending;

  const refresh = useCallback(async () => {
    try {
      setConnection(await backend<Connection>(endpoint));
    } catch {
      setError((current) => current ?? { message: "暂时无法读取 AI 连接。" });
    }
  }, []);

  useEffect(() => {
    void refresh();
    const focus = () => { void refresh(); };
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  }, [refresh]);

  useEffect(() => {
    if (!pending) return;
    const timer = window.setInterval(() => { void refresh(); }, 2000);
    return () => window.clearInterval(timer);
  }, [pending, refresh]);

  useEffect(() => {
    if (open) { setError(undefined); void refresh(); }
    else setEditing(false);
  }, [open, refresh]);

  const provider = connection ? names[connection.provider] : "";
  useEffect(() => { onStatus(provider); }, [onStatus, provider]);

  async function connect(accountId?: string) {
    const tab = window.open("about:blank", "_blank");
    if (tab) { tab.opener = null; }
    setBusy(true);
    setError(undefined);
    try {
      const { authorize_url } = await backend<{ authorize_url: string }>(endpoint, "POST", {
        action: "authorize", ...(accountId ? { account_id: accountId } : {}),
      });
      const destination = new URL(authorize_url);
      if (destination.origin !== "https://auth.openai.com") throw new Error("授权地址无效。");
      setAuthorizeUrl(destination.href);
      if (tab && !tab.closed) tab.location.replace(destination.href);
      await refresh();
    } catch (reason) {
      tab?.close();
      setError({ message: reason instanceof Error ? reason.message : "暂时无法发起授权。", provider: "chatgpt" });
    } finally {
      setBusy(false);
    }
  }

  async function change(action: "test" | "cancel" | "disconnect" | "save" | "clear" | "use", provider?: Provider, key?: string) {
    setBusy(true);
    setError(undefined);
    try {
      setConnection(await backend<Connection>(endpoint, "POST", { action, provider, key }));
      if (action === "cancel" || action === "disconnect") setAuthorizeUrl("");
      if (action === "save" || action === "clear") setEditing(false);
    } catch (reason) {
      setError({ message: reason instanceof Error ? reason.message : "操作未完成，请重试。", provider });
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  const chatError = error?.provider === "chatgpt" ? error.message : "";
  const deepseekError = error?.provider === "deepseek" ? error.message : "";
  const status = chatgpt?.plan_allowed && chatError ? "调用失败"
    : chatgpt?.verified_model ? "连接正常"
    : chatgpt?.plan_allowed ? "已授权 · 待测试"
    : chatgpt?.authorized ? "已验证身份 · 套餐未授权" : "未连接";
  if (!open) return null;
  return <Modal isOpen size="md" onOpenChange={setOpen}>
      <ModalHeader title="AI 设置" icon={RiSettings3Line} />
      <ModalBody className="space-y-4 px-4">
        <div className="zx-connected-row zx-ai-current">
          <span>当前使用 <strong>{provider || "读取中"}</strong></span>
          {connection && connection.provider !== "local" && <Button variant="secondary" size="xs" disabled={busy}
            onClick={() => void change("use", "local")}>切换到本地教学</Button>}
        </div>
        <section className="zx-ai-card" aria-labelledby="cue-chatgpt-title" data-active={connection?.provider === "chatgpt" || undefined}>
          <div className="zx-ai-card-header">
            <span className="zx-icon-tile size-9" data-tone="accent" aria-hidden><RiChat3Line size={18} /></span>
            <h3 id="cue-chatgpt-title">ChatGPT 套餐</h3>
            <span className="zx-status-tag" data-tone={chatError ? "review" : chatgpt?.verified_model ? "positive" : "accent"}>{status}</span>
          </div>
          {chatgpt?.account && <p className="zx-connected-muted break-all">
            {chatgpt.account}{chatgpt.verified_model && !chatError ? " · " + chatgpt.verified_model : ""}
          </p>}
          {chatgpt?.preferences?.model && <p className="zx-connected-muted">
            {chatgpt.preferences.model}{chatgpt.preferences.effort === "medium" && " · 中度推理"}
            {["fast", "priority", "ultrafast"].includes(chatgpt.verified_tier ?? "") ? " · 快速"
              : chatgpt.verified_tier === "default" ? (chatgpt.preferences.tier ? " · 实际为标准速度" : " · 标准速度")
              : chatgpt.preferences.tier ? " · 已请求快速，服务档位待确认" : ""}
          </p>}
          {!chatgpt?.plan_allowed && <p className="zx-connected-muted">
            通过 ChatGPT 登录并授权，让 CUE 使用你的套餐额度。使用 AI 功能时，相关问题与资料片段会发送给 OpenAI。
          </p>}
          {pending ? <div className="zx-connected-actions">
            {authorizeUrl && <a href={authorizeUrl} target="_blank" rel="noreferrer">打开授权页面</a>}
            <Button variant="secondary" size="small" disabled={busy} onClick={() => void change("cancel", "chatgpt")}>取消授权</Button>
          </div> : chatgpt?.available && <div className="zx-connected-actions">
            <Button variant={chatgpt.authorized ? "secondary" : "primary"} size="small" disabled={busy}
              onClick={() => void connect()}>{chatgpt.authorized ? "连接其他账号" : "使用 ChatGPT 登录"}</Button>
            {chatgpt.plan_allowed && <Button variant="primary" size="small" disabled={busy}
              onClick={() => void change("test", "chatgpt")}>测试 ChatGPT</Button>}
            {chatgpt.plan_allowed && connection?.provider !== "chatgpt" && <Button variant="secondary" size="small" disabled={busy}
              onClick={() => void change("use", "chatgpt")}>使用套餐</Button>}
            {chatgpt.authorized && <Button variant="secondary" size="small" disabled={busy}
              onClick={() => void change("disconnect", "chatgpt")}>断开</Button>}
          </div>}
          {!pending && chatgpt?.accounts.filter((account) => !account.active || !chatgpt.plan_allowed).map(({ id, label }) =>
            <Button key={id} variant="ghost" size="small" disabled={busy} onClick={() => void connect(id)}>重新授权 {label}</Button>)}
          {chatgpt && !chatgpt.available && <p className="zx-connected-muted">请在本机启动 CUE 后连接 ChatGPT。</p>}
          {chatError ? <p className="zx-connected-error" role="alert">{chatError}</p>
            : chatgpt?.notice && !chatgpt.verified_model && <p role="status" className="zx-connected-muted">{chatgpt.notice}</p>}
          <a className="zx-ai-usage" href="https://chatgpt.com/settings/usage" target="_blank" rel="noreferrer">查看 ChatGPT 用量和应用权限 ↗</a>
        </section>
          <section className="zx-ai-card" aria-labelledby="cue-deepseek-title" data-active={connection?.provider === "deepseek" || undefined}>
            <div className="zx-ai-card-header">
              <span className="zx-icon-tile size-9" data-tone="accent" aria-hidden><RiKey2Line size={18} /></span>
              <h3 id="cue-deepseek-title">DeepSeek API Key</h3>
              <span className="zx-status-tag" data-tone={deepseekError ? "review" : deepseek?.verified_model ? "positive" : "accent"}>
                {deepseekError && deepseek?.configured ? "验证失败" : deepseek?.verified_model ? "密钥已验证" : deepseek?.configured ? "已配置 · 待验证" : "未配置"}
              </span>
            </div>
            {editing ? <form className="zx-connected-stack" onSubmit={(event) => {
              event.preventDefault();
              const key = new FormData(event.currentTarget).get("api-key");
              if (typeof key === "string") void change("save", "deepseek", key);
            }}>
              <Input name="api-key" label="DeepSeek 密钥" type="password" autoComplete="off" autoFocus
                maxLength={512} isRequired />
              <div className="zx-connected-actions">
                <Button type="submit" variant="primary" size="small" disabled={busy}>保存并使用</Button>
                <Button type="button" variant="secondary" size="small" disabled={busy} onClick={() => { setEditing(false); setError(undefined); }}>取消</Button>
              </div>
            </form> : <div className="zx-connected-actions">
              <Button variant="secondary" size="small" disabled={busy || !chatgpt?.available}
                onClick={() => { setError(undefined); setEditing(true); }}>{deepseek?.saved ? "更换 API Key" : "添加 API Key"}</Button>
              {deepseek?.configured && <Button variant="secondary" size="small" disabled={busy}
                onClick={() => void change("test", "deepseek")}>测试连接</Button>}
              {deepseek?.configured && connection?.provider !== "deepseek" && <Button variant="secondary" size="small" disabled={busy}
                onClick={() => void change("use", "deepseek")}>使用 DeepSeek</Button>}
              {deepseek?.saved && <Button variant="ghost" size="small" disabled={busy}
                onClick={() => void change("clear", "deepseek")}>移除密钥</Button>}
            </div>}
            {deepseekError && <p className="zx-connected-error" role="alert">{deepseekError}</p>}
          </section>
        {busy && <p role="status" className="zx-connected-muted">正在处理…</p>}
        {error && (!error.provider || error.provider === "local") && <p className="zx-connected-error" role="alert">{error.message}</p>}
      </ModalBody>
    </Modal>;
}
