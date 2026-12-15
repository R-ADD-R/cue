"""Bounded reuse of KeYeZhiXi's DeepSeek client for tutor skills."""

from hashlib import sha256
import json
from pathlib import Path

from django.conf import settings
from django.utils import timezone

from course_insight.contracts.errors import DomainError
from course_insight.contracts.intelligence import LLMGenerationRequest, LLMModelRef
from course_insight.infrastructure.deepseek import DeepSeekClient
from course_insight.infrastructure.deepseek_secrets import resolve_deepseek_api_key

from . import chatgpt_connection


def generate(prompt, payload, *, name, version="1", use_case="student_rag_qa", evidence_ids=()):
    body = json.dumps(payload, ensure_ascii=False, sort_keys=True)
    prompt += "\n输出必须是 JSON 对象，顶层必须包含 citation_ids 字段。仅填写实际引用的资料编号组成的不重复字符串数组，无引用时填 []。"
    provider = current_provider()
    if provider == "chatgpt":
        output = chatgpt_connection.generate_json(prompt, body)
        citations = output.get("citation_ids")
        output["citations"] = [key for key in citations if isinstance(key, str) and key in evidence_ids] if isinstance(citations, list) else []
        output["_provider"] = provider
        return output
    if provider == "local":
        return None
    api_key = deepseek_key()
    client = DeepSeekClient(api_key=api_key, max_attempts=2, timeout_seconds=28, max_tokens=3500)
    digest = sha256(body.encode()).hexdigest()
    request = LLMGenerationRequest(
        request_id=f"{name}_{digest}", use_case=use_case,
        model_ref=LLMModelRef(model_name=client.model_name, model_version=client.model_version, status="configured"),
        prompt_template_id=name, prompt_template_version=version, evidence_ids=list(evidence_ids),
        input_checksum=digest, created_at=timezone.now(),
    )
    invocation = client.invoke_json(request=request, messages=(
        {"role": "system", "content": prompt}, {"role": "user", "content": body},
    ))
    if invocation.result.status != "succeeded":
        raise DomainError(code="TUTOR_MODEL_UNAVAILABLE", module="m7",
                          message="模型暂时无法回应，已保留这轮提问，可以重试。", recoverable=True)
    output = dict(invocation.result.structured_output)
    # Preserve the tutor domain contract and only pass through supplied evidence.
    output["citations"] = [key for key in invocation.result.citation_ids if key in evidence_ids]
    output["_provider"] = "deepseek"
    return output


def deepseek_key():
    return chatgpt_connection.model_key(chatgpt_connection.OWNER.get(), "deepseek") or resolve_deepseek_api_key(
        Path(settings.COURSE_INSIGHT_RUNTIME_DIR)
    )


def current_provider():
    owner = chatgpt_connection.OWNER.get()
    if owner and chatgpt_connection.enabled():
        preferred, _ = chatgpt_connection.model_settings(owner)
        if preferred in ("chatgpt", "openai_api", "local"):
            return "local" if preferred == "openai_api" else preferred
    return "deepseek" if deepseek_key() else "local"

