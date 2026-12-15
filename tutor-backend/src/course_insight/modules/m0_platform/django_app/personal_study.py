"""Local self-study enrollment, material indexing, and profile management."""

from collections import Counter
from hashlib import sha256
from itertools import islice
import re
from uuid import uuid4

from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.http import Http404
from django.contrib.auth.models import Permission
from django.utils import timezone

from course_insight.modules.m1_course_governance.chunking import ChunkingPolicy, split_parsed_blocks
from course_insight.modules.m1_course_governance.parser_protocol import DEFAULT_MAX_BYTES
from course_insight.modules.m1_course_governance.parsers import parse_source
from .file_validation import validate_uploaded_file
from .models import (
    AccountType, ClassMembership, CourseClassWorkspace, CourseKnowledgeRelease,
    CourseSource, CourseSourceVersion, KnowledgeIngestionJob, ReleaseConcept,
    ReleaseConceptSource, ReleaseQuestion, ReleaseQuestionConceptLink, User,
)
from .self_study_models import ImportedMistake, PersonalStudyProfile
from .views.knowledge import _store


_PERMISSIONS = (
    "start_assessment", "submit_assessment", "view_own_result", "view_own_feedback",
    "ask_course_question", "view_course_files",
)
_DEFINITION = re.compile(r"^([\u4e00-\u9fffA-Za-z0-9_（）()+ /-]{2,40}?)(?:是指|是|指|用于|表示|[:：])(.{6,240})$")
_UPLOAD_LIMIT = 10 * 1024 * 1024
MATERIAL_PAGE_LIMIT = 1_000


def visitor(request):
    ident = request.session.get("self_study_visitor")
    if not ident:
        ident = uuid4().hex
        request.session["self_study_visitor"] = ident
    username = "local-study-" + ident
    with transaction.atomic():
        user, created = User.objects.get_or_create(
            actor_id="pseudonym_study_" + ident,
            defaults={"username": username, "account_type": AccountType.STUDENT},
        )
        if created:
            user.set_unusable_password()
            user.save(update_fields=["password"])
            user.user_permissions.add(*Permission.objects.filter(
                content_type__app_label="m0_platform_web", codename__in=_PERMISSIONS,
            ))
    request.user = user
    return user


@transaction.atomic
def create_workspace(user, name, *, demo=False):
    ident = uuid4().hex
    workspace = CourseClassWorkspace.objects.create(
        course_id="course_study_" + ident, class_id="class_personal",
        course_display_name=name, class_display_name="个人自学",
    )
    ClassMembership.objects.create(workspace=workspace, student=user)
    PersonalStudyProfile.objects.create(workspace=workspace)
    if demo:
        from .self_study_demo import publish_demo

        publish_demo(workspace, user)
    return workspace


def personal_workspaces(user):
    return CourseClassWorkspace.objects.filter(
        owner_teacher__isnull=True, memberships__student=user,
        memberships__status=ClassMembership.Status.ACTIVE, memberships__removed_at__isnull=True,
    )


def own_workspace(user, course_id, class_id, *, manage=False):
    rows = personal_workspaces(user).filter(course_id=course_id, class_id=class_id)
    if manage:
        rows = rows.filter(course_id__startswith="course_study_", class_id="class_personal").select_for_update()
    else:
        rows = rows.filter(status=CourseClassWorkspace.Status.ACTIVE)
    workspace = rows.first()
    if workspace is None:
        raise PermissionDenied
    return workspace


def profile_data(workspace):
    profile = PersonalStudyProfile.objects.get(workspace=workspace)
    mistakes = list(ImportedMistake.objects.filter(workspace=workspace).order_by("-created_at", "id"))
    counts = Counter(row.topic for row in mistakes if row.topic)
    return {
        "questionnaire": profile.questionnaire,
        "settings": {"goal": profile.goal, "notes": profile.notes, "focus_topics": profile.focus_topics},
        "imported_mistakes": [mistake_data(row) for row in mistakes],
        "mistake_topics": [{"topic": topic, "count": count} for topic, count in counts.most_common()],
    }


def mistake_data(row):
    return {
        "id": row.pk, "topic": row.topic, "question": row.question, "file_name": row.filename,
        "locator": row.location, "created_at": row.created_at,
    }


def mistake_row(workspace, mistake_id):
    row = ImportedMistake.objects.filter(workspace=workspace, pk=mistake_id).first()
    if row is None:
        raise Http404
    return row


def upload_blocks(uploaded, *, material=False):
    limit = DEFAULT_MAX_BYTES if material else _UPLOAD_LIMIT
    if uploaded.size > limit:
        raise ValueError(f"文件超过单份 {limit // (1024 * 1024)} MB 的上传上限。")
    validated = validate_uploaded_file(uploaded, source_type="knowledge", max_bytes=limit)
    parsed = parse_source(
        validated.display_name, validated.payload, page_limit=MATERIAL_PAGE_LIMIT if material else None,
    )
    if not parsed.blocks:
        raise ValueError("文件没有可读取的文字。")
    return validated, parsed.blocks


def import_mistakes(workspace, *, topic, question, uploaded):
    if uploaded is None:
        if not question:
            raise ValueError("请输入错题或选择文件。")
        row = ImportedMistake.objects.create(workspace=workspace, topic=topic, question=question)
        return (row,)
    validated, blocks = upload_blocks(uploaded)
    # One upload is one evidence item. Its extracts preserve every included locator.
    detail = "\n\n".join(f"[{block.locator}] {block.text}" for block in blocks)
    if len(detail) > 16_000:
        raise ValueError("错题文件太长，请分成几份上传。")
    return (ImportedMistake.objects.create(
        workspace=workspace, topic=topic, question=detail, filename=validated.display_name,
        location=blocks[0].locator if len(blocks) == 1 else "",
    ),)


def import_material(workspace, user, uploaded):
    validated, blocks = upload_blocks(uploaded, material=True)
    blocks = split_parsed_blocks(blocks, ChunkingPolicy(max_chars=2_000))
    target = None
    try:
        with transaction.atomic():
            workspace = own_workspace(user, workspace.course_id, workspace.class_id, manage=True)
            if workspace.status != CourseClassWorkspace.Status.ACTIVE:
                raise PermissionDenied
            scope = {"course_id": workspace.course_id, "class_id": workspace.class_id}
            existing = CourseSourceVersion.objects.filter(
                source__course_id=workspace.course_id, source__class_id=workspace.class_id,
                source__status=CourseSource.Status.ACTIVE, sha256=validated.sha256,
            ).select_related("source").first()
            if existing is not None:
                return existing.source, False
            storage_key, target = _store(validated.payload)
            source = CourseSource.objects.create(
                **scope, display_name=validated.display_name, source_type=CourseSource.SourceType.KNOWLEDGE,
                status=CourseSource.Status.ACTIVE, created_by=user,
            )
            version = CourseSourceVersion.objects.create(
                source=source, version_number=1, storage_key=storage_key, sha256=validated.sha256,
                media_type=validated.media_type, size_bytes=len(validated.payload), status=CourseSourceVersion.Status.ACTIVE,
            )
            release = _extend_release(workspace, user, validated.sha256)
            _index_blocks(release, version, validated.display_name, blocks)
            _add_definition_questions(release)
            workspace.active_release = release
            workspace.content_revision = release.version_number
            workspace.save(update_fields=["active_release", "content_revision"])
    except Exception:
        if target is not None:
            target.unlink(missing_ok=True)
            target.parent.rmdir()
        raise
    return source, True


def _extend_release(workspace, user, digest):
    scope = {"course_id": workspace.course_id, "class_id": workspace.class_id}
    old = workspace.active_release
    job = KnowledgeIngestionJob.objects.create(
        **scope, requested_by=user, status=KnowledgeIngestionJob.Status.SUCCEEDED, progress=100,
        change_set_checksum=digest,
    )
    if old:
        old.status = CourseKnowledgeRelease.Status.RETIRED
        old.save(update_fields=["status"])
    release = CourseKnowledgeRelease.objects.create(
        **scope, job=job, status=CourseKnowledgeRelease.Status.ACTIVE,
        version_number=workspace.content_revision + 1, activated_at=timezone.now(),
        content_checksum=sha256(f"{old.content_checksum if old else ''}:{digest}".encode()).hexdigest(),
    )
    if not old:
        return release
    old_concepts = list(old.concepts.order_by("pk").prefetch_related("source_references"))
    new_concepts = ReleaseConcept.objects.bulk_create([
        ReleaseConcept(
            release=release, concept_id=concept.concept_id, name=concept.name,
            description=concept.description, aliases=concept.aliases,
        )
        for concept in old_concepts
    ])
    concepts = {previous.pk: current for previous, current in zip(old_concepts, new_concepts, strict=True)}
    old_references = [ref for previous in old_concepts for ref in previous.source_references.all()]
    new_references = ReleaseConceptSource.objects.bulk_create([
        ReleaseConceptSource(
            concept=concepts[ref.concept_id], source_version_id=ref.source_version_id, chunk_id=ref.chunk_id,
            locator=ref.locator, chunk_text=ref.chunk_text, span_start=ref.span_start,
            span_end=ref.span_end, relation_type=ref.relation_type,
        )
        for ref in old_references
    ])
    references = {previous.pk: current.pk for previous, current in zip(old_references, new_references, strict=True)}
    # Material-derived questions are regenerated against all current sources.
    for previous in old.questions.exclude(question_id__startswith="study_").prefetch_related("concept_links"):
        question = ReleaseQuestion.objects.create(
            release=release, question_id=previous.question_id, source_version_id=previous.source_version_id,
            question_type=previous.question_type, ordinal=previous.ordinal, locator=previous.locator,
            stem=previous.stem, payload=previous.payload,
        )
        for link in previous.concept_links.all():
            evidence = [{**row, "source_ref_id": references.get(row["source_ref_id"], row["source_ref_id"])}
                        if "source_ref_id" in row else row for row in link.evidence]
            ReleaseQuestionConceptLink.objects.create(
                question=question, concept=concepts[link.concept_id], confidence=link.confidence,
                status=link.status, evidence=evidence,
            )
    return release


def _index_blocks(release, version, name, blocks):
    concepts = []
    indexed = []
    for index, block in enumerate(blocks, 1):
        text = block.text.strip()
        if not text:
            continue
        first = re.split(r"[。！？\n]", text, maxsplit=1)[0].strip()
        match = _DEFINITION.fullmatch(first)
        label = match.group(1).strip() if match else f"{name} · {block.locator}"
        concept_id = "material_" + sha256(f"{version.source_id}:{index}".encode()).hexdigest()[:32]
        concepts.append(ReleaseConcept(
            release=release, concept_id=concept_id, name=label[:255], description=first[:4000],
        ))
        indexed.append((index, block.locator, text, bool(match)))
    created = ReleaseConcept.objects.bulk_create(concepts)
    ReleaseConceptSource.objects.bulk_create([
        ReleaseConceptSource(
            concept=concept, source_version=version, chunk_id=f"material-{index}", locator=locator,
            chunk_text=text, span_start=0, span_end=len(text), relation_type="definition" if definition else "explanation",
        )
        for concept, (index, locator, text, definition) in zip(created, indexed, strict=True)
    ])


def _add_definition_questions(release):
    sources = (
        ReleaseConceptSource.objects.filter(concept__release=release, concept__concept_id__startswith="material_")
        .select_related("concept", "source_version").order_by("pk")
    )
    definitions = {}
    for ref in sources:
        match = _DEFINITION.fullmatch(ref.concept.description)
        if match:
            term, definition = (part.strip() for part in match.groups())
            definitions.setdefault(term, (definition, ref))
    if len(definitions) < 3:
        return
    stems = list(definitions)
    questions = []
    references = []
    for index, term in enumerate(stems):
        definition, ref = definitions[term]
        if term in definition:
            continue
        distractors = list(islice((other for other in stems if other != term and other not in definition), 2))
        if len(distractors) < 2:
            continue
        choices = [*distractors]
        choices.insert(index % 3, term)
        questions.append(ReleaseQuestion(
            release=release, source_version=ref.source_version, question_type="choice", ordinal=index + 1,
            question_id="study_" + ref.concept.concept_id, locator=ref.locator,
            stem=f"根据资料，以下描述对应哪个概念？\n{definition}",
            payload={"options": dict(zip("ABC", choices)), "accepted_answers": ["ABC"[index % 3]],
                     "explanation": ref.concept.description},
        ))
        references.append(ref)
    created = ReleaseQuestion.objects.bulk_create(questions)
    ReleaseQuestionConceptLink.objects.bulk_create([
        ReleaseQuestionConceptLink(
            question=question, concept=ref.concept, confidence=1, status="usable",
            evidence=[{"source_ref_id": ref.pk}],
        )
        for question, ref in zip(created, references, strict=True)
    ])
