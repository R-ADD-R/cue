"""Prepare the local integration database and start the original Django service."""

import argparse
import os
from pathlib import Path
import subprocess
import sys


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8010)
    parser.add_argument("--frontend-port", type=int, default=3200)
    parser.add_argument("--prepare-only", action="store_true")
    args = parser.parse_args()
    if not all(1 <= port <= 65535 for port in (args.port, args.frontend_port)):
        parser.error("Ports must be between 1 and 65535.")
    root = Path(__file__).resolve().parents[1]
    sys.path.insert(0, str(root / "src"))
    from course_insight.web_project.settings import DATABASES, PLATFORM_SETTINGS

    if PLATFORM_SETTINGS.environment != "development" or DATABASES["default"]["ENGINE"] != "django.db.backends.sqlite3":
        parser.error("This entry point requires development mode with a local SQLite database.")
    Path(DATABASES["default"]["NAME"]).parent.mkdir(parents=True, exist_ok=True)
    env = dict(os.environ, TUTOR_SELF_STUDY="1")
    origins = [*PLATFORM_SETTINGS.web.csrf_trusted_origins,
               f"http://127.0.0.1:{args.frontend_port}", f"http://localhost:{args.frontend_port}"]
    env["DJANGO_CSRF_TRUSTED_ORIGINS"] = ",".join(dict.fromkeys(origins))
    env["PYTHONPATH"] = str(root / "src") + (os.pathsep + env["PYTHONPATH"] if env.get("PYTHONPATH") else "")
    manage = [sys.executable, str(root / "manage.py")]
    subprocess.run([*manage, "migrate", "--noinput"], env=env, cwd=root, check=True)
    if not args.prepare_only:
        subprocess.run([*manage, "runserver", f"127.0.0.1:{args.port}", "--noreload"], env=env, cwd=root, check=True)


if __name__ == "__main__":
    main()
