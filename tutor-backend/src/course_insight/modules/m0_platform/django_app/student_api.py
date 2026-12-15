"""JSON API for the account-free student workflow."""

from dataclasses import asdict
from functools import wraps
import json

from django import forms
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction
from django.http import Http404, JsonResponse, QueryDict
from django.middleware.csrf import get_token
from django.urls import path, reverse
from django.utils import timezone
from django.views.decorators.http import require_GET, require_http_methods

from course_insight.contracts.errors import DomainError
from course_insight.modules.m1_course_governance.parsers import OCRRequiredError
from . import chatgpt_connection, learning_portrait, personal_study as study, profile_revisions, runtime, tutor_provider
from .account_file_cleanup import purge_pending_erasure_files, queue_erasure_file_cleanup
from .account_governance import erase_workspace_data, purge_runtime_class_scope
from .material_outline import outline
from .material_relationships import material_relationships
from . import tutor_endpoints
from .models import CourseClassWorkspace, CourseSourceVersion
from .tutor_models import TopicLearningProgress, TutorExchange
from .self_study_models import ProfileRevision
from .forms.assessment import AssessmentSubmissionForm
from .urls import urlpatterns as web_routes
from .views import student, student_files
from .views.viewmodels import StudentProfileView

_PREFIX = "/api/v1"
_SCOPE = "student/courses/<str:course_id>/classes/<str:class_id>/"
_ROUTES = {
    "student-qa", "student-course-file-download", "student-assessment", "student-submit",
    "student-result", "student-feedback",
}


def _json(value, status=200):
    return JsonResponse(value, status=status, headers={"Cache-Control": "no-store"},
                        json_dumps_params={"ensure_ascii": False})


def _url(url):
    return _PREFIX + url if url and url.startswith("/student/") else url


def _course_url(workspace):
    return f"{_PREFIX}/student/courses/{workspace.course_id}/classes/{workspace.class_id}"


def _data(request):
    if request.content_type == "application/json":
        data = json.loads(request.body)
        if not isinstance(data, dict):
            raise ValueError("请求数据应为 JSON 对象。")
        return data
    return request.POST


def _text(data, field, size):
    value = data.get(field, "")
    if not isinstance(value, str) or len(value) > size:
        raise ValueError(f"{field} 长度须在 {size} 字符以内。")
    return value.strip()


def _workspace_data(workspace):
    base = _course_url(workspace)
    return {
        "course_id": workspace.course_id, "class_id": workspace.class_id,
        "name": workspace.course_display_name, "base_url": base,
        "archived": workspace.status == CourseClassWorkspace.Status.ARCHIVED,
        "profile_url": base + "/profile/", "baseline_url": base + "/baseline/",
    }


def _visitor_view(view, *, scoped=False):
    @wraps(view)
    def wrapped(request, **scope):
        try:
            user = study.visitor(request)
            if scoped:
                course_id = scope.pop("course_id")
                class_id = scope.pop("class_id")
                scope["workspace"] = study.own_workspace(user, course_id, class_id)
            owner = chatgpt_connection.OWNER.set(str(user.pk))
            try:
                return view(request, **scope)
            finally:
                chatgpt_connection.OWNER.reset(owner)
        except PermissionDenied:
            return _json({"error": "forbidden"}, 403)
        except Http404:
            return _json({"error": "not_found"}, 404)
        except OCRRequiredError:
            return _json({"error": "ocr_required", "message": "扫描版 PDF 请先识别文字，或粘贴错题文字。"}, 400)
        except (ValueError, ValidationError) as error:
            return _json({"error": "invalid_input", "message": str(error)}, 400)
        except DomainError as error:
            return _json({"error": error.code, "message": error.message}, 400)
    return wrapped


def _personal(view):
    return _visitor_view(view, scoped=True)


@require_GET
@_visitor_view
def session(request):
    return _json({"csrf_token": get_token(request)})


@require_http_methods(["GET", "POST"])
@_visitor_view
def ai_connection(request):
    owner = chatgpt_connection.OWNER.get()
    if request.method == "POST":
        data = _data(request)
        action = data.get("action")
        if action == "authorize":
            url = chatgpt_connection.start(owner, _text(data, "account_id", 80))
            return _json({"authorize_url": url})
        if action == "cancel":
            chatgpt_connection.cancel(owner)
        elif action == "disconnect":
            chatgpt_connection.disconnect(owner)
        elif action == "test":
            provider = data.get("provider", "chatgpt")
            if provider == "chatgpt":
                chatgpt_connection.inference(owner, "Reply with OK.", "CUE connection test.", check_catalog=True)
            elif provider == "deepseek" and (key := tutor_provider.deepseek_key()):
                chatgpt_connection.test_deepseek(owner, key)
            else:
                raise ValueError("请先连接该服务或保存 API Key。")
        elif action in ("save", "clear", "use"):
            provider = data.get("provider")
            if provider not in (("deepseek",) if action != "use" else ("deepseek", "chatgpt", "local")):
                raise ValueError("未知的 AI 服务。")
            if action == "use":
                valid = (provider == "local" or
                         provider == "chatgpt" and chatgpt_connection.status(owner)["plan_allowed"] or
                         provider == "deepseek" and tutor_provider.deepseek_key())
                if not valid:
                    raise ValueError("请先连接该服务或保存 API Key。")
            chatgpt_connection.update_model(owner, action, provider, _text(data, "key", 512))
        else:
            raise ValueError("未知的 AI 连接操作。")
    current = chatgpt_connection.status(owner)
    _, settings = chatgpt_connection.model_settings(owner)
    deepseek_key = tutor_provider.deepseek_key()
    deepseek = settings.get("deepseek", {
        "configured": bool(deepseek_key), "verified_model": "deepseek-v4-flash" if
        chatgpt_connection.deepseek_env_verified(owner, deepseek_key) else "",
    })
    return _json({
        "provider": tutor_provider.current_provider(), "chatgpt": current,
        "deepseek": {**deepseek, "saved": "deepseek" in settings},
    })


@require_http_methods(["GET", "POST"])
@_visitor_view
def workspaces(request):
    if request.method == "POST":
        data = _data(request)
        demo = data.get("use_demo", False)
        if type(demo) is not bool:
            raise ValueError("use_demo 应为布尔值。")
        name = _text(data, "name", 100) or ("机器学习入门" if demo else "")
        if not name:
            raise ValueError("请输入学习主题。")
        return _json(_workspace_data(study.create_workspace(request.user, name, demo=demo)), 201)
    states = CourseClassWorkspace.Status
    archived = request.GET.get("archived") == "1"
    rows = study.personal_workspaces(request.user).filter(
        status=states.ARCHIVED if archived else states.ACTIVE,
    ).order_by("created_at")
    return _json({"workspaces": [_workspace_data(row) for row in rows]})


@require_http_methods(["PATCH", "DELETE"])
@_visitor_view
@transaction.atomic
def manage_workspace(request, course_id, class_id):
    workspace = study.own_workspace(request.user, course_id, class_id, manage=True)
    states = CourseClassWorkspace.Status
    if request.method == "DELETE":
        _require_course_idle(workspace)
        result = purge_runtime_class_scope(course_id=course_id, class_id=class_id)
        queue_erasure_file_cleanup(
            storage_keys=CourseSourceVersion.objects.filter(
                source__course_id=course_id, source__class_id=class_id,
            ).values_list("storage_key", flat=True),
            frozen_attempt_ids=result.frozen_attempt_ids,
        )
        erase_workspace_data(workspace)
        transaction.on_commit(purge_pending_erasure_files, robust=True)
        return _json({"deleted": True})
    data = _data(request)
    if set(data) == {"archived"} and type(data["archived"]) is bool:
        if data["archived"]:
            _require_course_idle(workspace)
        workspace.status = states.ARCHIVED if data["archived"] else states.ACTIVE
        workspace.save(update_fields=["status", "updated_at"])
    elif set(data) == {"name"} and workspace.status == states.ACTIVE:
        name = _text(data, "name", 100)
        if not name:
            raise ValueError("请输入课程名称。")
        workspace.course_display_name = name
        workspace.save(update_fields=["course_display_name", "updated_at"])
    else:
        raise ValueError("请选择重命名课程、归档课程或恢复课程。")
    return _json(_workspace_data(workspace))


def _require_course_idle(workspace):
    if TutorExchange.objects.filter(
        conversation__workspace=workspace, state=TutorExchange.State.PENDING,
        lease_until__gt=timezone.now(),
    ).exists():
        raise ValueError("这门课程的对话正在生成回复，请稍后再试。")


def _workspace_scope(workspace):
    return {"course_id": workspace.course_id, "class_id": workspace.class_id}


def _profile_observations(request, workspace):
    web = runtime.get_web_runtime()
    course = web.require_course(workspace.course_id)
    scored = _project("student-start", student._start_context(
        request, web, course, class_id=workspace.class_id, form=student.AssessmentStartForm(),
    ))
    own = study.profile_data(workspace)
    practice = list(TopicLearningProgress.objects.filter(workspace=workspace, attempts__gt=0))
    cards = profile_revisions.concepts_for(workspace, scored["profile"], own["imported_mistakes"], practice)
    return own, scored, cards


@require_GET
@_personal
def profile(request, workspace):
    own, scored, cards = _profile_observations(request, workspace)
    has_baseline = bool(scored["history"])
    has_practice = any(card["practice_attempts"] for card in cards)
    has_mistakes = bool(own["imported_mistakes"])
    base = _course_url(workspace)
    return _json({
        **own, "ready": has_baseline or has_mistakes or has_practice, "mastery": scored["profile"],
        "concept_cards": cards, "revision_url": base + "/profile/revisions/",
        "portrait": learning_portrait.Portrait(workspace, own["questionnaire"], cards).content(),
        "intake_url": base + "/intake/",
        "next_step": profile_revisions.guidance(cards, scored["history"], base),
        "history": scored["history"], "evidence_types": [
            name for name, present in (("baseline", has_baseline), ("imported_mistakes", has_mistakes), ("practice", has_practice))
            if present
        ],
    })


@require_http_methods(["POST", "DELETE"])
@_personal
def revisions(request, workspace):
    data = _data(request)
    target_key = _text(data, "target_key", 128)
    if request.method == "DELETE":
        ProfileRevision.objects.filter(workspace=workspace, target_key=target_key).delete()
        return _json({"removed": True})
    if set(data) - {"target_key", "state", "reason"}:
        raise ValueError("仅支持修订状态和原因。")
    state = _text(data, "state", 24)
    if state not in ProfileRevision.State.values:
        raise ValueError("请选择有效的修订状态。")
    _, _, cards = _profile_observations(request, workspace)
    if not any(card["key"] == target_key for card in cards):
        raise Http404
    row, _ = ProfileRevision.objects.update_or_create(
        workspace=workspace, target_key=target_key, defaults={"state": state, "reason": _text(data, "reason", 500)},
    )
    return _json(profile_revisions.revision_data(row))


@require_http_methods(["POST"])
@_personal
def portrait(request, workspace):
    data = _data(request)
    action = _text(data, "action", 16)
    if action not in {"generate", "ask", "correct"}:
        raise ValueError("请选择生成、提问或纠正。")
    own, _, concepts = _profile_observations(request, workspace)
    summary = learning_portrait.Portrait(workspace, own["questionnaire"], concepts)
    if action == "generate":
        return _json(summary.generate())
    return _json(summary.discuss(
        _text(data, "key", 20), _text(data, "quote", 180), _text(data, "message", 500), action,
    ))


@require_http_methods(["GET", "POST"])
@_personal
def material_outline(request, workspace, source_id):
    return _json(outline(workspace, source_id, generate=request.method == "POST"))


@require_http_methods(["POST"])
@_personal
def add_mistake(request, workspace):
    data = _data(request)
    rows = study.import_mistakes(
        workspace, topic=_text(data, "topic", 100), question=_text(data, "question", 16000),
        uploaded=request.FILES.get("file"),
    )
    return _json({"imported": [study.mistake_data(row) for row in rows],
                  "profile_url": _course_url(workspace) + "/profile/"}, 201)


@require_http_methods(["PATCH", "DELETE"])
@_personal
def update_mistake(request, workspace, mistake_id):
    row = study.mistake_row(workspace, mistake_id)
    if request.method == "DELETE":
        row.delete()
        return _json({"removed": True})
    data = _data(request)
    if not data or set(data) - {"topic", "question"}:
        raise ValueError("可更新字段为 topic、question。")
    for key, size in (("topic", 100), ("question", 16000)):
        if key in data:
            value = _text(data, key, size)
            if key == "question" and not value:
                raise ValueError("请填写错题内容。")
            setattr(row, key, value)
    row.save(update_fields=list(data))
    return _json(study.mistake_data(row))


@require_http_methods(["GET", "POST"])
@_personal
def files(request, workspace):
    scope = _workspace_scope(workspace)
    if request.method == "POST":
        uploaded = request.FILES.get("file")
        if uploaded is None:
            raise ValueError("请选择学习资料。")
        source, created = study.import_material(workspace, request.user, uploaded)
        return _json(_file(source, scope), 201 if created else 200)
    context = student_files.page(request, **scope).context_data
    return _json({
        "content_revision": context["content_revision"],
        "files": [_file(source, scope) for source in context["sources"]],
    })


def _file(source, scope):
    return {"id": source.pk, "name": source.display_name,
            "outline_url": reverse("tutor-api-outline", kwargs={**scope, "source_id": source.pk}),
            "download_url": _url(reverse("student-course-file-download", kwargs={**scope, "source_id": source.pk}))}


@require_GET
@_personal
def materials_graph(request, workspace):
    return _json(material_relationships(workspace))


def _paper(context):
    paper = asdict(context["paper"])
    for section in paper["sections"]:
        for item in section["items"]:
            name = AssessmentSubmissionForm.answer_field_name(item["item_instance_id"])
            field = context["form"].fields[name]
            item["field_name"] = name
            if isinstance(field, forms.ChoiceField):
                item["input_type"] = "choice"
                item["options"] = [{"value": value, "label": label} for value, label in field.choices]
            else:
                item["input_type"] = "integer" if isinstance(field, forms.IntegerField) else (
                    "number" if isinstance(field, forms.FloatField) else "text"
                )
    return paper


def _project(name, context):
    form = context.get("form")
    errors = form.errors.get_json_data() if form is not None and form.is_bound else {}
    if name == "student-start":
        history = [asdict(item) for item in context["assessment_history"]]
        for row in history:
            row["result_url"] = _url(row["result_url"])
            row["task_label"] = "摸底练习"
        mastery = context["profile"]
        if mastery is None:
            mastery = StudentProfileView(
                ready=False, message="完成一次摸底后可查看知识点掌握度。", mastered=(), consolidating=(),
                priority_support=(), next_practice_concept_ids=(), next_practice_names=(), progress=(),
            )
        return {"profile": asdict(mastery), "history": history,
                "flow_token": form.initial.get("flow_token"), "errors": errors}
    if name == "student-qa":
        answer = context["answer"]
        return {"available": context["qa_available"], "answer": asdict(answer) if answer is not None else None,
                "message": context.get("error_message"), "errors": errors}
    if name in {"student-assessment", "student-submit"}:
        data = {"flow_token": context.get("flow"), "submit_url": _url(context.get("submit_url")), "errors": errors}
        if "paper" in context:
            data["paper"] = _paper(context) if form is not None else asdict(context["paper"])
        return data
    if context.get("waiting_status"):
        return {"status": "waiting", "waiting_status": context["waiting_status"]}
    questions = [asdict(detail) for detail in context["question_details"]]
    if name == "student-result":
        result = context["result"]
        return {"status": "pending_review" if result.score_pending_rescore else "complete",
                "result": asdict(result), "questions": questions, "feedback_url": _url(context["feedback_url"])}
    if name == "student-feedback":
        return {"status": "complete", "feedback": asdict(context["feedback"]), "questions": questions}
    raise RuntimeError(f"Unmapped self-study route: {name}")


def _prepare_form(request, name):
    if request.method != "POST":
        return
    if request.content_type == "application/json":
        post = QueryDict(mutable=True)
        for key, value in _data(request).items():
            if type(value) not in (str, int, float, bool):
                raise ValueError("作答字段须为单个值。")
            post[key] = str(value)
        request.POST = post
    if name == "student-start":
        request.POST = request.POST.copy()
        request.POST["task_type_hint"] = "diagnostic"


def _adapt(name, view):
    @_personal
    def adapted(request, workspace, **kwargs):
        _prepare_form(request, name)
        if name == "student-start":
            release = workspace.active_release
            ready = bool(release and release.questions.filter(concept_links__status="usable").exists())
            if request.method == "POST" and not ready:
                return _json({"error": "baseline_unavailable",
                              "message": "请导入含至少三个概念定义的资料，或使用示例主题开始摸底。"}, 409)
        response = view(request, **_workspace_scope(workspace), **kwargs)
        if 300 <= response.status_code < 400 and response.has_header("Location"):
            return _json({"next": _url(response["Location"])})
        if not hasattr(response, "context_data"):
            return response
        payload = _project(name, response.context_data)
        if name == "student-start":
            payload.update(ready=ready, profile_url=_course_url(workspace) + "/profile/")
            payload.pop("profile")
        if name == "student-result":
            payload["profile_url"] = _course_url(workspace) + "/profile/"
        return _json(payload, response.status_code)
    return adapted


urlpatterns = [
    path("session/", session, name="tutor-api-session"),
    path("student/ai-connection/", ai_connection, name="tutor-api-ai-connection"),
    path("student/", workspaces, name="tutor-api-student-home"),
    path(_SCOPE + "workspace/", manage_workspace, name="tutor-api-workspace"),
    path(_SCOPE + "files/", files, name="tutor-api-files"),
    path(_SCOPE + "files/graph/", materials_graph, name="tutor-api-materials-graph"),
    path(_SCOPE + "files/<uuid:source_id>/outline/", material_outline, name="tutor-api-outline"),
    path(_SCOPE + "profile/revisions/", revisions, name="tutor-api-revisions"),
    path(_SCOPE + "profile/portrait/", portrait, name="tutor-api-portrait"),
    path(_SCOPE + "profile/", profile, name="tutor-api-profile"),
    path(_SCOPE + "mistakes/", add_mistake, name="tutor-api-mistakes"),
    path(_SCOPE + "mistakes/<uuid:mistake_id>/", update_mistake, name="tutor-api-mistake"),
    path(_SCOPE + "baseline/", _adapt("student-start", student.start), name="tutor-api-baseline"),
    *[path(str(route.pattern), _adapt(route.name, route.callback), name="tutor-api-" + route.name)
      for route in web_routes if route.name in _ROUTES],
]


urlpatterns += tutor_endpoints.paths(_SCOPE, _personal, _json, _data, _text)
