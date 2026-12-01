"""Append one atomic JSON line per transition, including from concurrent API calls."""
from datetime import timezone
from email.utils import parsedate_to_datetime
import json
import os
import re
import subprocess
import sys
import time
import uuid
from contextlib import contextmanager


def error_reason(exc):
    if isinstance(exc, subprocess.TimeoutExpired):
        return f"子进程超时（{exc.timeout} 秒）"
    if isinstance(exc, subprocess.CalledProcessError):
        if exc.cmd[0] == "curl":
            text = (exc.stderr or b"").decode(errors="replace")
            http = re.search(r"review-http=([1-5]\d{2})|(?:returned error:|HTTP)\s*(\d{3})", text)
            if exc.returncode == 28:
                return "curl 请求超时（退出码 28）"
            return f"HTTP {http[1] or http[2]}" if http else f"curl 退出码 {exc.returncode}"
        return f"子进程退出码 {exc.returncode}"
    return f"{type(exc).__name__} · {str(exc)[:320]}"


def emit(**event):
    path = os.getenv("REVIEW_STEP_LOG")
    if not path:
        return
    data = json.dumps(dict(at=time.time_ns() // 1_000_000, **event), ensure_ascii=False).encode() + b"\n"
    # Each worker/process appends its whole event in a single write.
    try:
        with open(path, "ab", buffering=0) as file:
            file.write(data)
    except OSError as exc:
        print(f"无法写入复盘步骤日志：{exc}", file=sys.stderr, flush=True)


@contextmanager
def step(name, api=""):
    if not os.getenv("REVIEW_STEP_LOG"):
        yield
        return
    key = uuid.uuid4().hex
    started = time.monotonic_ns()
    emit(id=key, name=name, api=api, state="running")
    try:
        yield key
    except BaseException as exc:
        emit(id=key, state="failed", elapsedMs=(time.monotonic_ns() - started) // 1_000_000, reason=error_reason(exc))
        raise
    else:
        emit(id=key, state="done", elapsedMs=(time.monotonic_ns() - started) // 1_000_000)


def child_env(parent):
    return {**os.environ, "REVIEW_PARENT_STEP": parent} if parent else None


def curl_get(url, *, timeout, referer=None, retry=False, compressed=False, retry_window=None):
    args = ["curl", "-fsS", "--max-time", str(timeout)]
    if compressed:
        args.append("--compressed")
    if referer:
        args.extend(["-e", referer])
    if retry:
        # Keep retry metadata on stderr, separate from the JSON/quote payload.
        args.extend(["--write-out", "%{stderr}\nreview-http=%{http_code} retry-after=%header{retry-after}\n"])
    reason = ""
    started = time.monotonic()
    for attempt in range(2 if retry else 1):
        label = "读取行情" if not attempt else "重试 · " + reason
        try:
            with step(label, "GET " + url):
                return subprocess.check_output([*args, url], stderr=subprocess.PIPE)
        except subprocess.CalledProcessError as exc:
            reason = error_reason(exc)
            transient = exc.returncode == 28 or reason in {
                "HTTP 408", "HTTP 429", "HTTP 500", "HTTP 502", "HTTP 503", "HTTP 504", "HTTP 522", "HTTP 524"}
            if attempt or not retry or not transient:
                raise
            delay = retry_delay(exc.stderr or b"")
            if retry_window and time.monotonic() - started + delay >= retry_window:
                raise
            time.sleep(delay)


def retry_delay(stderr):
    match = re.search(rb"review-http=\d{3} retry-after=([^\r\n]+)", stderr)
    if not match:
        return 1
    value = match[1].decode("ascii", errors="ignore").strip()
    if value.isdecimal():
        return max(1, int(value))
    try:
        date = parsedate_to_datetime(value)
        return max(1, date.replace(tzinfo=date.tzinfo or timezone.utc).timestamp() - time.time())
    except (TypeError, ValueError, OverflowError):
        return 1
