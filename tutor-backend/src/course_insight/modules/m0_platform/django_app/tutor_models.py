"""Persistent conversation and lesson state in the personal workspace."""

import uuid

from django.db import models
from django.db.models import Q


class TutorConversation(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey("m0_platform_web.CourseClassWorkspace", on_delete=models.CASCADE)
    title = models.CharField(max_length=100, default="新对话")
    archived = models.BooleanField(default=False)
    topic = models.CharField(max_length=100, blank=True, default="")
    forked_from = models.ForeignKey("self", null=True, on_delete=models.SET_NULL)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    class Meta:
        indexes = [models.Index(fields=["workspace", "archived", "-updated_at"])]


class TutorExchange(models.Model):
    class State(models.TextChoices):
        PENDING = "pending"
        COMPLETE = "complete"
        FAILED = "failed"

    conversation = models.ForeignKey(TutorConversation, related_name="exchanges", on_delete=models.CASCADE)
    request_id = models.UUIDField(default=uuid.uuid4, editable=False)
    fingerprint = models.CharField(max_length=64)
    skill = models.CharField(max_length=24)
    question = models.TextField()
    attachment = models.JSONField(default=dict)
    response = models.JSONField(default=dict)
    state = models.CharField(max_length=12, choices=State.choices)
    lease_until = models.DateTimeField(null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["conversation", "request_id"], name="m0_tutor_request_unique"),
            models.UniqueConstraint(fields=["conversation"], condition=Q(state="pending"), name="m0_tutor_pending_unique"),
        ]


class PersonalCoursePlan(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey("m0_platform_web.CourseClassWorkspace", on_delete=models.CASCADE)
    title = models.CharField(max_length=100)
    weeks = models.PositiveSmallIntegerField()
    chapters = models.JSONField()
    mode = models.CharField(max_length=12, default="local")
    state = models.CharField(max_length=12, default="draft")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["workspace", "state"], condition=Q(state__in=["draft", "active"]),
                name="m0_tutor_plan_current_unique",
            ),
        ]


class TopicLearningProgress(models.Model):
    workspace = models.ForeignKey("m0_platform_web.CourseClassWorkspace", on_delete=models.CASCADE)
    topic_key = models.CharField(max_length=64)
    topic = models.CharField(max_length=100)
    status = models.CharField(max_length=16, default="unseen")
    attempts = models.PositiveIntegerField(default=0)
    correct = models.PositiveIntegerField(default=0)
    followups = models.PositiveIntegerField(default=0)
    consecutive_wrong = models.PositiveIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["workspace", "topic_key"], name="m0_tutor_topic_progress_unique"),
        ]


class TopicPractice(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey("m0_platform_web.CourseClassWorkspace", on_delete=models.CASCADE)
    topic = models.CharField(max_length=100)
    questions = models.JSONField()
    result = models.JSONField(null=True)
    created_at = models.DateTimeField(auto_now_add=True)

