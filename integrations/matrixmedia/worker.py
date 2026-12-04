"""Run MatrixMedia's SAU commands with a separate data root for each account."""

import json
import sys
import types
from pathlib import Path

sys.dont_write_bytecode = True


def main():
    engine, state = (Path(value).resolve() for value in sys.argv[1:3])
    state.mkdir(parents=True, exist_ok=True, mode=0o700)
    if len(sys.argv) >= 5 and sys.argv[4] == "read-analytics":
        from analytics import collect

        print(json.dumps(collect(sys.argv[3], state), ensure_ascii=False))
        return 0
    if sys.argv[3:5] == ["bilibili", "analytics-login"]:
        from analytics import bilibili_login

        return bilibili_login(state)
    sys.path.insert(0, str(engine))

    config = types.ModuleType("conf")
    config.BASE_DIR = state
    config.XHS_SERVER = "http://127.0.0.1:11901"
    config.LOCAL_CHROME_PATH = ""
    config.LOCAL_CHROME_HEADLESS = True
    config.DEBUG_MODE = False
    config.YT_PROXY = None
    config.BROWSER_LAUNCH_ARGS = []
    sys.modules["conf"] = config

    from utils import base_social_media
    from patchright.sync_api import sync_playwright

    with sync_playwright() as browser_runtime:
        config.LOCAL_CHROME_PATH = browser_runtime.chromium.executable_path

    async def standard_context(context):
        return context

    base_social_media.set_init_script = standard_context

    from sau_cli import main as cli

    return cli(sys.argv[3:])


if __name__ == "__main__":
    raise SystemExit(main())
