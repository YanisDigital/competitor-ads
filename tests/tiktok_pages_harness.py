"""Runs the TikTok scrape.main() with a fake Playwright (no browser, no network) for --pages-of runs.

    python tiktok_pages_harness.py <scripts dir> <csv file> <block at (1-based, 0 = never)> -- <scrape.py arguments>

The fake page returns <csv file> as the collected ads. Prints one JSON line: the exit code, the searched queries,
how many records were put back into the page (an earlier run in the same folder) and whether keepOwnPages ran."""
import json
import sys
import types
from pathlib import Path

SCRIPTS, CSV_FILE, BLOCK_AT = sys.argv[1], sys.argv[2], int(sys.argv[3])
ARGS = sys.argv[sys.argv.index("--") + 1:]
sys.path.insert(0, SCRIPTS)
CSV_TEXT = Path(CSV_FILE).read_text(encoding="utf-8")
seen = {"queries": [], "loaded": 0, "keep": 0}


class FakePage:
    def __init__(self):
        self.keyboard = types.SimpleNamespace(press=self._noop)

    async def _noop(self, *a, **kw):
        pass

    async def add_init_script(self, script):
        pass

    async def goto(self, url, **kw):
        seen["url"] = url

    async def wait_for_load_state(self, *a, **kw):
        pass

    async def wait_for_timeout(self, ms):
        pass

    async def close(self):
        pass

    async def evaluate(self, expr, arg=None):
        if "sourceForCountry" in expr:
            return "library"
        if "langsForCountry" in expr:
            return ["pl"]
        if ".more(" in expr:
            return None
        if ".load(" in expr:
            seen["loaded"] = len(arg or {})
            return ""
        if "keepOwnPages" in expr:
            seen["keep"] += 1
            return 1
        if "collect(" in expr:
            return {"captured": 2, "total_says": 2, "total_unique": 2}
        if ".csv()" in expr:
            return CSV_TEXT
        raise RuntimeError("the fake page does not know: " + expr)


class FakeContext:
    async def add_init_script(self, script):
        pass

    async def new_page(self):
        return FakePage()


class FakeBrowser:
    async def new_page(self):
        return FakePage()

    async def new_context(self, **kw):
        return FakeContext()

    async def close(self):
        pass


class FakeChromium:
    async def launch(self, **kw):
        return FakeBrowser()


class FakeManager:
    async def __aenter__(self):
        return types.SimpleNamespace(chromium=FakeChromium())

    async def __aexit__(self, *exc):
        return False


api = types.ModuleType("playwright.async_api")
api.async_playwright = lambda: FakeManager()
sys.modules["playwright"] = types.ModuleType("playwright")
sys.modules["playwright.async_api"] = api

import scrape  # noqa: E402
import asyncio  # noqa: E402

_sleep = asyncio.sleep


async def _fast_sleep(seconds, *a, **kw):
    await _sleep(0)


scrape.asyncio.sleep = _fast_sleep


async def fake_detect_block(page):
    pass


async def fake_ensure_installed(page):
    pass


async def fake_search_library(page, query):
    seen["queries"].append(query)
    if len(seen["queries"]) == BLOCK_AT:
        raise scrape.BlockedError("TikTok showed a captcha / verification. Stopping: this tool never solves or bypasses captchas.")
    return {}


scrape.detect_block = fake_detect_block
scrape.ensure_installed = fake_ensure_installed
scrape.search_library = fake_search_library
sys.argv = ["scrape.py", *ARGS]
code = 0
try:
    scrape.main()
except SystemExit as e:
    code = e.code if isinstance(e.code, int) else 1
    if not isinstance(e.code, int):
        print(e.code, file=sys.stderr)
print(json.dumps({"code": code, **seen}))
