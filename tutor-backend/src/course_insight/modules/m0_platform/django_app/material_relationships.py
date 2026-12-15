"""Course-level material links with evidence from the active release."""

from collections import defaultdict
from itertools import combinations
from pathlib import PurePath
import re

from .models import CourseSource, CourseSourceVersion, ReleaseConceptSource
from .self_study_models import MaterialOutline


_TOKEN = re.compile(r"[a-z0-9]+|[\u3400-\u9fff]", re.IGNORECASE)
_CHINESE = re.compile(r"[\u3400-\u9fff]")
_FILE_PREFIX = re.compile(r"^(?:lecture|lec|chapter|week|part|unit|第)\s*[\d一二三四五六七八九十]+[\s.\-章节讲]*", re.I)
_GENERIC = frozenset({
    "agenda", "answer", "answers", "appendix", "author", "chapter", "contents", "course",
    "demo", "exercise", "exercises", "example", "examples", "homework", "introduction", "lecture", "lesson",
    "notes", "objectives", "outline", "overview", "part", "practice", "problem", "problems", "quiz", "questions",
    "recap", "review", "slide", "slides", "summary", "table", "thank", "thanks", "title", "unit", "week",
    "结果", "练习", "习题", "习题解答", "答案", "示例", "例如", "例题", "简介", "概述", "目录",
    "小结", "总结", "引言", "复习", "本章复习", "参考文献", "课后习题", "课堂练习",
})


def _tokens(text):
    return tuple(match.group().casefold() for match in _TOKEN.finditer(text))


def _term(label, course_term):
    label = label.strip().lstrip("#").strip()
    label = re.sub(r"^\d+(?:\.\d+)*[\s.、-]+", "", label).strip()
    words = _tokens(label)
    if (
        not words or words == course_term or len(label) > 70 or len(words) > 32
        or label.endswith(("?", "？", "。", "!", "！", ".")) or label.casefold() in _GENERIC
    ):
        return None
    if _CHINESE.search(label):
        if len(words) < 2 or re.fullmatch(r"(?:第[一二三四五六七八九十百\d]+[章节]|(?:练习|习题|例题|示例)[一二三四五六七八九十\d]+)", label):
            return None
    elif all(word in _GENERIC or word.isdigit() for word in words) or (len(words) == 1 and len(words[0]) < 7):
        return None
    return words, label


def _evidence(source, locator, text, start=0):
    left = max(0, start - 55)
    excerpt = " ".join(text[left:left + 270].split())
    if left:
        excerpt = "…" + excerpt
    if left + 270 < len(text):
        excerpt += "…"
    return {"material_id": source, "locator": locator, "quote": excerpt}


def material_relationships(workspace):
    if not workspace.active_release_id:
        return {"nodes": [], "links": []}

    references = ReleaseConceptSource.objects.filter(
        concept__release_id=workspace.active_release_id,
        concept__release__status="active",
        source_version__status=CourseSourceVersion.Status.ACTIVE,
        source_version__source__status=CourseSource.Status.ACTIVE,
        source_version__source__source_type=CourseSource.SourceType.KNOWLEDGE,
        source_version__source__course_id=workspace.course_id,
        source_version__source__class_id=workspace.class_id,
    ).order_by("pk")
    course_term = _tokens(workspace.course_display_name)
    names = {}
    versions = {}
    labels = {}
    named = defaultdict(dict)

    def add(label, source, locator, text):
        term = _term(label, course_term)
        if term:
            key, name = term
            labels.setdefault(key, name)
            hit = _evidence(source, locator, text)
            current = named[key].get(source)
            if current is None or (not current["locator"] and locator):
                named[key][source] = hit

    for source_id, filename, version, locator, text, concept, relation in references.values_list(
        "source_version__source_id", "source_version__source__display_name", "source_version_id",
        "locator", "chunk_text", "concept__name", "relation_type",
    ).iterator(chunk_size=256):
        source = str(source_id)
        if source not in names:
            names[source] = filename
            stem = re.sub(r"[_-]+", " ", PurePath(filename).stem)
            add(_FILE_PREFIX.sub("", stem).strip(), source, "", filename)
        versions[version] = source
        if relation == "definition" or not concept.startswith(filename + " · "):
            add(concept, source, locator, text)
        head = text.partition("\n")[0]
        definition = re.match(r"^(.{2,42}?)[：:](?![/\d])", head)
        add(definition[1] if definition else head, source, locator, text)

    if len(names) < 2:
        return {"nodes": _nodes(names), "links": []}

    for version, topics in MaterialOutline.objects.filter(source_version_id__in=versions).values_list(
        "source_version_id", "topics",
    ).iterator(chunk_size=128):
        source = versions[version]
        for topic in topics:
            if topic["sources"]:
                citation = topic["sources"][0]
                add(topic["title"], source, citation["locator"], citation["quote"])

    # Search only for course-specific terms already named in a file. Generic headings
    # never become graph links, and every match preserves its original excerpt.
    lengths = defaultdict(set)
    for key in named:
        lengths[key[0]].add(len(key))

    mentions = defaultdict(dict)
    for source_id, locator, text in references.values_list(
        "source_version__source_id", "locator", "chunk_text",
    ).iterator(chunk_size=256):
        source = str(source_id)
        matches = list(_TOKEN.finditer(text))
        words = [match.group().casefold() for match in matches]
        for index, word in enumerate(words):
            for length in lengths.get(word, ()):
                key = tuple(words[index:index + length])
                if key in named and source not in mentions[key]:
                    mentions[key][source] = _evidence(source, locator, text, matches[index].start())

    pairs = defaultdict(list)
    for key, origins in sorted(named.items(), key=lambda row: (-len(row[0]), row[0])):
        hits = {**mentions[key], **origins}
        for source in hits.keys() & mentions[key].keys():
            if not hits[source]["locator"]:
                hits[source] = mentions[key][source]
        for left, right in combinations(sorted(hits), 2):
            if left not in origins and right not in origins:
                continue
            reasons = pairs[left, right]
            if len(reasons) < 3:
                reasons.append({"term": labels[key], "from": hits[left], "to": hits[right]})

    links = [
        {"source": left, "target": right, "evidence": evidence}
        for (left, right), evidence in sorted(pairs.items())
    ]
    return {"nodes": _nodes(names), "links": links}


def _nodes(names):
    return [{"id": key, "name": value} for key, value in sorted(names.items(), key=lambda row: (row[1].casefold(), row[0]))]
