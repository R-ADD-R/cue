"""Read-only observations with student-authored revisions for guidance."""

from collections import Counter, defaultdict
from hashlib import sha256

from .self_study_models import ProfileRevision


def concepts_for(workspace, mastery, imported, practice=()):
    observations = [
        item for band in ("priority_support", "consolidating", "mastered", "unseen")
        for item in mastery[band]
    ]
    observations_per_name = Counter(item["name"] for item in observations)
    practiced = {row.topic: row for row in practice}
    by_name = {row["name"]: row for row in observations if observations_per_name[row["name"]] == 1}
    for name, row in practiced.items():
        observed = by_name.get(name)
        attempts = row.attempts + (observed["attempted_count"] if observed else 0)
        correct = row.correct + (observed["correct_count"] if observed else 0)
        ratio = min(0.9, correct / attempts)
        combined = {"concept_id": row.topic_key, "name": name, "mastery": ratio,
                    "band": "mastered" if ratio >= 0.8 else "consolidating" if ratio >= 0.4 else "priority_support",
                    "correct_count": correct, "attempted_count": attempts, "practice_attempts": row.attempts}
        if observed:
            observations[observations.index(observed)] = combined
        else:
            observations.append(combined)
            observations_per_name[name] += 1
    mistakes_by_name = defaultdict(list)
    for item in imported:
        mistakes_by_name[item["topic"]].append(item["id"])

    saved = {row.target_key: row for row in ProfileRevision.objects.filter(workspace=workspace)}
    cards = []
    for item in observations:
        name = item["name"]
        unique_name = observations_per_name[name] == 1
        mistakes = mistakes_by_name.pop(name, []) if unique_name else []
        cards.append(_card(
            key=_topic_key(name) if unique_name else "concept-" + item["concept_id"],
            name=name, system_state=item["band"],
            mastery=item["mastery"] if item["attempted_count"] else None, attempts=item["attempted_count"],
            correct=item["correct_count"], mistakes=mistakes, saved=saved, practice_attempts=item.get("practice_attempts", 0),
        ))
    for name, mistakes in mistakes_by_name.items():
        key = _topic_key(name)
        cards.append(_card(
            key=key, name=name or "未标知识点的错题", system_state="imported_mistakes",
            mastery=None, attempts=0, correct=0, mistakes=mistakes, saved=saved,
        ))
    return cards


def _topic_key(name):
    return "topic-" + sha256(name.encode()).hexdigest()


def revision_data(row):
    return {"state": row.state, "reason": row.reason, "updated_at": row.updated_at}


def _card(*, key, name, system_state, mastery, attempts, correct, mistakes, saved, practice_attempts=0):
    revision = saved.get(key)
    return {
        "key": key, "name": name, "system_state": system_state, "mastery": mastery,
        "attempted_count": attempts, "correct_count": correct, "mistake_ids": mistakes, "practice_attempts": practice_attempts,
        "revision": revision_data(revision) if revision else None,
    }


def guidance(cards, history, base):
    if not cards and not history:
        return {
            "kind": "build_profile", "title": "先了解当前水平", "topic": None,
            "reason": "做一组摸底题，或导入一道自己做错的题。",
            "steps": ["选择学习主题", "开始摸底，或收集自己做错的题", "检查生成的画像"],
            "action_url": base + "/baseline/",
        }

    chosen, state = _candidate(cards)
    if chosen is None:
        if not history:
            return {
                "kind": "baseline_after_revision", "title": "用一次摸底验证当前理解", "topic": None,
                "reason": "现有错题依据已经按你的修订处理。",
                "steps": ["选一份已读过的资料", "完成一组摸底题", "核对逐题反馈"],
                "action_url": base + "/baseline/",
            }
        return {
            "kind": "retake", "title": "做下一轮摸底", "topic": None,
            "reason": "用一次新的作答检查复习效果。",
            "steps": ["用自己的话复述关键概念", "做一组摸底题", "回看新出现的错题"],
            "action_url": base + "/baseline/",
        }

    topic = chosen["name"]
    if state == ProfileRevision.State.NEEDS_REVIEW:
        reason = "你在画像修订中将这一项标记为还需复习。"
    elif chosen["mistake_ids"]:
        reason = f"你有 {len(chosen['mistake_ids'])} 条相关错题。"
    else:
        reason = f"该知识点最近累计答对 {chosen['correct_count']} 题，共作答 {chosen['attempted_count']} 题。"
    return {
        "kind": "review_concept", "title": f"复习{topic}", "topic": topic, "reason": reason,
        "prompt": f"试着解释{topic}，并指出你最容易混淆的地方。",
        "steps": ["回看讲义原文", "找出错题里最早出错的一步", "用一道新题检查是否理解"],
        "action_url": base + "/files/", "target_key": chosen["key"],
    }


def _candidate(cards):
    priority = {"priority_support": 1, "imported_mistakes": 2, "consolidating": 3}
    ranked = []
    for card in cards:
        revision = card["revision"]
        state = revision["state"] if revision else None
        if state in (ProfileRevision.State.UNDERSTOOD, ProfileRevision.State.MISCLASSIFIED):
            continue
        rank = 0 if state == ProfileRevision.State.NEEDS_REVIEW else priority.get(card["system_state"])
        if rank is not None:
            ranked.append((rank, card["key"], card, state))
    if not ranked:
        return None, None
    _, _, card, state = min(ranked)
    return card, state

