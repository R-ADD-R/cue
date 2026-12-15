"""Standalone routes for the local student app."""

from django.http import Http404
from django.urls import include, path
from django.views.generic import TemplateView

from course_insight.modules.m0_platform.django_app.urls import urlpatterns as upstream_routes
from course_insight.modules.m0_platform.django_app.views.health import live


def reserved_student_path(request, **kwargs):
    raise Http404


urlpatterns = [
    path("study/", TemplateView.as_view(template_name="course_insight/self_study.html"), name="self-study-dashboard"),
    path("health/live/", live, name="health-live"),
    path("api/v1/", include("course_insight.modules.m0_platform.django_app.student_api")),
    # Original assessment views use these route names to construct relative URLs.
    *[path(str(route.pattern), reserved_student_path, name=route.name)
      for route in upstream_routes if route.name.startswith("student-")],
]

