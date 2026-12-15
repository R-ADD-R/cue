"""Start the local student backend without writing credentials to disk."""
import os
import runpy
from pathlib import Path
from getpass import getpass

if __name__ == "__main__":
    root = Path(__file__).resolve().parent
    os.chdir(root)
    temp = root / "runtime" / "tmp"
    temp.mkdir(parents=True, exist_ok=True)
    os.environ.update(TEMP=str(temp), TMP=str(temp))
    if not os.environ.get("DEEPSEEK_API_KEY"):
        key = getpass("DeepSeek API key (Enter for local mode): ").strip()
        if key:
            os.environ["DEEPSEEK_API_KEY"] = key
    runpy.run_path(str(root / "scripts" / "run_tutor_backend.py"), run_name="__main__")
