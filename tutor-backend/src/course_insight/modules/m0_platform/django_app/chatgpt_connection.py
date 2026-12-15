"""Personal ChatGPT plan authorization over OpenAI's public OAuth flow."""

import base64
from contextvars import ContextVar
from hashlib import sha256
from hmac import compare_digest
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import os
from pathlib import Path
import re
from secrets import token_urlsafe
from tempfile import NamedTemporaryFile
from threading import RLock, Thread
from time import time
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from uuid import uuid4

from django.conf import settings
import jwt

from course_insight.contracts.errors import DomainError
from course_insight.infrastructure.scoped_credentials import ProtectedSecret, protect_secret, unprotect_secret

OWNER = ContextVar("chatgpt_owner", default=None)
_AUTH = "https://auth.openai.com"
_RESOURCE = "https://api.openai.com/v1"
_PLAN_SCOPE = "chatgpt.tokens.use.direct"
_SCOPE = "openid profile email offline_access resource.invoke " + _PLAN_SCOPE
_REGISTER = "dynamic_agent_client"
_LOCK = RLock()
_PENDING = {}
_NOTICES = {}
_JWKS = jwt.PyJWKClient(_AUTH + "/.well-known/jwks.json", timeout=12)


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


_HTTP = build_opener(_NoRedirect())


def enabled():
    # Authorization uses a local callback that only the user's computer can reach.
    return os.environ.get("TUTOR_SELF_STUDY") == "1" and (
        os.name == "nt" or len(os.environ.get("COURSE_INSIGHT_CREDENTIAL_MASTER_KEY", "")) >= 32
    )


def _directory():
    return Path(settings.COURSE_INSIGHT_RUNTIME_DIR) / "chatgpt-connection"


def _write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with NamedTemporaryFile(dir=path.parent, mode="w", encoding="utf-8", delete=False) as stream:
        temporary = Path(stream.name)
        try:
            stream.write(text)
        finally:
            stream.close()
    try:
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def _host_id():
    path = _directory() / "host-id"
    if not path.is_file():
        _write(path, "urn:uuid:" + str(uuid4()))
    return path.read_text(encoding="utf-8").strip()


def _storage(owner):
    return _directory() / (sha256(str(owner).encode()).hexdigest() + ".json")


def _load(owner):
    path = _storage(owner)
    if not path.exists():
        return {"active": None, "accounts": {}}
    stored = json.loads(path.read_text(encoding="utf-8"))
    secret = ProtectedSecret(stored["scheme"], base64.b64decode(stored["payload"]))
    return json.loads(unprotect_secret(secret, context="cue-chatgpt:" + str(owner)))


def _save(owner, value):
    secret = protect_secret(json.dumps(value), context="cue-chatgpt:" + str(owner))
    _write(_storage(owner), json.dumps({
        "scheme": secret.scheme, "payload": base64.b64encode(secret.payload).decode(),
    }))


def _raise(code, message):
    raise DomainError(code=code, module="m7", message=message, recoverable=True) from None


def _request(url, *, token="", form=None, data=None, timeout=15):
    headers = {}
    body = None
    if token:
        headers["Authorization"] = "Bearer " + token
    if form is not None:
        headers["Content-Type"] = "application/x-www-form-urlencoded"
        body = urlencode(form).encode()
    if data is not None:
        headers.update({"Content-Type": "application/json", "Accept": "text/event-stream"})
        body = json.dumps(data, ensure_ascii=False).encode()
    return _HTTP.open(Request(url, data=body, headers=headers), timeout=timeout)


def _tokens(form):
    with _request(_AUTH + "/api/accounts/oauth/token", form={**form, "resource": _RESOURCE}) as reply:
        result = json.load(reply)
    if not result.get("access_token") or not isinstance(result.get("expires_in"), (int, float)):
        raise ValueError("invalid token response")
    result["expires_at"] = time() + result["expires_in"]
    return result


def _has_plan(account):
    return _PLAN_SCOPE in account.get("tokens", {}).get("scope", "").split()


def status(owner):
    with _LOCK:
        state = _load(owner)
        active = state["accounts"].get(state["active"], {})
        accounts = [
            {"id": key, "label": row["label"], "active": key == state["active"]}
            for key, row in state["accounts"].items()
        ]
        return {
            "available": enabled(), "pending": owner in _PENDING, "accounts": accounts,
            "account": active.get("label", ""), "authorized": bool(active.get("tokens")),
            "plan_allowed": _has_plan(active), "verified_model": active.get("verified_model", ""),
            "preferences": active.get("preferences", {}),
            "verified_tier": active.get("verified_tier", ""),
            "notice": _NOTICES.get(owner, ""),
        }


def model_settings(owner):
    with _LOCK:
        data = _load(owner)
        return data.get("preferred"), {
            name: {"configured": True, "verified_model": entry.get("verified_model", "")}
            for name, entry in data.get("keys", {}).items() if name == "deepseek"
        }


def model_key(owner, provider):
    if owner is None:
        return ""
    with _LOCK:
        return _load(owner).get("keys", {}).get(provider, {}).get("key", "")


def update_model(owner, action, provider, key=""):
    if not enabled():
        _raise("MODEL_SETTINGS_LOCAL_ONLY", "请在本机运行的 CUE 中配置 API Key。")
    with _LOCK:
        data = _load(owner)
        keys = data.setdefault("keys", {})
        if action == "save":
            if provider != "deepseek" or len(key) < 10 or not key.isascii() or not key.isprintable() or any(char.isspace() for char in key):
                raise ValueError("请输入完整的 API Key。")
            keys[provider] = {"key": key}
        elif action == "clear":
            keys.pop(provider, None)
            if data.get("preferred") == provider:
                data.pop("preferred")
        if action in ("save", "use"):
            data["preferred"] = provider
        _save(owner, data)


def start(owner, account_id=""):
    if not enabled():
        _raise("CHATGPT_LOCAL_ONLY", "请从本机运行的 CUE 发起 ChatGPT 授权。")
    with _LOCK:
        if owner in _PENDING:
            _raise("CHATGPT_AUTH_PENDING", "已有授权窗口，请完成授权或先取消。")
        accounts = _load(owner)["accounts"]
        existing = accounts.get(account_id, {})
        if account_id and not existing:
            raise ValueError("找不到要连接的 ChatGPT 账号。")
        host = _host_id()
        state, nonce, verifier = (token_urlsafe(48) for _ in range(3))
        server = HTTPServer(("127.0.0.1", 0), _Callback)
        server.timeout = 0.5
        server.socket.settimeout(0.5)
        redirect = f"http://127.0.0.1:{server.server_port}/auth/callback"
        args = {
            "client_id": existing.get("client_id", _REGISTER),
            "ext_agent_host_id": host, "response_type": "code", "redirect_uri": redirect,
            "scope": _SCOPE, "resource": _RESOURCE, "state": state, "nonce": nonce,
            "code_challenge_method": "S256",
            "code_challenge": base64.urlsafe_b64encode(sha256(verifier.encode()).digest()).decode().rstrip("="),
        }
        if existing:
            if existing.get("email"):
                args["login_hint"] = existing["email"]
            if existing.get("id_token"):
                args["id_token_hint"] = existing["id_token"]
        else:
            args["agent_name_hint"] = "CUE"
        server.attempt = {
            "owner": owner, "account_id": account_id, "existing": existing, "state": state,
            "nonce": nonce, "verifier": verifier, "redirect": redirect, "deadline": time() + 600,
        }
        _PENDING[owner] = server
        _NOTICES.pop(owner, None)
        Thread(target=_listen, args=(server, owner), daemon=True).start()
    return _AUTH + "/api/accounts/authorize?" + urlencode(args)


def cancel(owner):
    with _LOCK:
        if _PENDING.pop(owner, None):
            _NOTICES[owner] = "已取消本次授权。"


def _listen(server, owner):
    try:
        with server:
            while _PENDING.get(owner) is server and time() < server.attempt["deadline"]:
                server.handle_request()
    finally:
        with _LOCK:
            if _PENDING.get(owner) is server:
                _PENDING.pop(owner)
                _NOTICES[owner] = "授权窗口已超时，请重新连接。"


class _Callback(BaseHTTPRequestHandler):
    def setup(self):
        self.request.settimeout(3)
        super().setup()

    def log_message(self, *args):
        pass

    def do_GET(self):
        address = urlsplit(self.path)
        params = {name: values[0] for name, values in parse_qs(address.query).items() if len(values) == 1}
        if address.path != "/auth/callback" or self.headers.get("Host") != f"127.0.0.1:{self.server.server_port}":
            self.send_error(404)
            return
        if not compare_digest(params.get("state", "").encode(), self.server.attempt["state"].encode()):
            self.send_error(400)
            return
        message = _complete(self.server, params)
        body = ("<!doctype html><meta charset=utf-8><title>CUE · ChatGPT</title>"
                "<main><h1>CUE</h1><p>" + message + "</p><p>可以关闭此页面，回到 CUE。</p></main>").encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'none'")
        self.end_headers()
        self.wfile.write(body)


def _complete(server, params):
    attempt = server.attempt
    owner = attempt["owner"]
    existing = attempt["existing"]
    try:
        if params.get("error"):
            return _finish(server, owner, "未授予 ChatGPT 访问权限。")
        client_id = params.get("client_id") or existing.get("client_id")
        if not client_id or client_id == _REGISTER or (existing and client_id != existing["client_id"]):
            raise ValueError("invalid client")
        tokens = _tokens({
            "grant_type": "authorization_code", "client_id": client_id, "code": params["code"],
            "code_verifier": attempt["verifier"], "redirect_uri": attempt["redirect"],
        })
        id_token = tokens.pop("id_token")
        claims = jwt.decode(
            id_token, _JWKS.get_signing_key_from_jwt(id_token).key, algorithms=["RS256"],
            issuer=_AUTH, audience=client_id, options={"require": ["exp", "sub", "nonce"]},
        )
        if claims["nonce"] != attempt["nonce"] or (existing and claims["sub"] != existing["sub"]):
            raise ValueError("unexpected account")
        with _LOCK:
            if _PENDING.get(owner) is not server:
                return "本次授权已取消。"
            data = _load(owner)
            key = attempt["account_id"] or uuid4().hex
            email = claims.get("email") or ""
            data["accounts"][key] = {
                "client_id": client_id, "sub": claims["sub"], "email": email, "id_token": id_token,
                "label": (email or "ChatGPT 账号") + " · " + key[:4], "tokens": tokens,
                "preferences": existing.get("preferences", {}),
            }
            data["active"] = key
            if _PLAN_SCOPE in tokens.get("scope", "").split():
                data["preferred"] = "chatgpt"
            _save(owner, data)
            message = "已授权使用 ChatGPT 套餐，返回 CUE 测试连接。" if _PLAN_SCOPE in tokens.get("scope", "").split() else "ChatGPT 身份已验证，套餐使用权限尚未授予。"
            return _finish(server, owner, message)
    except (HTTPError, URLError, jwt.PyJWTError, OSError, ValueError, KeyError, TypeError):
        return _finish(server, owner, "ChatGPT 授权未完成，请回到 CUE 重新连接。")


def _finish(server, owner, message):
    with _LOCK:
        if _PENDING.get(owner) is not server:
            return "本次授权已取消。"
        _PENDING.pop(owner)
        _NOTICES[owner] = message
        return message


def disconnect(owner):
    with _LOCK:
        cancel(owner)
        data = _load(owner)
        entry = data["accounts"].get(data["active"])
        if not entry:
            return
        refresh = entry.get("tokens", {}).get("refresh_token")
        confirmed = True
        if refresh:
            try:
                with _request(_AUTH + "/api/accounts/oauth/revoke", form={
                    "token": refresh, "token_type_hint": "refresh_token", "client_id": entry["client_id"],
                }) as response:
                    confirmed = response.status == 200
            except (HTTPError, URLError, OSError):
                confirmed = False
        for field in ("tokens", "id_token", "verified_model", "verified_tier"):
            entry.pop(field, None)
        data["active"] = None
        if data.get("preferred") == "chatgpt":
            data.pop("preferred")
        _save(owner, data)
        _NOTICES[owner] = "已断开 ChatGPT。" if confirmed else "已断开本地连接，可在 ChatGPT 用量设置中撤销授权。"


def generate_json(prompt, body):
    answer = inference(OWNER.get(), prompt + "\n只输出 JSON 对象，不要添加 Markdown 代码围栏。", body)
    if answer.strip().startswith("```"):
        answer = re.sub(r"^\s*```(?:json)?\s*|\s*```\s*$", "", answer.strip(), flags=re.I)
    try:
        value = json.loads(answer)
        if isinstance(value, dict):
            return value
    except ValueError:
        pass
    _raise("OPENAI_INVALID_OUTPUT", "本次 GPT 回复格式有误，请重试。")


def test_deepseek(owner, key):
    try:
        with _request("https://api.deepseek.com/models", token=key) as response:
            models = {row["id"] for row in json.load(response)["data"]}
        if "deepseek-v4-flash" not in models:
            _raise("DEEPSEEK_MODEL_MISSING", "密钥已验证，但当前账号无法使用 deepseek-v4-flash。")
    except (HTTPError, URLError, OSError, ValueError, KeyError, TypeError):
        _raise("DEEPSEEK_ACCESS", "DeepSeek 连接未验证，请检查密钥、权限和网络。")
    with _LOCK:
        data = _load(owner)
        entry = data.setdefault("keys", {}).get("deepseek")
        if entry and entry["key"] == key:
            entry["verified_model"] = "deepseek-v4-flash"
        elif not entry:
            data["deepseek_env_verified"] = sha256(key.encode()).hexdigest()
        _save(owner, data)


def deepseek_env_verified(owner, key):
    with _LOCK:
        return bool(key and _load(owner).get("deepseek_env_verified") == sha256(key.encode()).hexdigest())


def _access(owner):
    with _LOCK:
        data = _load(owner)
        entry = data["accounts"].get(data["active"], {})
        if not _has_plan(entry):
            _raise("CHATGPT_CONSENT_REQUIRED", "请先在 AI 连接中授权使用 ChatGPT 套餐。")
        tokens = entry["tokens"]
        if tokens["expires_at"] <= time() + 60:
            try:
                fresh = _tokens({
                    "grant_type": "refresh_token", "client_id": entry["client_id"],
                    "refresh_token": tokens["refresh_token"],
                })
            except HTTPError as error:
                if error.code in (400, 401, 403):
                    entry.pop("tokens", None)
                    entry.pop("verified_model", None)
                    _save(owner, data)
                    _raise("CHATGPT_RECONNECT", "ChatGPT 授权已失效，请从 AI 连接重新授权。")
                raise
            fresh.pop("id_token", None)
            entry["tokens"] = tokens = {**tokens, **fresh}
            _save(owner, data)
            if not _has_plan(entry):
                _raise("CHATGPT_CONSENT_REQUIRED", "请重新授权使用 ChatGPT 套餐。")
        return data["active"], tokens["access_token"], entry.get("verified_model", ""), entry.get("preferences", {})


def _choose_model(token, preferred=""):
    with _request(_RESOURCE + "/models", token=token) as response:
        catalog = json.load(response)
    models = catalog.get("models") if isinstance(catalog, dict) else None
    if not isinstance(models, list):
        _raise("CHATGPT_CATALOG_INVALID", "ChatGPT 返回的套餐模型目录格式异常，请稍后重试。")
    available = [row["slug"] for row in models if isinstance(row, dict) and row.get("visibility") == "list"
                 and isinstance(row.get("slug"), str) and row["slug"].startswith("gpt-") and "codex" not in row["slug"]]
    if preferred:
        if preferred not in available:
            _raise("CHATGPT_MODEL_NOT_AVAILABLE", f"此 ChatGPT 套餐的模型列表暂未提供 {preferred}。")
        return preferred
    if available:
        return available[0]
    _raise("CHATGPT_NO_MODEL", "这个 ChatGPT 授权暂时没有可用于 CUE 的 GPT 文本模型。")


def inference(owner, instructions, user_input, *, check_catalog=False, preferences=None):
    stage = "授权"
    try:
        account, token, verified_model, stored = _access(owner)
        config = stored if preferences is None else preferences
        model = config.get("model") or verified_model
        if check_catalog or not model:
            stage = "读取模型"
            model = _choose_model(token, config.get("model", ""))
        stage = "生成回复"
        settings = {}
        if effort := config.get("effort"):
            settings["reasoning"] = {"effort": effort}
        if tier := config.get("tier"):
            settings["service_tier"] = tier
        with _request(_RESOURCE + "/responses", token=token, timeout=85, data={
            "model": model, "instructions": instructions,
            "input": [{"role": "user", "content": user_input}], "stream": True, "store": False,
            **settings,
        }) as stream:
            for raw in stream:
                if not raw.startswith(b"data: ") or raw.strip() == b"data: [DONE]":
                    continue
                event = json.loads(raw[6:])
                kind = event.get("type")
                if kind == "response.completed":
                    output = "".join(content["text"] for item in event["response"]["output"]
                                     for content in item.get("content", []) if content.get("type") == "output_text")
                    if not output:
                        break
                    with _LOCK:
                        data = _load(owner)
                        entry = data["accounts"].get(account, {})
                        still_current = entry.get("tokens", {}).get("access_token") == token
                        received_tier = event["response"].get("service_tier") or ""
                        verified = {"verified_model": model, "verified_tier": received_tier}
                        if preferences is not None:
                            verified["preferences"] = preferences
                        if still_current and any(entry.get(key) != value for key, value in verified.items()):
                            entry.update(verified)
                            _save(owner, data)
                    return output
                if kind in ("response.failed", "response.incomplete", "error"):
                    error = event.get("error") or event.get("response", {}).get("error") or event
                    _provider_error(error.get("code"), stage=stage, request_id=stream.headers.get("x-request-id"))
        _raise("CHATGPT_INCOMPLETE", "ChatGPT 回复流提前结束，未收到完整回复。请重试。")
    except HTTPError as error:
        try:
            data = json.loads(error.read(65536))
        except (ValueError, AttributeError):
            data = {}
        payload = data.get("error") if isinstance(data, dict) else None
        _provider_error(payload.get("code") if isinstance(payload, dict) else None,
                        stage=stage, status_code=error.code, request_id=error.headers.get("x-request-id"))
    except (URLError, OSError):
        _raise("CHATGPT_NETWORK", f"连接 ChatGPT 时无法完成「{stage}」，请检查本机后端到 OpenAI 的网络。")
    except (ValueError, KeyError, TypeError, AttributeError):
        _raise("CHATGPT_INVALID_RESPONSE", f"ChatGPT 在「{stage}」步骤返回了无法读取的内容。")


def _provider_error(code, *, stage, status_code=None, request_id=None):
    messages = {
        "subscription_sharing_usage_limit_exceeded": "已达到 ChatGPT 套餐或 CUE 的使用上限，请查看 ChatGPT 用量。",
        "subscription_sharing_usage_unavailable": "OpenAI 暂时无法查询套餐用量，请稍后重试。",
        "subscription_sharing_user_unavailable": "OpenAI 暂时无法读取 ChatGPT 账号信息，请稍后重试。",
        "subscription_sharing_user_not_eligible": "当前 ChatGPT 账号或工作区暂不允许 CUE 使用套餐。",
        "subscription_sharing_unsupported_capability": "ChatGPT 套餐拒绝了此请求的模型或参数。",
        "subscription_sharing_route_not_supported": "OpenAI 当前未开放此套餐调用接口。",
    }
    status_messages = {
        401: "ChatGPT 未接受当前授权。请检查账号及其应用授权。",
        403: "OpenAI 拒绝了当前请求，可能与账号、工作区权限或服务地区有关。",
        429: "ChatGPT 当前请求受限，请查看 ChatGPT 用量。",
        503: "OpenAI 的套餐调用服务暂时不可用，请稍后重试。",
    }
    safe_code = code if isinstance(code, str) and re.fullmatch(r"[a-zA-Z0-9_-]{1,100}", code) else ""
    safe_id = request_id if isinstance(request_id, str) and re.fullmatch(r"[a-zA-Z0-9_-]{1,100}", request_id) else ""
    message = messages.get(safe_code) or status_messages.get(status_code) or f"ChatGPT 未能完成「{stage}」。"
    detail = " · ".join(filter(None, [f"HTTP {status_code}" if status_code else "", safe_code, safe_id]))
    _raise("CHATGPT_CALL_FAILED", message + (f"（{detail}）" if detail else ""))
