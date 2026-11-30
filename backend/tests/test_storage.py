"""Unit tests for _meta provenance enforcement and STALE fallback preservation."""

from __future__ import annotations

from pathlib import Path

from terminal.models import OhlcvBar, ProvenanceMeta, QuoteData, RateObservation, MarketPayload, MarketSnapshot
from terminal.storage import SnapshotManager


def _sample_market_snapshot(fetched_at: str) -> MarketSnapshot:
    return MarketSnapshot(
        _meta=ProvenanceMeta(
            source="yfinance",
            source_url="https://finance.yahoo.com/quote/GME",
            fetched_at=fetched_at,
            status="LIVE",
        ),
        data=MarketPayload(
            ticker="GME",
            quote=QuoteData(price=26.34),
            history=[OhlcvBar(time="2026-11-25", open=26.0, high=26.5, low=25.9, close=26.34, volume=1000)],
            risk_free_rate=RateObservation(
                series_id="DGS3MO",
                label="3M",
                rate_pct=4.1,
                rate_decimal=0.041,
                observation_date="2026-11-25",
                source_url="https://fred.stlouisfed.org",
            ),
        ),
    )


def test_storage_preserves_stale_snapshot_on_upstream_error(tmp_path: Path) -> None:
    sm = SnapshotManager(tmp_path)
    original_ts = "2026-11-27T10:00:00Z"

    # 1. Live write succeeds
    live = sm.save_or_preserve_stale(
        ticker="GME",
        module_name="market",
        model_cls=MarketSnapshot,
        fetch_fn=lambda: _sample_market_snapshot(original_ts),
        fallback_source="yfinance",
        fallback_url="https://finance.yahoo.com/quote/GME",
    )
    assert live.meta.status == "LIVE"
    assert live.data is not None and live.data.quote.price == 26.34

    # 2. Subsequent upstream failure must preserve data + original fetched_at and mark STALE
    def fail_fetch() -> MarketSnapshot:
        raise RuntimeError("Upstream 503 Service Unavailable")

    stale = sm.save_or_preserve_stale(
        ticker="GME",
        module_name="market",
        model_cls=MarketSnapshot,
        fetch_fn=fail_fetch,
        fallback_source="yfinance",
        fallback_url="https://finance.yahoo.com/quote/GME",
    )
    assert stale.meta.status == "STALE"
    assert stale.meta.fetched_at == original_ts
    assert stale.meta.last_attempted_at is not None
    assert "RuntimeError: Upstream 503" in (stale.meta.stale_reason or "")
    assert stale.data is not None and stale.data.quote.price == 26.34


def test_storage_writes_unavailable_when_no_prior_snapshot_exists(tmp_path: Path) -> None:
    sm = SnapshotManager(tmp_path)

    def fail_fetch() -> MarketSnapshot:
        raise ConnectionError("Timeout")

    unavail = sm.save_or_preserve_stale(
        ticker="NEW",
        module_name="market",
        model_cls=MarketSnapshot,
        fetch_fn=fail_fetch,
        fallback_source="yfinance",
        fallback_url="https://finance.yahoo.com/quote/NEW",
    )
    assert unavail.meta.status == "UNAVAILABLE"
    assert unavail.data is None
    assert "ConnectionError: Timeout" in (unavail.meta.stale_reason or "")
