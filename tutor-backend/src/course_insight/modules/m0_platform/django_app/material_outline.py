"""Traceable local and DeepSeek outlines of one imported material version."""

import re
from uuid import uuid4

from django.db import transaction
from django.http import Http404
from django.utils import timezone

from course_insight.application.knowledge_ingestion_extraction import _parse_chunks
from course_insight.contracts.errors import DomainError
from course_insight.contracts.intelligence import LLMModelRef
from course_insight.contracts.knowledge_ingestion import KnowledgeCandidate, KnowledgeExtractionBatch
from course_insight.infrastructure.deepseek import DeepSeekClient
from course_insight.modules.m3_knowledge_bundle.concept_merge import merge_knowledge_candidates
from course_insight.modules.m7_local_model.extraction_batches import build_extraction_batches
from course_insight.modules.m7_local_model.knowledge_extraction import DeepSeekKnowledgeExtractionAdapter, _parse_candidates
from course_insight.modules.m7_local_model.policy import DEFAULT_M7_EXECUTION_POLICY
from course_insight.modules.m7_local_model.prompts import knowledge_extraction_prompt

from . import chatgpt_connection, tutor_provider
from .models import CourseSourceVersion
from .personal_study import MATERIAL_PAGE_LIMIT
from .self_study_models import MaterialOutline
from .views.student_files import active_material

_LEASE_SECONDS = 240


def outline(workspace, source_id, *, generate=False):
    source, version, target = active_material(
        course_id=workspace.course_id, class_id=workspace.class_id, source_id=source_id,
    )
    cached = MaterialOutline.objects.filter(source_version=version).first()
    if cached is not None and cached.topics:
        return _response(source.display_name, cached)
    provider = tutor_provider.current_provider()
    available = provider != "local"
    if not target.is_file():
        raise Http404
    if not generate:
        chunks = _parse_chunks(source, version, target.read_bytes(), page_limit=MATERIAL_PAGE_LIMIT)
        return _response(
            source.display_name, cached, available=available, local_topics=[_local_topic(chunk) for chunk in chunks],
        )
    if not available:
        raise DomainError(code="OUTLINE_PROVIDER_MISSING", module="m7",
                          message="连接 ChatGPT 或配置 DeepSeek 后可进行 AI 梳理。原文结构可直接查看。")
    if not cached or not cached.generation:
        chunks = _parse_chunks(source, version, target.read_bytes(), page_limit=MATERIAL_PAGE_LIMIT)
        batches = build_extraction_batches(chunks, course_id=workspace.course_id, max_chunks=32)
        if len(batches) > 1:
            # Publish the batch plan so the page can show progress before the first model call.
            cached = _prepare(version, batches)
            return _response(source.display_name, cached, available=True)
        cached = _prepare(version, batches)
    return _advance(source.display_name, workspace.course_id, cached.pk, provider)


def _response(name, record, *, available=False, local_topics=()):
    if record and record.topics:
        return {"file_name": name, "mode": "ai", "topics": record.topics, "can_generate": True}
    response = {"file_name": name, "mode": "local", "topics": list(local_topics), "can_generate": available}
    if record and record.generation:
        state = record.generation
        response["generation"] = {
            "completed": state["completed"], "total": len(state["batches"]),
            "running": state.get("until", 0) > timezone.now().timestamp(),
        }
    return response


@transaction.atomic
def _prepare(version, batches):
    if not CourseSourceVersion.objects.select_for_update().filter(pk=version.pk).exists():
        raise Http404
    record, _ = MaterialOutline.objects.select_for_update().get_or_create(
        source_version=version, defaults={"topics": []},
    )
    if not record.generation and not record.topics:
        record.generation = {
            "batches": [batch.model_dump(mode="json") for batch in batches],
            "candidates": [], "completed": 0,
        }
        record.save(update_fields=["generation"])
    return record


@transaction.atomic
def _claim(record_id):
    record = MaterialOutline.objects.select_for_update().filter(pk=record_id).first()
    if record is None:
        raise Http404
    state = record.generation
    now = timezone.now().timestamp()
    if record.topics or not state or state.get("until", 0) > now:
        return record, None
    token = uuid4().hex
    state.update(token=token, until=now + _LEASE_SECONDS)
    record.save(update_fields=["generation"])
    return record, token


def _advance(name, course_id, record_id, provider):
    record, token = _claim(record_id)
    if token is None:
        return _response(name, record, available=True)
    state = record.generation
    try:
        batch = KnowledgeExtractionBatch.model_validate(state["batches"][state["completed"]])
        if provider == "chatgpt":
            prompt = knowledge_extraction_prompt(batch, DEFAULT_M7_EXECUTION_POLICY)
            system = "\n".join(row["content"] for row in prompt.messages if row["role"] == "system")
            body = "\n".join(row["content"] for row in prompt.messages if row["role"] == "user")
            try:
                candidates, _ = _parse_candidates(chatgpt_connection.generate_json(system, body), batch)
            except (ValueError, KeyError, TypeError) as error:
                raise DomainError(code="OUTLINE_INVALID", module="m7",
                                  message="AI 提取的要点未通过原文核验，请重试。") from error
        else:
            adapter = DeepSeekKnowledgeExtractionAdapter(
                DeepSeekClient(api_key=tutor_provider.deepseek_key(), model_name="deepseek-v4-flash", max_attempts=1, timeout_seconds=18),
            )
            model = LLMModelRef(model_name="deepseek-v4-flash", model_version="runtime-api", status="configured")
            candidates = adapter.extract(batch, model_ref=model, created_at=timezone.now()).candidates
        state["candidates"].extend(candidate.model_dump(mode="json") for candidate in candidates)
        state["completed"] += 1
        topics = _ai_topics(course_id, state) if state["completed"] == len(state["batches"]) else None
    except Exception:
        _save_batch(record_id, token)
        raise
    record = _save_batch(record_id, token, state=state, topics=topics)
    if topics == [] and not record.topics:
        raise DomainError(code="OUTLINE_EMPTY", module="m7", message="AI 没有从这份资料提取到明确要点。")
    return _response(name, record, available=True)


@transaction.atomic
def _save_batch(record_id, token, *, state=None, topics=None):
    record = MaterialOutline.objects.select_for_update().filter(pk=record_id).first()
    if record is None:
        raise Http404
    if record.generation.get("token") != token:
        return record
    if topics is not None:
        record.topics = topics
        record.generation = {}
    else:
        record.generation = state if state is not None else record.generation
        record.generation.pop("token", None)
        record.generation.pop("until", None)
    record.save(update_fields=["generation", "topics"])
    return record


def _local_topic(chunk):
    first = chunk.text.splitlines()[0].strip().lstrip("# ")
    definition = re.match(r"^(.{2,36}?)[：:](?![/\d])", first)
    return {
        "title": definition[1].strip() if definition else first[:56], "summary": "",
        "sources": [{"id": chunk.chunk_id, "locator": chunk.locator, "quote": chunk.text}],
    }


def _ai_topics(course_id, state):
    text_by_id = {chunk["chunk_id"]: chunk["text"] for batch in state["batches"] for chunk in batch["chunks"]}
    candidates = [KnowledgeCandidate.model_validate(candidate) for candidate in state["candidates"]]
    rank = {chunk_id: index for index, chunk_id in enumerate(text_by_id)}
    concepts = sorted(merge_knowledge_candidates(course_id, candidates),
                      key=lambda topic: min(rank[ref.chunk_id] for ref in topic.evidence))
    return [
        {"title": concept.name, "summary": concept.description, "sources": [
            {"id": ref.chunk_id, "locator": ref.locator,
             "quote": text_by_id[ref.chunk_id][ref.span_start:ref.span_end]}
            for ref in concept.evidence]}
        for concept in concepts
    ]

