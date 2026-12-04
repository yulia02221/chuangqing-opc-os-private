"""Collect public evidence using TrendRadar's native parsers, filters and SQLite storage.

Run from the installed TrendRadar root using its Python environment. Only local OPC
endpoints receive the collector token. DeepSeek, AI rewriting and notifications are
never called by this worker. Existing TrendRadar crawler configuration is untouched.
"""
import argparse
import contextlib
import ctypes
import hashlib
import os
from pathlib import Path
import sys
import time
from urllib.parse import urlsplit

# Launchers may invoke a shared Python interpreter with the upstream site-packages.
sys.path.insert(0, str(Path.cwd()))
import requests
from trendradar.crawler.rss.fetcher import RSSFeedConfig, RSSFetcher
from trendradar.crawler.search.base import BaseSearchProvider, SearchTopicConfig
from trendradar.crawler.search.fetcher import WebSearchFetcher
from trendradar.crawler.search.providers import register_provider
from trendradar.storage.base import SearchItem
from trendradar.storage.manager import StorageManager

FEEDS = {
    "shiyan-visual": "十堰融媒 · 影像征集",
    "shiyan-culture": "十堰融媒 · 文旅动态",
    "huat-campus": "湖北汽车工业学院 · 校园聚焦",
    "hbut-procurement": "湖北工业大学 · 影像服务采购",
    "fotobang-hubei": "中国摄影报征稿平台 · 湖北",
    "wudang-tourism": "武当山文旅集团 · 公开征集",
}
DEFAULT_TOPICS = ["摄影", "短视频征集", "校园活动", "文旅", "创意视频", "宣传片采购"]


class TokenChanged(Exception):
    pass


class Busy(Exception):
    pass


def local_base(raw):
    value = urlsplit(raw)
    if value.scheme != "http" or value.hostname not in ("127.0.0.1", "::1") or value.username or value.password or value.path not in ("", "/") or value.query or value.fragment:
        raise ValueError("collector base must be an explicit loopback HTTP origin")
    return raw.rstrip("/")


@contextlib.contextmanager
def collector_lock(directory):
    directory.mkdir(parents=True, exist_ok=True)
    with (directory / ".opc-opportunity.lock").open("a+b") as handle:
        if not handle.tell():
            handle.write(b"0")
            handle.flush()
        handle.seek(0)
        try:
            if os.name == "nt":
                import msvcrt
                msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as exc:
            raise Busy() from exc
        yield  # Closing the descriptor releases the OS lock, including on failure.


def owner_probe(pid):
    if not pid:
        return lambda: True
    if os.name == "nt":
        from ctypes import wintypes
        kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
        kernel.OpenProcess.restype = wintypes.HANDLE
        kernel.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
        kernel.WaitForSingleObject.restype = wintypes.DWORD
        handle = kernel.OpenProcess(0x00100000, False, pid)
        return lambda: bool(handle) and kernel.WaitForSingleObject(handle, 0) == 258
    def alive():
        try:
            os.kill(pid, 0)
            return True
        except ProcessLookupError:
            return False
    return alive


def local_session(token):
    session = requests.Session()
    session.trust_env = False
    session.max_redirects = 0
    session.headers.update({"X-OPC-Collector": token})
    return session


def get_json(session, url, *, timeout=15, **kwargs):
    response = session.get(url, timeout=timeout, allow_redirects=False, **kwargs)
    if response.status_code in (401, 403, 404):
        raise TokenChanged()
    if not 200 <= response.status_code < 300:
        raise RuntimeError("OPC returned HTTP " + str(response.status_code))
    return response.json()


def run_cycle(base, token, output):
    with collector_lock(output), local_session(token) as session:
        get_json(session, base + "/api/health")
        api = base + "/api/opc/public"
        discovery = get_json(session, api + "/collector-topics")
        raw = discovery.get("queries", [])
        reach = discovery.get("reach", {})
        terms = [q.strip() for q in raw if isinstance(q, str) and 2 <= len(q.strip()) <= 100] if isinstance(raw, list) else []
        queries = list(dict.fromkeys([*terms, *DEFAULT_TOPICS]))[:16]

        class OfficialSearch(BaseSearchProvider):
            name = "opc-official"
            supports_date_operator = False

            def search(self, query, count=10, *, topic_id="", topic_name="", **_):
                sources = reach.get(query, []) if isinstance(reach, dict) else []
                data = get_json(session, api + "/source-search", timeout=50 if sources else 15, params={"q": query, "reach": ",".join(sources)})
                result = []
                for row in data["items"][:count]:
                    summary = " ".join(value for value in (
                        "来源地区【" + row["region"] + "】" if row.get("region") else "",
                        "来源截止【" + row["deadline"] + "】" if row.get("deadline") else "",
                        row.get("summary") or "",
                    ) if value)
                    provider = ("agent-reach:" + row["sourceId"]) if row.get("sourceId", "").startswith("reach-") else self.name
                    result.append(SearchItem(title=row["title"], topic_id=topic_id, topic_name=topic_name,
                        url=row["url"], provider=provider, site_name=row["source"], published_at=row.get("publishedAt") or "",
                        snippet=summary, summary=summary))
                return result

        register_provider(OfficialSearch.name, OfficialSearch)
        storage = StorageManager(backend_type="local", data_dir=str(output), enable_txt=False, enable_html=False)
        feeds = [RSSFeedConfig(id=i, name=name, url=api + "/feeds/" + i + ".xml", max_items=40) for i, name in FEEDS.items()]
        rss = RSSFetcher(feeds, request_interval=200, timeout=15, freshness_enabled=False)
        rss.session.trust_env = False
        rss.session.max_redirects = 0
        rss.session.headers.update({"X-OPC-Collector": token})
        try:
            rss_data = rss.fetch_all()
            rss_saved = storage.save_rss_data(rss_data)
            get_json(session, base + "/api/health")
            topics = []
            for q in queries:
                topic_id = "opc_" + hashlib.sha256(q.encode()).hexdigest()[:16]
                topics.append(SearchTopicConfig(id=topic_id, name=topic_id, queries=[q]))
            config = {"PROVIDER": OfficialSearch.name, "QUERY_MODE": "direct", "REQUEST_INTERVAL": 300,
                      "FETCH_COUNT": 18, "MAX_ITEMS_PER_TOPIC": 12, "MIN_SCORE": 0, "FRESHNESS_DAYS": 90}
            # Upstream logs query text while crawling. Keep workspace keywords out of process logs.
            with open(os.devnull, "w") as quiet, contextlib.redirect_stdout(quiet):
                search = WebSearchFetcher(config, topics, storage_manager=storage).fetch_all()
            search_saved = storage.save_search_data(search)
            print(f"OPC opportunity data: RSS {rss_data.get_total_count()}, search {search.get_total_count()}, "
                  f"failed RSS feeds {len(rss_data.failed_ids)}, failed search topics {len(search.failed_ids)}", flush=True)
            if not rss_saved or not search_saved or rss_data.failed_ids or search.failed_ids:
                raise RuntimeError("one or more collection channels did not complete")
        finally:
            rss.session.close()
            storage.cleanup()


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--base-url", default="http://127.0.0.1:3188")
    args.add_argument("--interval-minutes", type=int, default=120)
    args.add_argument("--owner-pid", type=int)
    args.add_argument("--once", action="store_true")
    args.add_argument("--output-dir", type=Path, default=Path("output"))
    settings = args.parse_args()
    if not 1 <= settings.interval_minutes <= 1440 or (settings.owner_pid is not None and settings.owner_pid <= 0):
        args.error("invalid interval or owner PID")
    base = local_base(settings.base_url)
    token = os.environ.get("OPC_OPPORTUNITY_COLLECTOR_TOKEN", "")
    if not token:
        args.error("OPC_OPPORTUNITY_COLLECTOR_TOKEN is required")
    alive = owner_probe(settings.owner_pid)
    while alive():
        delay = settings.interval_minutes * 60
        try:
            run_cycle(base, token, settings.output_dir.resolve())
        except TokenChanged:
            return 1 if settings.once else 0
        except Busy:
            if settings.once:
                print("A collection is already in progress.", flush=True)
                return 2
            delay = 15
        except Exception as exc:
            print(f"OPC collection unavailable ({type(exc).__name__}).", flush=True)
            if settings.once:
                return 1
            delay = min(delay, 60)
        if settings.once:
            return 0
        until = time.monotonic() + delay
        while alive() and time.monotonic() < until:
            time.sleep(min(8, max(0, until - time.monotonic())))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

