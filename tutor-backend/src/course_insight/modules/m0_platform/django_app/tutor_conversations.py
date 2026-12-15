"""Workspace-scoped learning conversations with recoverable turn processing."""

from datetime import timedelta
from hashlib import sha256
import json
import re
from uuid import UUID, uuid4

from django.db import transaction
from django.db.models import F, Q
from django.http import Http404
from django.utils import timezone

from course_insight.contracts.errors import DomainError
from .models import CourseClassWorkspace, ReleaseConceptSource
from .self_study_models import PersonalStudyProfile
from .tutor_attachment import read_attachment
from .tutor_models import TopicLearningProgress, TutorConversation, TutorExchange
from . import learning_portrait, tutor_cards, tutor_prompts, tutor_provider


def conversations(workspace, *, archived=False, query=""):
    rows = TutorConversation.objects.filter(workspace=workspace, archived=archived)
    if query:
        rows = rows.filter(Q(title__icontains=query) | Q(exchanges__question__icontains=query)).distinct()
    return [conversation_data(row) for row in rows.order_by("-updated_at", "-created_at")]


def conversation_data(row):
    return {"id": row.pk, "title": row.title, "topic": row.topic, "archived": row.archived,
            "forked_from": row.forked_from_id, "updated_at": row.updated_at}


def get_conversation(workspace, conversation_id):
    row = TutorConversation.objects.filter(workspace=workspace, pk=conversation_id).first()
    if row is None:
        raise Http404
    return row


def history(conversation, before=None, *, limit=40):
    rows = conversation.exchanges.order_by("-id")
    if before is not None:
        rows = rows.filter(id__lt=before)
    items = list(rows[:limit + 1])
    return {
        "conversation": conversation_data(conversation),
        "turns": [turn_data(item) for item in reversed(items[:limit])],
        "older_before": items[limit - 1].pk if len(items) > limit else None,
    }


def turn_data(row):
    state = row.state
    if state == TutorExchange.State.PENDING and row.lease_until <= timezone.now():
        state = TutorExchange.State.FAILED
    return {
        "id": row.pk, "request_id": row.request_id, "question": row.question,
        "skill": row.skill, "status": state, "response": row.response, "created_at": row.created_at,
        "attachment": {key: value for key, value in row.attachment.items() if key != "sha256"},
    }


@transaction.atomic
def fork(conversation, through):
    turns = list(conversation.exchanges.filter(id__lte=through, state=TutorExchange.State.COMPLETE).order_by("id"))
    if not turns or turns[-1].pk != through:
        raise Http404
    branch = TutorConversation.objects.create(
        workspace=conversation.workspace, title=(conversation.title[:95] + " · 分支"),
        topic=conversation.topic, forked_from=conversation,
    )
    copies = TutorExchange.objects.bulk_create([TutorExchange(
        conversation=branch, fingerprint=turn.fingerprint, skill=turn.skill, question=turn.question,
        attachment=turn.attachment, response=turn.response, state=turn.state,
    ) for turn in turns])
    for original, copy in zip(turns, copies):
        copy.created_at = original.created_at
    TutorExchange.objects.bulk_update(copies, ["created_at"])
    return branch


def send(conversation, *, question, skill, request_id, file=None, page=None, retry=False):
    request_id = UUID(str(request_id)) if request_id else uuid4()
    previous = conversation.exchanges.filter(request_id=request_id).first()
    if retry:
        if not previous:
            raise Http404
        attachment, question, skill = previous.attachment, previous.question, previous.skill
    elif previous and file is None and not question and previous.state == TutorExchange.State.COMPLETE:
        return turn_data(previous), False
    elif previous and file is not None:
        fingerprint = sha256()
        for chunk in file.chunks():
            fingerprint.update(chunk)
        expected_locator = f"第 {page} 页" if page and previous.attachment.get("engine") == "document" else previous.attachment.get("locator")
        if fingerprint.hexdigest() != previous.attachment.get("sha256") or expected_locator != previous.attachment.get("locator"):
            raise ValueError("这个请求编号已用于不同的附件。")
        attachment = previous.attachment
    else:
        attachment = read_attachment(file, page=page)
    command = re.match(r"^/([a-z]+)(?:\s+|$)", question)
    if command and command.group(1) in tutor_prompts.SKILLS:
        skill = command.group(1)
        question = question[command.end():].strip()
    if not question and attachment:
        question = "请根据附件中的内容分析并引导我。"
    if not question or skill not in tutor_prompts.SKILLS:
        raise ValueError("请输入问题或上传资料，并选择有效的教学模式。")
    turn, owner = _claim(conversation, request_id, question, skill, attachment)
    if not owner:
        return turn_data(turn), False
    lease = turn.lease_until
    try:
        response = _build_response(conversation, turn)
    except DomainError as exc:
        _finish(turn, lease, {"message": exc.message}, TutorExchange.State.FAILED)
        raise
    except Exception:
        _finish(turn, lease, {"message": "处理失败，可使用同一轮的重试按钮。"}, TutorExchange.State.FAILED)
        raise
    _finish(turn, lease, response, TutorExchange.State.COMPLETE)
    return turn_data(turn), True


@transaction.atomic
def _claim(conversation, request_id, question, skill, attachment):
    # Take a write lock before reads so SQLite can serialize concurrent local sends.
    TutorConversation.objects.filter(pk=conversation.pk).update(updated_at=F("updated_at"))
    parent = TutorConversation.objects.select_for_update().filter(
        pk=conversation.pk, workspace__status=CourseClassWorkspace.Status.ACTIVE,
    ).first()
    if parent is None:
        raise Http404
    if parent.archived:
        raise DomainError(code="CONVERSATION_ARCHIVED", module="m0", message="恢复这段对话后可以继续提问。")
    now = timezone.now()
    encoded = json.dumps([question, skill, attachment.get("sha256"), attachment.get("locator")], ensure_ascii=False)
    fingerprint = sha256(encoded.encode()).hexdigest()
    pending = parent.exchanges.filter(state=TutorExchange.State.PENDING)
    pending.filter(lease_until__lte=now).update(state=TutorExchange.State.FAILED, lease_until=None)
    row = parent.exchanges.filter(request_id=request_id).first()
    if row and row.fingerprint != fingerprint:
        raise ValueError("这个请求编号已用于不同的提问。")
    if row and row.state in {TutorExchange.State.PENDING, TutorExchange.State.COMPLETE}:
        return row, False
    if pending.exists():
        raise DomainError(code="CONVERSATION_BUSY", module="m0", message="上一轮正在回复，请稍等。")
    if row and parent.exchanges.filter(pk__gt=row.pk).exists():
        raise DomainError(code="TURN_SUPERSEDED", module="m0", message="这轮之后已有新对话。请复制问题重新发送。")
    lease = now + timedelta(minutes=2)
    if row:
        row.state, row.lease_until = TutorExchange.State.PENDING, lease
        row.save(update_fields=["state", "lease_until"])
    else:
        row = TutorExchange.objects.create(
            conversation=parent, request_id=request_id, question=question, skill=skill, attachment=attachment,
            fingerprint=fingerprint, state=TutorExchange.State.PENDING, lease_until=lease,
        )
    if parent.title == "新对话":
        parent.title = question.replace("\n", " ")[:40]
    parent.save(update_fields=["title", "updated_at"])
    return row, True


@transaction.atomic
def _finish(turn, lease, response, state):
    count = TutorExchange.objects.filter(pk=turn.pk, lease_until=lease, state=TutorExchange.State.PENDING).update(
        response=response, state=state, lease_until=None,
    )
    turn.refresh_from_db()
    if count:
        TutorConversation.objects.filter(pk=turn.conversation_id).update(updated_at=timezone.now())
        if state == TutorExchange.State.COMPLETE and turn.conversation.topic:
            from .tutor_plan import record_progress

            followup = turn.conversation.exchanges.filter(id__lt=turn.id, state=TutorExchange.State.COMPLETE).exists()
            record_progress(turn.conversation.workspace, turn.conversation.topic, followup=followup)


def _context(conversation, turn):
    completed = conversation.exchanges.filter(id__lt=turn.pk, state=TutorExchange.State.COMPLETE)
    recent = list(completed.order_by("-id")[:8])
    compact = []
    if recent:
        older = completed.filter(id__lt=recent[-1].pk)
        edges = {row.pk: row for row in [*older.order_by("id")[:4], *older.order_by("-id")[:12]]}
        for row in sorted(edges.values(), key=lambda item: item.pk):
            compact.append({"question": row.question[:180], "takeaway": row.response.get("summary", "")[:220]})
    history_data = [
        {"question": row.question[:950], "reply": row.response.get("reply", "")[:1050],
         "open_check": row.response.get("check", "")[:240]} for row in reversed(recent)
    ]
    return history_data, compact


def _terms(text):
    parts = set(re.findall(r"[a-z0-9]{2,}|[\u4e00-\u9fff]+", text.casefold()))
    terms = set()
    for part in parts:
        if re.search(r"[\u4e00-\u9fff]", part):
            terms.update(part[i:i + 2] for i in range(len(part) - 1))
        else:
            terms.add(part)
    return terms


def retrieve(workspace, query, attachment=None):
    criteria = _terms(query)
    if not workspace.active_release_id:
        records = ()
    else:
        records = ReleaseConceptSource.objects.filter(
            concept__release_id=workspace.active_release_id, source_version__status="active",
            source_version__source__status="active",
        ).select_related("concept", "source_version__source").order_by("pk")
    ranked = []
    for rec in records:
        source = rec.source_version.source
        score = len(criteria & _terms(rec.chunk_text[:4000])) + (
            6 if rec.concept.name and rec.concept.name.casefold() in query.casefold() else 0
        )
        if score:
            ranked.append((score, rec.pk, rec, source.display_name))
    ranked.sort(key=lambda item: (-item[0], item[1]))
    output = []
    if attachment:
        output.append({"id": "附件", "file_name": attachment["name"], "locator": attachment["locator"],
                       "quote": attachment["text"][:6500]})
    for _, pk, row, name in ranked[:4]:
        output.append({"id": str(pk), "file_name": name, "locator": row.locator, "quote": row.chunk_text[:900]})
    return output


def _build_response(conversation, turn):
    recent, compact = _context(conversation, turn)
    profile = PersonalStudyProfile.objects.get(workspace=conversation.workspace).questionnaire
    if conversation.topic:
        from .tutor_plan import key_for

        progress = TopicLearningProgress.objects.filter(
            workspace=conversation.workspace, topic_key=key_for(conversation.topic),
        ).values("status", "followups", "consecutive_wrong").first()
        if progress:
            profile = {**profile, "topic_progress": progress}
    # Use the latest complete round to resolve short follow-up references.
    query = " ".join([turn.question, conversation.topic, recent[-1]["question"] if recent else ""])
    sources = retrieve(conversation.workspace, query, turn.attachment)
    result = tutor_provider.generate(
        tutor_prompts.instructions(turn.skill) + "\n学生对画像的纠正仅作为本人反馈。除非有新证据，不把有争议的判断当成事实。",
        {"course": conversation.workspace.course_display_name, "topic": conversation.topic,
         "profile": profile, "question": turn.question, "recent_history": recent, "earlier_checkpoint": compact,
         "sources": sources, "portrait_feedback": learning_portrait.feedback(conversation.workspace)},
        name=f"tutor-{turn.skill}", version=tutor_prompts.VERSION,
        evidence_ids=[row["id"] for row in sources],
    )
    if result is None:
        result = _local_reply(turn, sources, recent, profile, conversation.topic)
        mode = "local"
    else:
        mode = "ai"
    if not isinstance(result.get("reply"), str) or not result["reply"].strip():
        raise DomainError(code="TUTOR_OUTPUT_INVALID", module="m7", message="模型回复格式有误，可以重试。")
    ids = result.get("citations")
    ids = [x for x in ids if isinstance(x, str)] if isinstance(ids, list) else []
    visual = result.get("visual")
    return {
        **{key: str(result.get(key, "") or "")[:limit] for key, limit in
           (("reply", 6000), ("hint", 1000), ("check", 800), ("summary", 1500))},
        "sources": [source for source in sources if source["id"] in ids],
        "cards": tutor_cards.normalize(result.get("cards")),
        "visual": visual if isinstance(visual, str) and visual in
        {"gradient", "function", "sort", "flow", "mindmap", "network"} else None,
        "mode": mode, "provider": result.get("_provider", "local"), "prompt_version": tutor_prompts.VERSION,
        "graph": _graph(result.get("graph")),
        "context": {"recent_turns": len(recent), "checkpoint_turns": len(compact)},
    }


def _graph(value):
    if not isinstance(value, dict) or not isinstance(value.get("nodes"), list):
        return None
    nodes = {}
    for row in value["nodes"][:10]:
        if not isinstance(row, dict):
            continue
        key, title = row.get("id"), row.get("title")
        if isinstance(key, str) and isinstance(title, str) and key.strip() and title.strip():
            nodes[key[:60]] = {"id": key[:60], "title": title.strip()[:120], "detail": str(row.get("detail") or "")[:400]}
    edges = []
    for row in value.get("edges", [])[:20] if isinstance(value.get("edges"), list) else ():
        if not isinstance(row, dict):
            continue
        start, end = row.get("from"), row.get("to")
        if isinstance(start, str) and isinstance(end, str) and start in nodes and end in nodes:
            edges.append({"from": start, "to": end, "label": str(row.get("label") or "")[:80]})
    return {"nodes": list(nodes.values()), "edges": edges} if nodes else None


def _local_reply(turn, sources, recent, profile, topic):
    matched = next(iter(sources), None)
    prologue = ("接着上一轮，我们先检查你刚刚的思路。\n" if recent else "")
    preference = profile.get("style")
    needs_support = profile.get("foundation") == "beginning" or (profile.get("topic_progress") or {}).get("status") == "doubt"
    prefix = "先做一个小步：找出这一题给定的量。" if preference == "analogy" or needs_support else "先确认定义和条件。"
    reply, hint, check = {
        "study": (prefix, "回到题目，找出已知条件与要求。", "如果现在只推进一步，你会先写哪条关系？"),
        "explain": ("先对照资料里的定义，再找一个适用场景。", "区分定义和例子。", "你能举一个不能使用这个概念的反例吗？"),
        "practice": ("用自己的话解释本知识点，并写一个会用到它的例子。", "先想必要条件。", "你的例子满足哪些条件？"),
        "homework": ("把作业按步骤对照题意，从第一步开始检查。", "先检查是否正确代入已知量。", "哪一行开始无法从上一行推出？"),
        "notes": ("先检查定义、例子和易错点是否各自有明确位置，再把互相依赖的结论按顺序排列。",
                  "用一句话写清每个结论在什么条件下成立。", "这份笔记中哪条结论缺少前置条件或反例？"),
    }[turn.skill]
    gradient = bool(re.search(r"梯度|学习率|gradient", topic + turn.question, re.I))
    visual = ("gradient" if gradient else "sort" if "排序" in topic + turn.question else
              "function" if re.search(r"函数|导数|曲线", topic + turn.question) else
              "mindmap" if sources and turn.skill in {"explain", "notes"} else "none")
    if gradient and turn.skill in {"study", "explain"}:
        if preference == "deduction" and not needs_support:
            reply = "对 f(x)=x²，f′(x)=2x。代入更新式得到 xₖ₊₁=(1−2η)xₖ。收敛取决于乘数绝对值是否小于 1。"
        else:
            reply = "想象你站在抛物线的右坡，坡度告诉你上坡的方向。梯度下降往反方向走，学习率决定一步迈多大。"
        if "减号" in turn.question or "反方向" in turn.question:
            hint = "在 x=2 时斜率为正。要走向原点，就应把这段位移从当前位置减去。"
        else:
            hint = "在图中把起点设为 2，先用 η=0.1 走一步，再提高学习率观察跨过原点时的变化。"
        check = "固定起点 x=2。对 f(x)=x²，若 η=0.1，第一步更新后 x 是多少？"
    elif visual == "sort" and turn.skill in {"study", "explain"}:
        reply = "冒泡排序每次比较相邻两项；左项更大才交换。一轮扫描会把当前最大项推到右端。"
        hint = "单步观察颜色标出的两个位置。"
        check = "如果相邻元素已经有序，这一步需要交换吗？"
    if matched:
        if turn.skill in {"study", "explain"}:
            reply += "\n可先核对「" + matched["file_name"] + "」里的这一段：" + matched["quote"][:330]
        else:
            reply += "\n已附上这轮可以核对的资料片段。"
    if turn.skill == "notes" and turn.attachment:
        note = turn.attachment["text"]
        observations = []
        if not re.search(r"(?m)^\s*#{1,6}\s|\b(?:第[一二三四五六七八九十]+章)", note):
            observations.append("目前没有明显的标题层级，可以按定义、推导、例题分段。")
        if not re.search(r"例如|例题|比如|应用|举例", note):
            observations.append("这段笔记里还没有明确的应用例子。")
        if not re.search(r"条件|当且仅当|适用|前提|假设", note):
            observations.append("建议给主要结论补上前提条件。")
        if observations:
            reply = "本地笔记检查。\n" + "\n".join(observations)
    if gradient and turn.skill == "homework":
        pair = re.search(r"(?:梯度|导数)\s*(?:=|为|是)\s*([-+\d.]+).*?(?:新位置|x1)\s*(?:=|为|是)\s*([-+\d.]+)",
                         turn.question + " " + turn.attachment.get("text", ""), re.I | re.S)
        if pair and ("x²" in turn.question or "x^2" in turn.question) and re.search(r"x[_ ]?0\s*=\s*2", turn.question):
            if _different(pair.group(1), 4):
                reply = "最早的错步在求导。你把 x=2 处的梯度写为 " + pair.group(1) + "。先对 x² 使用幂函数求导规则，再代入起点。"
            elif re.search(r"(?:学习率|η)\s*=\s*0\.1\b", turn.question) and _different(pair.group(2), 1.6):
                reply = "梯度正确，首个错步在更新位置。请把学习率与梯度相乘，再从初始位置减去。"
    cards, card_intro = tutor_cards.local_example(turn.question, gradient=gradient, practice=turn.skill == "practice")
    if card_intro:
        reply = card_intro
        if visual != "gradient" and any(card["type"] in ("viz", "flow") for card in cards):
            visual = "none"
    return {"reply": prologue + reply, "hint": hint, "check": check, "cards": cards,
            "summary": (f"复习{topic}。 " if topic else "") + hint,
            "citations": [matched["id"]] if matched else [], "visual": visual}



def _different(value, expected):
    try:
        return abs(float(value) - expected) > 1e-7
    except ValueError:
        return False
