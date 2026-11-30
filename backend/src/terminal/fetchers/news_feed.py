"""Free RSS News + SEC EDGAR Filing Catalyst Timeline merger (zero paid keys)."""

from __future__ import annotations

import email.utils
import urllib.parse
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from typing import Optional

from ..http_client import RateLimitedClient
from ..models import (
    CatalystTimelineItem,
    FundamentalsPayload,
    NewsSnapshot,
    ProvenanceMeta,
    TickerManifest,
)
from ..storage import utc_now_iso


RSS_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    "Accept": "application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
}

EARNINGS_KEYWORDS = (
    "earnings",
    "q1 ",
    "q2 ",
    "q3 ",
    "q4 ",
    "quarter",
    "guidance",
    "revenue",
    "eps",
    "10-q",
    "10-k",
    "results",
)


def _parse_pub_date(raw: Optional[str]) -> str:
    if not raw:
        return utc_now_iso()
    cleaned = raw.strip()
    try:
        dt = email.utils.parsedate_to_datetime(cleaned)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    except Exception:
        if len(cleaned) >= 10 and cleaned[4] == "-":
            return f"{cleaned[:10]}T00:00:00Z"
        return utc_now_iso()


def parse_rss_items(xml_bytes: bytes, default_source: str, max_items: int = 20) -> list[CatalystTimelineItem]:
    root = ET.fromstring(xml_bytes)
    items: list[CatalystTimelineItem] = []
    seen_titles: set[str] = set()

    for idx, node in enumerate(root.findall(".//item")):
        title = (node.findtext("title") or "").strip()
        link = (node.findtext("link") or "").strip()
        pub_raw = node.findtext("pubDate") or node.findtext("published")
        src_el = node.find("source")
        src_name = (src_el.text.strip() if (src_el is not None and src_el.text) else "") or default_source

        if not title or not link:
            continue
        t_key = title.lower()[:90]
        if t_key in seen_titles:
            continue
        seen_titles.add(t_key)

        low = title.lower()
        tag = "Earnings" if any(kw in low for kw in EARNINGS_KEYWORDS) else "News"
        items.append(
            CatalystTimelineItem(
                id=f"rss-{idx}-{abs(hash(link)) % 100000}",
                published_at=_parse_pub_date(pub_raw),
                title=title,
                tag=tag,
                source=src_name,
                url=link,
            )
        )
        if len(items) >= max_items:
            break
    return items


def fetch_news_and_catalysts(
    manifest: TickerManifest,
    fundamentals: Optional[FundamentalsPayload],
    client: RateLimitedClient,
) -> NewsSnapshot:
    """Fetch free Yahoo Finance RSS / Google News RSS and merge chronologically with SEC EDGAR filings."""
    ticker = manifest.ticker.upper()
    encoded_q = urllib.parse.quote_plus(f"{ticker} {manifest.name} stock")
    yahoo_url = f"https://feeds.finance.yahoo.com/rss/2.0/headline?s={urllib.parse.quote_plus(ticker)}&region=US&lang=en-US"
    google_url = f"https://news.google.com/rss/search?q={encoded_q}&hl=en-US&gl=US&ceid=US:en"

    rss_items: list[CatalystTimelineItem] = []
    source_used = "Yahoo Finance RSS + SEC EDGAR Filings"
    source_url = yahoo_url
    stale_reason: Optional[str] = None
    status: str = "LIVE"

    try:
        r_y = client.get(yahoo_url, headers=RSS_HEADERS)
        r_y.raise_for_status()
        rss_items = parse_rss_items(r_y.content, "Yahoo Finance RSS", max_items=20)
        if not rss_items:
            raise ValueError("Yahoo Finance RSS returned 0 items")
    except Exception as y_exc:
        try:
            r_g = client.get(google_url, headers=RSS_HEADERS)
            r_g.raise_for_status()
            rss_items = parse_rss_items(r_g.content, "Google News RSS", max_items=20)
            source_used = "Google News RSS + SEC EDGAR Filings"
            source_url = google_url
        except Exception as g_exc:
            stale_reason = f"RSS unavailable (Yahoo: {type(y_exc).__name__}; Google: {type(g_exc).__name__}); showing SEC EDGAR events only"
            source_used = "SEC EDGAR Filings Only (RSS Fallback)"
            source_url = f"https://data.sec.gov/submissions/CIK{manifest.cik.zfill(10)}.json"
            status = "STALE"

    sec_items: list[CatalystTimelineItem] = []
    if fundamentals and fundamentals.filings:
        for f in fundamentals.filings[:20]:
            tag = "Insider" if f.form == "4" else ("Earnings" if f.form in ("10-Q", "10-K") else "Filing")
            desc = f.description.strip() if f.description and f.description != f.form else f"SEC Form {f.form}"
            sec_items.append(
                CatalystTimelineItem(
                    id=f"sec-{f.accession}",
                    published_at=f"{f.filing_date[:10]}T20:00:00Z",
                    title=f"Form {f.form}: {desc} ({f.accession})",
                    tag=tag,
                    source="SEC EDGAR",
                    url=f.edgar_url,
                    summary=f"Report date: {f.report_date or f.filing_date}",
                )
            )

    if not rss_items and not sec_items:
        raise RuntimeError(stale_reason or "Both news RSS and SEC EDGAR catalyst feeds empty")

    merged = sorted(rss_items + sec_items, key=lambda x: x.published_at, reverse=True)[:40]

    return NewsSnapshot(
        _meta=ProvenanceMeta(
            source=source_used,
            source_url=source_url,
            fetched_at=utc_now_iso(),
            filing_accession=fundamentals.filings[0].accession if (fundamentals and fundamentals.filings) else None,
            formula_notes="Merged chronologically from free Yahoo/Google News RSS + SEC EDGAR 10-K/10-Q/8-K/Form 4 filings.",
            status=status,  # type: ignore[arg-type]
            stale_reason=stale_reason,
        ),
        data=merged,
    )
