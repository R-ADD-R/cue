"""Student-owned profile settings and imported evidence."""

import uuid

from django.db import models


class PersonalStudyProfile(models.Model):
    workspace = models.OneToOneField("m0_platform_web.CourseClassWorkspace", on_delete=models.CASCADE)
    questionnaire = models.JSONField(default=dict)
    portrait_cache = models.JSONField(default=dict, blank=True)
    goal = models.CharField(max_length=300, blank=True, default="")
    notes = models.TextField(blank=True, default="")
    focus_topics = models.JSONField(default=list)
    updated_at = models.DateTimeField(auto_now=True)


class ImportedMistake(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey("m0_platform_web.CourseClassWorkspace", on_delete=models.CASCADE)
    topic = models.CharField(max_length=100, blank=True, default="")
    question = models.TextField()
    filename = models.CharField(max_length=255, blank=True, default="")
    location = models.CharField(max_length=512, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)



class ProfileRevision(models.Model):
    class State(models.TextChoices):
        UNDERSTOOD = "understood", "已理解"
        NEEDS_REVIEW = "needs_review", "还需复习"
        MISCLASSIFIED = "misclassified", "归类有误"

    workspace = models.ForeignKey("m0_platform_web.CourseClassWorkspace", on_delete=models.CASCADE)
    target_key = models.CharField(max_length=128)
    state = models.CharField(max_length=24, choices=State.choices)
    reason = models.CharField(max_length=500, blank=True, default="")
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=("workspace", "target_key"), name="m0_profile_revision_target_unique")
        ]


class MaterialOutline(models.Model):
    source_version = models.OneToOneField("m0_platform_web.CourseSourceVersion", on_delete=models.CASCADE)
    topics = models.JSONField()
    generation = models.JSONField(default=dict, blank=True)
