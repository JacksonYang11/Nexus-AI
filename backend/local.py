"""Launch a local-only demo with unique, ephemeral role credentials."""

import json
import os
import secrets
import sys
from pathlib import Path
import uvicorn


def load_model_settings(path=Path(__file__).with_name(".env")):
    """Load only local model settings. Explicit environment values take priority."""
    if not path.is_file():
        return
    allowed = {
        "DASHSCOPE_API_KEY",
        "DEEPSEEK_API_KEY",
        "DASHSCOPE_BASE_URL",
        "DEEPSEEK_BASE_URL",
        "NEXUS_PROVIDER",
        "NEXUS_REASONING_PROVIDER",
        "NEXUS_MODEL",
        "NEXUS_VISION_MODEL",
    }
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        key, _, value = line.partition("=")
        key, value = key.strip(), value.strip()
        if key in allowed and value:
            os.environ.setdefault(key, value)


def main():
    load_model_settings()
    if "NEXUS_ACCOUNTS" not in os.environ:
        if not sys.stdout.isatty():
            raise SystemExit("请在本机终端交互启动，或预先配置 NEXUS_ACCOUNTS")
        users = {
            name: [role, secrets.token_urlsafe(32)]
            for name, role in (("operator", "clerk"), ("reviewer", "manager"))
        }
        os.environ["NEXUS_ACCOUNTS"] = json.dumps(users)
        for name, (_, token) in users.items():
            print(name, "本次本机授权码", token)
    uvicorn.run("backend.api:app", host="127.0.0.1", port=18838, access_log=False)


if __name__ == "__main__":
    main()
