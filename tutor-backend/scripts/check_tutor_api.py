"""Verify the standalone student journey using real HTTP requests."""

import argparse
from http.cookiejar import CookieJar
import json
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import HTTPCookieProcessor, Request, build_opener
from uuid import uuid4


def clean_example(value):
    if isinstance(value, dict):
        return {key: "<本次会话签发的令牌>" if key in {"flow_token", "csrf_token", "qa_token"} and val
                else clean_example(val) for key, val in value.items()}
    if isinstance(value, list):
        return [clean_example(entry) for entry in value]
    if isinstance(value, str) and "?flow=" in value:
        return value.split("?flow=", 1)[0] + "?flow=<本次流程令牌>"
    return value


class Client:
    def __init__(self, origin):
        self.origin = origin
        self.opener = build_opener(HTTPCookieProcessor(CookieJar()))
        self.csrf = ""
        self.csrf = self.request("/api/v1/session/")["csrf_token"]

    def request(self, path, data=None, *, method=None, status=200, upload=None, raw=False):
        headers = {"Accept": "application/json"}
        body = None
        if method not in (None, "GET") or data is not None or upload:
            headers.update({"X-CSRFToken": self.csrf, "Origin": self.origin})
        if upload:
            boundary = uuid4().hex
            headers["Content-Type"] = f"multipart/form-data; boundary={boundary}"
            parts = []
            for key, value in (data or {}).items():
                parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode())
            filename, content = upload[:2]
            mime = upload[2] if len(upload) > 2 else "text/plain"
            content = content.encode() if isinstance(content, str) else content
            parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{filename}"\r\n'
                         f'Content-Type: {mime}\r\n\r\n'.encode() + content + f'\r\n--{boundary}--\r\n'.encode())
            body = b"".join(parts)
        elif data is not None:
            headers["Content-Type"] = "application/json"
            body = json.dumps(data).encode()
        try:
            response = self.opener.open(Request(self.origin + path, data=body, headers=headers, method=method), timeout=40)
        except HTTPError as error:
            response = error
        with response:
            content = response.read().decode("utf-8")
            assert response.status == status, (path.split("?")[0], response.status, content[:800])
            return content if raw else json.loads(content)


def baseline(client, base):
    start = client.request(base + "/baseline/")
    assert start["ready"], start
    created = client.request(base + "/baseline/", {"flow_token": start["flow_token"]})
    paper = client.request(created["next"])
    items = [item for section in paper["paper"]["sections"] for item in section["items"]]
    assert items and all(item["options"] and "answer" not in item for item in items)
    answers = {item["field_name"]: item["options"][0]["value"] for item in items}
    submitted = client.request(paper["submit_url"], {"flow_token": paper["flow_token"], **answers})
    result = client.request(submitted["next"])
    assert result["status"] == "complete" and result["result"]["total_score"] is not None, result
    feedback = client.request(result["feedback_url"])
    assert feedback["status"] == "complete" and len(feedback["questions"]) == len(items)
    return {"start": start, "paper": paper, "result": result, "feedback": feedback}


def outline_workflow(client, other_browser, space):
    base = space["base_url"]
    intake = client.request(base + "/intake/")
    assert not intake["ready"]
    profile = {"grade": "大一", "major": "人工智能", "style": "analogy", "foundation": "beginning",
               "focus_minutes": 18, "daily_minutes": 40, "pace": "slow", "goal": "会推导梯度更新"}
    assert client.request(base + "/intake/", profile)["questionnaire"]["goal"] == profile["goal"]
    assert client.request(space["profile_url"])["questionnaire"]["goal"] == profile["goal"]
    syllabus = "第一章 优化方法\n梯度下降\n学习率\n第二章 模型验证\n验证集"
    plan = client.request(base + "/plan/", {"syllabus": syllabus, "weeks": 3})
    draft = plan["draft"]
    assert plan["active"] is None and draft["weeks"] == 3 and len(draft["chapters"]) >= 2
    active = client.request(base + "/plan/", {"action": "confirm", "plan_id": draft["id"]})["active"]
    assert active["id"] == draft["id"]
    course_text = "梯度下降：沿导数的反方向更新参数。学习率决定每一步走多远。"
    client.request(base + "/files/", status=201, upload=("optimization.txt", course_text))
    catalog = client.request(base + "/conversations/")
    assert {row["id"] for row in catalog["skills"]} == {"study", "explain", "practice", "homework", "notes"}
    conversation = client.request(base + "/conversations/", {"topic": "梯度下降"}, status=201)
    conversation_url = base + "/conversations/" + conversation["id"] + "/"
    turns_url = conversation_url + "turns/"
    opening = {"question": "我不懂梯度下降，学习率是什么？", "skill": "study", "request_id": str(uuid4())}
    first = client.request(turns_url, opening, status=201)
    assert first["status"] == "complete" and first["response"]["check"]
    assert first["response"]["sources"] and first["response"]["prompt_version"]
    assert client.request(turns_url, opening)["id"] == first["id"]
    client.request(turns_url, opening | {"question": "同编号的不同问题"}, status=400)
    follow = client.request(turns_url, {"question": "第一步为什么这样做？", "skill": "study"}, status=201)
    assert follow["response"]["context"]["recent_turns"] == 1
    got = client.request(conversation_url)
    assert [row["id"] for row in got["turns"]] == [first["id"], follow["id"]]
    assert [row["id"] for row in client.request(conversation_url + "?before=" + str(follow["id"]))["turns"]] == [first["id"]]

    branch = client.request(conversation_url + "fork/", {"through": first["id"]}, status=201)
    assert branch["forked_from"] == conversation["id"]
    assert len(client.request(base + "/conversations/" + branch["id"] + "/")["turns"]) == 1
    client.request(conversation_url, {"title": "梯度与步长"}, method="PATCH")
    client.request(conversation_url, {"archived": True}, method="PATCH")
    assert client.request(base + "/conversations/?archived=1")["items"][0]["title"] == "梯度与步长"
    client.request(turns_url, {"question": "再问一轮"}, status=400)
    client.request(conversation_url, {"archived": False}, method="PATCH")
    other_browser.request(conversation_url, status=403)
    note = client.request(conversation_url + "notes/", {"turn_id": first["id"]}, status=201)
    assert any(item["id"] == note["id"] for item in client.request(base + "/files/")["files"])
    mistake = client.request(turns_url, {"skill": "homework", "question":
        "f(x)=x^2, x0=2，学习率=0.1。我的梯度=2；新位置=1.8。"}, status=201)
    if mistake["response"]["mode"] == "local":
        assert "最早的错步在求导" in mistake["response"]["reply"]
    notes = client.request(turns_url, {"skill": "notes", "question": "帮我检查这份笔记。"}, status=201,
                           upload=("self-notes.md", "# 更新规则\n先求方向，再看步长。"))
    assert notes["attachment"]["name"] == "self-notes.md" and notes["response"]["hint"]

    practice = client.request(base + "/practice/", {"topic": "梯度下降"}, status=201)
    assert all("answer" not in row for row in practice["questions"])
    answers = [min(1, len(row["options"]) - 1) if row["options"] else 99 for row in practice["questions"]]
    report = client.request(base + "/practice/" + practice["id"] + "/submit/", {"answers": answers})
    assert report["total"] == len(answers)
    assert client.request(base + "/practice/" + practice["id"] + "/submit/", {"answers": answers}) == report
    changed = client.request(base + "/plan/")["active"]
    gradient = next(topic for chapter in changed["chapters"] for topic in chapter["topics"] if topic["name"] == "梯度下降")
    assert gradient["attempts"] == len(answers) and gradient["status"] != "unseen"
    if report["correct"] == 0:
        assert gradient["pace"] == "slow"
    assert "practice" in client.request(space["profile_url"])["evidence_types"]
    print("PASS: onboarding, confirmed plan, durable history, prompt profiles, archive, fork, notes, homework and practice feedback.")
    return {"plan": changed, "transcript": client.request(conversation_url), "practice_feedback": report}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8010)
    parser.add_argument("--examples", type=Path)
    args = parser.parse_args()
    origin = f"http://127.0.0.1:{args.port}"
    client = Client(origin)
    client.request("/accounts/login/", status=404, raw=True)
    client.request("/api/v1/accounts/login/", status=404, raw=True)
    assert not client.request("/api/v1/student/")["workspaces"]
    demo = client.request("/api/v1/student/", {"use_demo": True}, status=201)
    demo_base = demo["base_url"]
    assert client.request(demo["profile_url"])["next_step"]["kind"] == "build_profile"
    demo_result = baseline(client, demo_base)
    demo_portrait = client.request(demo["profile_url"])
    assert demo_portrait["evidence_types"] == ["baseline"]
    assert demo_portrait["next_step"]["kind"] in {"review_concept", "retake"}

    created = client.request("/api/v1/student/", {"name": "思想实验示例"}, status=201)
    base = created["base_url"]
    profile_url = created["profile_url"]
    assert not client.request(profile_url)["ready"]
    start = client.request(created["baseline_url"])
    assert not start["ready"]
    client.request(created["baseline_url"], {"flow_token": start["flow_token"]}, status=409)
    client.request(profile_url, {"mastery": 1}, method="PATCH", status=405, raw=True)
    page = client.request("/study/", raw=True)
    assert "修订学习档案" in page and "资料梳理" in page and 'data-view="intake"' not in page
    client.request("/static/course_insight/self_study.js", raw=True)
    noted = client.request(base + "/mistakes/", {"topic": "训练集", "question": "我混淆了训练和测试数据。"}, status=201)
    imported = client.request(base + "/mistakes/", {"topic": "训练集"}, status=201, upload=(
        "mistakes.txt", "将验证集错误地用于最终评估。",
    ))
    first_portrait = client.request(profile_url)
    assert first_portrait["ready"] and first_portrait["evidence_types"] == ["imported_mistakes"], first_portrait
    assert not first_portrait["mastery"]["ready"] and first_portrait["mistake_topics"][0]["count"] == 2
    card = first_portrait["concept_cards"][0]
    assert card["mastery"] is None and card["system_state"] == "imported_mistakes"
    revision_url = first_portrait["revision_url"]
    client.request(revision_url, {"target_key": card["key"], "state": "understood",
                                  "reason": "已能解释区别"})
    revised = client.request(profile_url)
    assert revised["concept_cards"][0]["revision"]["state"] == "understood"
    assert revised["next_step"]["kind"] == "baseline_after_revision"
    assert revised["mastery"] == first_portrait["mastery"]
    client.request(revision_url, {"target_key": "unobserved", "state": "needs_review"}, status=404)
    client.request(revision_url, {"target_key": card["key"], "state": "needs_review", "mastery": 1}, status=400)
    note_url = base + "/mistakes/" + str(noted["imported"][0]["id"]) + "/"

    notes = ("训练集：用于拟合模型的内部参数。\n\n"
             "验证集：用于比较模型和确定超参数。\n\n"
             "测试集：用于在模型选择结束后独立评价表现。")
    file = client.request(base + "/files/", status=201, upload=("notes.txt", notes))
    assert client.request(file["download_url"], raw=True) == notes
    assert client.request(base + "/files/")["files"][0]["id"] == file["id"]
    assert client.request(base + "/files/", upload=("same.txt", notes))["id"] == file["id"]
    outline = client.request(file["outline_url"])
    assert outline["mode"] == "local" and len(outline["topics"]) == 3
    assert "验证集" in outline["topics"][1]["sources"][0]["quote"]
    if not outline["can_generate"]:
        blocked = client.request(file["outline_url"], {}, status=400)
        assert blocked["error"] == "OUTLINE_PROVIDER_MISSING"
    first = baseline(client, base)
    second = baseline(client, base)
    assert first["paper"]["paper"]["paper_id"] != second["paper"]["paper"]["paper_id"]
    combined = client.request(profile_url)
    assert combined["evidence_types"] == ["baseline", "imported_mistakes"] and combined["mastery"]["ready"], combined
    assert len(combined["history"]) == 2
    after_retake = next(row for row in combined["concept_cards"] if row["key"] == card["key"])
    assert after_retake["revision"]["state"] == "understood" and after_retake["attempted_count"] > 0
    client.request(revision_url, {"target_key": card["key"]}, method="DELETE")
    assert next(row for row in client.request(profile_url)["concept_cards"]
                if row["key"] == card["key"])["revision"] is None
    client.request(note_url, {"topic": "数据划分"}, method="PATCH")
    assert len(client.request(profile_url)["mistake_topics"]) == 2
    client.request(note_url, method="DELETE")
    final = client.request(profile_url)
    assert final["mistake_topics"] == [{"topic": "训练集", "count": 1}]
    assert len(final["history"]) == 2

    other_browser = Client(origin)
    assert not other_browser.request("/api/v1/student/")["workspaces"]
    other_browser.request(profile_url, status=403)
    other_browser.request(file["download_url"], status=403)
    other_browser.request(revision_url, {"target_key": card["key"], "state": "needs_review"}, status=403)
    other_browser.request(file["outline_url"], status=403)
    qa = client.request(base + "/qa/")
    if not qa["available"]:
        unavailable = client.request(base + "/qa/", {"question": "验证集有什么用？"})
        assert unavailable["answer"] is None and unavailable["message"]
    outline_examples = outline_workflow(client, other_browser, created)
    if args.examples:
        args.examples.parent.mkdir(parents=True, exist_ok=True)
        starter = {"workspace": demo, "demo_baseline": demo_result, "own_workspace": created,
                   "first_portrait_from_mistakes": first_portrait, "uploaded_mistake": imported,
                   "uploaded_material": file, "material_outline": outline, "revised_portrait": revised,
                   "portrait_after_retake": final, "qa": qa, "outline_workflow": outline_examples}
        args.examples.write_text(json.dumps(clean_example(starter), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("PASS: no login, private browser workspace, baseline-first and mistake-first portraits, "
          "material outline, repeat baselines, scoped revisions and withdrawal, mistake edits, isolation, QA status.")


if __name__ == "__main__":
    main()

