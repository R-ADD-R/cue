"""Install a small synthetic college course for local frontend integration."""

from hashlib import sha256
from pathlib import Path
import uuid

from django.conf import settings
from django.utils import timezone

from course_insight.modules.m0_platform.django_app.models import (
    CourseKnowledgeRelease,
    CourseSource, CourseSourceVersion, KnowledgeIngestionJob, ReleaseConcept,
    ReleaseConceptSource, ReleaseQuestion, ReleaseQuestionConceptLink,
)

TOPICS = (
    ("training-validation", "数据划分", "训练集用于拟合参数，验证集用于选择设置，测试集用于最终的独立评估。"),
    ("overfitting", "过拟合", "模型对训练数据表现很好，却在未见数据上表现差，可能是过拟合。"),
    ("classification-metrics", "分类评估", "精确率关注预测为正的样本中有多少真实为正。召回率关注真实为正的样本中有多少被检出。"),
)
QUESTIONS = (
    (0, "用哪个数据集选择超参数？", "验证集", "测试集", "训练集"),
    (0, "拟合模型参数用哪个数据集？", "训练集", "验证集", "测试集"),
    (0, "模型选择结束后哪个集合用于独立评估？", "测试集", "训练集", "验证集"),
    (1, "训练表现很好，新数据表现差，最该排查什么？", "过拟合", "标签完全正确", "训练集太容易加载"),
    (1, "哪个动作有助于发现泛化问题？", "查看验证集表现", "只报告训练误差", "忽略新数据"),
    (1, "训练损失下降且验证损失上升，可能发生了什么？", "过拟合", "数据文件损坏已确认", "测试准确率必然提高"),
    (2, "预测为正的样本中真实为正的比例叫什么？", "精确率", "召回率", "训练轮数"),
    (2, "真实为正的样本中被检出的比例叫什么？", "召回率", "学习率", "精确率"),
    (2, "特别在意漏检时应重点看哪个指标？", "召回率", "权重总数", "预测次数"),
)


def _version(workspace, user, name, kind, body):
    content = body.encode("utf-8")
    source = CourseSource.objects.create(
        course_id=workspace.course_id, class_id=workspace.class_id, display_name=name, source_type=kind,
        status="active", created_by=user,
    )
    storage_key = f"{source.pk.hex}/{uuid.uuid4()}"
    path = Path(settings.COURSE_INSIGHT_KNOWLEDGE_STORAGE_DIR) / storage_key
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(content)
    return CourseSourceVersion.objects.create(
        source=source, version_number=1, storage_key=storage_key, sha256=sha256(content).hexdigest(),
        media_type="text/plain", size_bytes=len(content), status="active",
    )


def publish_demo(workspace, user):
    text_version = _version(workspace, user, "机器学习入门讲义.txt", "knowledge", "\n\n".join(row[2] for row in TOPICS))
    question_version = _version(workspace, user, "联调练习题库.txt", "question", "\n".join(row[1] for row in QUESTIONS))
    job = KnowledgeIngestionJob.objects.create(
        course_id=workspace.course_id, class_id=workspace.class_id, requested_by=user, status="succeeded", progress=100,
        change_set_checksum=sha256(b"tutor-demo-job-v1").hexdigest(),
    )
    release = CourseKnowledgeRelease.objects.create(
        course_id=workspace.course_id, class_id=workspace.class_id, version_number=1, status="active", job=job,
        content_checksum=sha256(b"tutor-demo-release-v1").hexdigest(), activated_at=timezone.now(),
    )
    concepts = []
    for index, (concept_id, name, text) in enumerate(TOPICS, 1):
        concept = ReleaseConcept.objects.create(release=release, concept_id=concept_id, name=name, description=text)
        reference = ReleaseConceptSource.objects.create(
            concept=concept, source_version=text_version, chunk_id=f"tutor-note-{index}", locator=f"paragraph:{index}",
            span_start=0, span_end=len(text), relation_type="definition", chunk_text=text,
        )
        concepts.append((concept, reference))
    for ordinal, (index, stem, correct, alternative, distractor) in enumerate(QUESTIONS, 1):
        answers = [correct, alternative, distractor]
        shifted = answers[ordinal % 3:] + answers[:ordinal % 3]
        options = dict(zip("ABC", shifted))
        concept, reference = concepts[index]
        question = ReleaseQuestion.objects.create(
            release=release, question_id=f"tutor-demo-q{ordinal}", source_version=question_version,
            question_type="choice", ordinal=ordinal, locator=f"lines:{ordinal}-{ordinal}", stem=stem,
            payload={"options": options, "accepted_answers": [next(k for k, v in options.items() if v == correct)],
                     "explanation": concept.description},
        )
        ReleaseQuestionConceptLink.objects.create(
            question=question, concept=concept, confidence=1, status="usable", evidence=[{"source_ref_id": reference.pk}],
        )
    workspace.active_release = release
    workspace.content_revision = 1
    workspace.save(update_fields=["active_release", "content_revision"])
