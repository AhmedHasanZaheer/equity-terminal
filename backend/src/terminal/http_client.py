"""Rate-limited HTTP client enforcing SEC EDGAR User-Agent & <= 8 req/sec."""

from __future__ import annotations

import os
import threading
import time
from typing import Any, Optional
from urllib.parse import urlparse

import httpx


DEFAULT_SEC_USER_AGENT = "NextGenTerminal/1.0 (contact@example.com)"
# 0.13s minimum spacing => max ~7.69 req/sec, strictly <= 8 req/sec.
SEC_MIN_INTERVAL_SECONDS = 0.13


def get_sec_user_agent() -> str:
    val = os.getenv("SEC_USER_AGENT", "").strip()
    return val if val else DEFAULT_SEC_USER_AGENT


def is_sec_url(url: str) -> bool:
    host = (urlparse(url).hostname or "").lower()
    return host.endswith("sec.gov")


class RateLimitedClient:
    """Thread-safe HTTP client respecting SEC EDGAR rate limits and User-Agent rules."""

    def __init__(
        self,
        timeout: float = 25.0,
        sec_min_interval: float = SEC_MIN_INTERVAL_SECONDS,
        max_retries: int = 3,
    ) -> None:
        self._sec_min_interval = max(sec_min_interval, 0.125)
        self._max_retries = max_retries
        self._lock = threading.Lock()
        self._last_sec_request_ts = 0.0
        self._client = httpx.Client(timeout=timeout, follow_redirects=True)

    def close(self) -> None:
        self._client.close()

    def __enter__(self) -> "RateLimitedClient":
        return self

    def __exit__(self, *args: object) -> None:
        self.close()

    def _throttle_if_sec(self, url: str) -> None:
        if not is_sec_url(url):
            return
        with self._lock:
            now = time.monotonic()
            elapsed = now - self._last_sec_request_ts
            if elapsed < self._sec_min_interval:
                time.sleep(self._sec_min_interval - elapsed)
            self._last_sec_request_ts = time.monotonic()

    def _build_headers(self, url: str, extra: Optional[dict[str, str]] = None) -> dict[str, str]:
        headers = {
            "User-Agent": get_sec_user_agent(),
            "Accept-Encoding": "gzip, deflate",
        }
        if extra:
            headers.update(extra)
        return headers

    def get(self, url: str, headers: Optional[dict[str, str]] = None) -> httpx.Response:
        return self.request("GET", url, headers=headers)

    def post(
        self,
        url: str,
        json_body: Any = None,
        headers: Optional[dict[str, str]] = None,
    ) -> httpx.Response:
        return self.request("POST", url, json_body=json_body, headers=headers)

    def request(
        self,
        method: str,
        url: str,
        json_body: Any = None,
        headers: Optional[dict[str, str]] = None,
    ) -> httpx.Response:
        merged_headers = self._build_headers(url, headers)
        last_exc: Optional[Exception] = None
        for attempt in range(self._max_retries):
            self._throttle_if_sec(url)
            try:
                resp = self._client.request(
                    method,
                    url,
                    headers=merged_headers,
                    json=json_body,
                )
                if resp.status_code in (429, 502, 503, 504) and attempt < self._max_retries - 1:
                    time.sleep(0.5 * (2**attempt))
                    continue
                return resp
            except httpx.HTTPError as exc:
                last_exc = exc
                if attempt < self._max_retries - 1:
                    time.sleep(0.5 * (2**attempt))
                else:
                    raise
        assert last_exc is not None
        raise last_exc
