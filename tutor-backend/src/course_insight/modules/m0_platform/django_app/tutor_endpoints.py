"""Course-plan, conversation, and practice routes for the student app."""

from uuid import UUID

from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import transaction
from django.http import Http404
from django.urls import path
from django.utils import timezone
from django.views.decorators.http import require_http_methods

from . import personal_study, tutor_conversations as chats, tutor_plan, tutor_practice, tutor_prompts
from .self_study_models import PersonalStudyProfile
from .tutor_models import TutorConversation, TutorExchange


def paths(scope, personal, json_response, data_for, text_for):
    def route(methods):
        def decorate(view):
            return require_http_methods(methods)(personal(view))
        return decorate

    @route(["GET", "POST"])
    def intake(request, workspace):
        row = PersonalStudyProfile.objects.get(workspace=workspace)
        if request.method == "POST":
            data = data_for(request)
            required = {"style", "foundation", "pace", "daily_minutes"}
            if required - set(data):
                raise ValueError("请补全讲解偏好、基础、节奏和学习时间。")
            settings = {key: text_for(data, key, size) for key, size in (
                ("grade", 80), ("major", 100), ("prerequisites", 800), ("prior_score", 150),
                ("weak_areas", 600), ("goal", 400), ("style", 24), ("foundation", 24), ("pace", 24),
            )}
            if (settings["style"] not in {"analogy", "deduction", "guided"}
                    or settings["foundation"] not in {"beginning", "developing", "strong"}
                    or settings["pace"] not in {"slow", "steady", "fast"}):
                raise ValueError("请选择有效的学习偏好。")
            settings["daily_minutes"] = _integer(data["daily_minutes"], 5, 480)
            if "focus_minutes" in data:
                settings["focus_minutes"] = _integer(data["focus_minutes"], 5, 180)
            # Subsequent submissions replace the student's own questionnaire, not their assessments.
            row.questionnaire = settings
            row.save(update_fields=["questionnaire", "updated_at"])
        return json_response({"ready": bool(row.questionnaire), "questionnaire": row.questionnaire})

    @route(["GET", "POST"])
    def plan(request, workspace):
        if request.method == "GET":
            return json_response(tutor_plan.view(workspace))
        data = data_for(request)
        action = data.get("action", "draft")
        if action == "confirm":
            return json_response(tutor_plan.confirm(workspace, data.get("plan_id")))
        if action == "preview_revision":
            return json_response(tutor_plan.preview_revision(
                workspace, data.get("plan_id"), data.get("topic_keys"), text_for(data, "feedback", 1500),
            ))
        if action == "apply_revision":
            return json_response(tutor_plan.apply_revision(workspace, text_for(data, "token", 65536)))
        if action != "draft":
            raise ValueError("请选择生成、调整或确认课程计划。")
        title = text_for(data, "title", 100) or workspace.course_display_name
        syllabus = text_for(data, "syllabus", 6000)
        return json_response(tutor_plan.draft(workspace, title, syllabus, _integer(data.get("weeks", 2), 1, 52)))

    @route(["GET", "POST"])
    def conversations(request, workspace):
        if request.method == "GET":
            archived = request.GET.get("archived") == "1"
            return json_response({"items": chats.conversations(
                workspace, archived=archived, query=text_for(request.GET, "q", 100),
            ), "skills": tutor_prompts.catalog()})
        data = data_for(request)
        topic = text_for(data, "topic", 100)
        title = text_for(data, "title", 100) or topic or "新对话"
        row = TutorConversation.objects.create(workspace=workspace, topic=topic, title=title)
        if topic:
            tutor_plan.record_progress(workspace, topic)
        return json_response(chats.conversation_data(row), 201)

    @route(["GET", "PATCH", "DELETE"])
    def conversation(request, workspace, conversation_id):
        if request.method == "GET":
            row = chats.get_conversation(workspace, conversation_id)
            raw = request.GET.get("before", "")
            return json_response(chats.history(row, _integer(raw, 1, 2**63 - 1) if raw else None))
        with transaction.atomic():
            row = TutorConversation.objects.select_for_update().filter(pk=conversation_id, workspace=workspace).first()
            if row is None:
                raise Http404
            if request.method == "DELETE":
                if not row.archived:
                    raise ValueError("请先归档对话，再永久删除。")
                if row.exchanges.filter(state="pending", lease_until__gt=timezone.now()).exists():
                    raise ValueError("这段对话正在生成回复，请稍后再删除。")
                row.delete()
                return json_response({"deleted": True})
            data = data_for(request)
            if not data or set(data) - {"title", "archived"}:
                raise ValueError("可修改标题或归档状态。")
            if "title" in data:
                row.title = text_for(data, "title", 100)
                if not row.title:
                    raise ValueError("请输入对话名称。")
            if "archived" in data:
                if type(data["archived"]) is not bool:
                    raise ValueError("archived 应为布尔值。")
                row.archived = data["archived"]
            row.save(update_fields=[*data, "updated_at"])
            return json_response(chats.conversation_data(row))

    @route(["POST"])
    def send(request, workspace, conversation_id):
        row = chats.get_conversation(workspace, conversation_id)
        data = data_for(request)
        uploaded = request.FILES.get("file")
        page = data.get("page")
        request_id = data.get("request_id")
        status, fresh = chats.send(
            row, question=text_for(data, "question", 6000), skill=text_for(data, "skill", 24) or "study",
            request_id=str(UUID(str(request_id))) if request_id else None, file=uploaded,
            page=_integer(page, 1, 9999) if page else None, retry=data.get("retry") is True,
        )
        return json_response(status, 202 if status["status"] == "pending" else 201 if fresh else 200)

    @route(["POST"])
    def fork(request, workspace, conversation_id):
        row = chats.get_conversation(workspace, conversation_id)
        split = data_for(request).get("through")
        return json_response(chats.conversation_data(chats.fork(row, _integer(split, 1, 2**63 - 1))), 201)

    @route(["POST"])
    def save_note(request, workspace, conversation_id):
        row = chats.get_conversation(workspace, conversation_id)
        data = data_for(request)
        index = _integer(data.get("turn_id"), 1, 2**63 - 1)
        turn = row.exchanges.filter(id=index, state=TutorExchange.State.COMPLETE).first()
        if turn is None:
            raise Http404
        title = text_for(data, "title", 80) or row.title
        title = "".join(char if char.isalnum() or char in "-_ " else "-" for char in title).strip() or "学习总结"
        reply = turn.response
        lines = ["# " + title, "", "## 学习总结", reply.get("summary") or reply["reply"]]
        for key, heading in (("hint", "提示"), ("check", "自查问题")):
            if reply.get(key):
                lines.extend(["", f"## {heading}", reply[key]])
        if reply.get("sources"):
            lines.extend(["", "## 参考资料", *[
                f"- {source['file_name']}（{source['locator']}）" for source in reply["sources"]
            ]])
        filename = f"{title}-{turn.pk}.md"
        file = SimpleUploadedFile(filename, "\n".join(lines).encode("utf-8"), content_type="text/markdown")
        source, created = personal_study.import_material(workspace, request.user, file)
        return json_response({"id": source.pk, "name": source.display_name}, 201 if created else 200)

    @route(["POST"])
    def practice(request, workspace):
        topic = text_for(data_for(request), "topic", 100)
        if not topic:
            raise ValueError("请指定要练习的知识点。")
        return json_response(tutor_practice.start(workspace, topic), 201)

    @route(["POST"])
    def practice_result(request, workspace, practice_id):
        return json_response(tutor_practice.finish(workspace, practice_id, data_for(request).get("answers")))

    return [
        path(scope + "intake/", intake, name="tutor-intake"),
        path(scope + "plan/", plan, name="tutor-plan"),
        path(scope + "conversations/", conversations, name="tutor-conversations"),
        path(scope + "conversations/<uuid:conversation_id>/", conversation, name="tutor-conversation"),
        path(scope + "conversations/<uuid:conversation_id>/turns/", send, name="tutor-turn"),
        path(scope + "conversations/<uuid:conversation_id>/fork/", fork, name="tutor-fork"),
        path(scope + "conversations/<uuid:conversation_id>/notes/", save_note, name="tutor-note"),
        path(scope + "practice/", practice, name="tutor-practice"),
        path(scope + "practice/<uuid:practice_id>/submit/", practice_result, name="tutor-practice-submit"),
    ]


def _integer(value, minimum, maximum):
    if not (type(value) is int or isinstance(value, str) and value.isdecimal()):
        raise ValueError(f"请填写 {minimum} 至 {maximum} 范围内的整数。")
    number = int(value)
    if not minimum <= number <= maximum:
        raise ValueError(f"请填写 {minimum} 至 {maximum} 范围内的整数。")
    return number

