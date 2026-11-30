"""CLI entrypoint for ingesting live free-source snapshots into public/data/<ticker>/."""

from __future__ import annotations

import argparse
from pathlib import Path
from typing import Callable, Optional, TypeVar

from pydantic import BaseModel

from .config_loader import default_repo_root, load_all_manifests, load_ticker_manifest
from .fetchers.finra_ats import FINRA_ATS_URL, fetch_finra_ats
from .fetchers.finra_short_vol import fetch_finra_short_volume
from .fetchers.market_data import fetch_market_snapshot, fetch_spy_benchmark
from .fetchers.market_structure_ext import fetch_institutional_holders, fetch_short_interest
from .fetchers.news_feed import fetch_news_and_catalysts
from .fetchers.occ_flex import fetch_occ_flex_oi
from .fetchers.sec_edgar import fetch_sec_fundamentals
from .fetchers.sec_ftd import SEC_FTD_INDEX_URL, fetch_sec_ftds
from .fetchers.options_chain import fetch_options_snapshot
from .http_client import RateLimitedClient
from .models import (
    AtsSection,
    BenchmarkPoint,
    FtdSection,
    FundamentalsSnapshot,
    InstitutionalHoldersSection,
    ManifestSnapshot,
    MarketSnapshot,
    MarketStructurePayload,
    MarketStructureSnapshot,
    NewsSnapshot,
    OccFlexSection,
    OptionsSnapshot,
    ProvenanceMeta,
    RegistryEntry,
    RegistrySnapshot,
    ShortInterestSection,
    ShortVolumeSection,
    SotpSnapshot,
    StatusType,
    TickerManifest,
)
from .alerts import dispatch_alerts
from .sotp import compute_sotp
from .storage import (
    SnapshotManager,
    compute_and_cache_strike_oi_deltas,
    upsert_history_ledger,
    utc_now_iso,
)


TSec = TypeVar("TSec", bound=BaseModel)


def _ingest_sub_section(
    existing_section: Optional[dict],
    section_cls: type[TSec],
    fetch_fn: Callable[[], TSec],
    fallback_source: str,
    fallback_url: str,
    empty_kwargs: dict,
) -> TSec:
    """Ingest a sub-section independently, preserving STALE data if upstream fails."""
    try:
        return fetch_fn()
    except Exception as exc:
        err = f"{type(exc).__name__}: {exc}"
        now = utc_now_iso()
        if existing_section and isinstance(existing_section.get("_meta"), dict):
            prev_meta = dict(existing_section["_meta"])
            prev_meta["status"] = "STALE"
            prev_meta["stale_reason"] = err
            prev_meta["last_attempted_at"] = now
            copy_dict = dict(existing_section)
            copy_dict["_meta"] = prev_meta
            return section_cls.model_validate(copy_dict)
        unavail_meta = ProvenanceMeta(
            source=fallback_source,
            source_url=fallback_url,
            fetched_at=now,
            status="UNAVAILABLE",
            stale_reason=err,
            last_attempted_at=now,
        )
        return section_cls.model_validate({"_meta": unavail_meta.model_dump(by_alias=True), **empty_kwargs})


def ingest_ticker(
    manifest: TickerManifest,
    data_dir: Path,
    client: RateLimitedClient,
    spy_benchmark: Optional[list[BenchmarkPoint]] = None,
    oi_cache_dir: Optional[Path] = None,
) -> RegistryEntry:
    """Run full ingestion pipeline for a single configured ticker."""
    ticker = manifest.ticker.upper()
    sm = SnapshotManager(data_dir)
    print(f"\n=== Ingesting {ticker} ({manifest.name}) ===")

    # 1. Manifest snapshot
    manifest_snap = ManifestSnapshot(
        _meta=ProvenanceMeta(
            source="Local Ticker Manifest Configuration",
            source_url=f"config/tickers/{ticker.lower()}.json",
            fetched_at=utc_now_iso(),
            status="LIVE",
        ),
        manifest=manifest,
    )
    sm.write_model(sm.path_for(ticker, "manifest"), manifest_snap)

    # 2. Fundamentals (SEC EDGAR)
    fundamentals_snap = sm.save_or_preserve_stale(
        ticker=ticker,
        module_name="fundamentals",
        model_cls=FundamentalsSnapshot,
        fetch_fn=lambda: fetch_sec_fundamentals(manifest, client),
        fallback_source="SEC EDGAR Submissions & XBRL CompanyFacts",
        fallback_url=f"https://data.sec.gov/submissions/CIK{manifest.cik.zfill(10)}.json",
    )
    print(f"  [fundamentals] status={fundamentals_snap.meta.status}")

    # 3. Market quotes, 2Y OHLCV, SPY benchmark, EPS surprises, live SOTP assets, FRED risk-free rate
    market_snap = sm.save_or_preserve_stale(
        ticker=ticker,
        module_name="market",
        model_cls=MarketSnapshot,
        fetch_fn=lambda: fetch_market_snapshot(manifest, client, spy_benchmark=spy_benchmark),
        fallback_source="yfinance Equities + Coinbase Spot + FRED US Treasury",
        fallback_url=f"https://finance.yahoo.com/quote/{ticker}",
    )
    print(f"  [market]       status={market_snap.meta.status}")

    # 4. SOTP Valuation Floor
    def _build_sotp() -> SotpSnapshot:
        if fundamentals_snap.data is None or market_snap.data is None:
            raise ValueError("Cannot compute SOTP without both fundamentals and market payloads")
        sotp_payload = compute_sotp(manifest, fundamentals_snap.data, market_snap.data)
        derived_status: StatusType = (
            "STALE"
            if (fundamentals_snap.meta.status == "STALE" or market_snap.meta.status == "STALE")
            else "LIVE"
        )
        return SotpSnapshot(
            _meta=ProvenanceMeta(
                source="Derived SOTP Engine (SEC XBRL + Live Market Quotes)",
                source_url=f"https://data.sec.gov/api/xbrl/companyfacts/CIK{manifest.cik.zfill(10)}.json",
                fetched_at=utc_now_iso(),
                filing_accession=fundamentals_snap.meta.filing_accession,
                formula_notes="SOTP Floor = (Cash + Marketable Sec + Live MTM Assets + OpCo EV - Debt) / Shares Outstanding.",
                status=derived_status,
            ),
            data=sotp_payload,
        )

    sotp_snap = sm.save_or_preserve_stale(
        ticker=ticker,
        module_name="sotp",
        model_cls=SotpSnapshot,
        fetch_fn=_build_sotp,
        fallback_source="Derived SOTP Engine",
        fallback_url=f"https://data.sec.gov/api/xbrl/companyfacts/CIK{manifest.cik.zfill(10)}.json",
    )
    print(f"  [sotp]         status={sotp_snap.meta.status}")

    # 5. Options Chain & Local Quant Engine
    def _build_options() -> OptionsSnapshot:
        if market_snap.data is None:
            raise ValueError("Cannot compute options positioning without live spot & risk-free rate")
        return fetch_options_snapshot(
            manifest=manifest,
            spot=market_snap.data.quote.price,
            risk_free_rate=market_snap.data.risk_free_rate.rate_decimal,
            dividend_yield=market_snap.data.quote.dividend_yield,
        )

    options_snap = sm.save_or_preserve_stale(
        ticker=ticker,
        module_name="options",
        model_cls=OptionsSnapshot,
        fetch_fn=_build_options,
        fallback_source="yfinance Options Chain + Local BSM/GEX Engine",
        fallback_url=f"https://finance.yahoo.com/quote/{ticker}/options",
    )
    resolved_oi_cache_dir = oi_cache_dir or (sm.data_dir.parent.parent / "backend" / ".cache" / "strike_oi")
    if options_snap.data and market_snap.data:
        asof_date = (
            market_snap.data.history[-1].time
            if market_snap.data.history
            else market_snap.meta.fetched_at[:10]
        )
        compute_and_cache_strike_oi_deltas(resolved_oi_cache_dir, ticker, asof_date, options_snap)
        if options_snap.data.top_oi_deltas:
            sm.write_model(sm.path_for(ticker, "options"), options_snap)
    print(f"  [options]      status={options_snap.meta.status}")

    # 6. Market Structure (4 independent feeds inside market_structure.json)
    ms_path = sm.path_for(ticker, "market_structure")
    existing_ms = sm.load_existing_dict(ms_path) or {}
    existing_ms_data = existing_ms.get("data") if isinstance(existing_ms.get("data"), dict) else {}

    short_sec = _ingest_sub_section(
        existing_ms_data.get("short_volume"),
        ShortVolumeSection,
        lambda: fetch_finra_short_volume(ticker, client),
        "FINRA RegSHO Daily Short Sale Volume",
        "https://cdn.finra.org/equity/regsho/daily/",
        {"days": []},
    )
    ats_sec = _ingest_sub_section(
        existing_ms_data.get("ats_dark_pools"),
        AtsSection,
        lambda: fetch_finra_ats(ticker, client),
        "FINRA OTC Transparency Weekly ATS Summary",
        FINRA_ATS_URL,
        {"weekly_totals": [], "venue_breakdown": []},
    )
    ftd_sec = _ingest_sub_section(
        existing_ms_data.get("ftd"),
        FtdSection,
        lambda: fetch_sec_ftds(ticker, client),
        "SEC CNS Fails-to-Deliver Data",
        SEC_FTD_INDEX_URL,
        {"records": []},
    )
    occ_sec = _ingest_sub_section(
        existing_ms_data.get("occ_flex"),
        OccFlexSection,
        lambda: fetch_occ_flex_oi(ticker, client),
        "OCC Daily Equity FLEX Open Interest Report",
        "https://marketdata.theocc.com/flex-reports",
        {"report_date": None, "records": []},
    )
    si_sec = _ingest_sub_section(
        existing_ms_data.get("short_interest"),
        ShortInterestSection,
        lambda: fetch_short_interest(ticker),
        "FINRA Bi-Monthly Short Interest (Yahoo Finance)",
        f"https://finance.yahoo.com/quote/{ticker}/key-statistics",
        {},
    )
    inst_sec = _ingest_sub_section(
        existing_ms_data.get("institutional_holders"),
        InstitutionalHoldersSection,
        lambda: fetch_institutional_holders(ticker),
        "SEC Form 13F & N-PORT Holders (Yahoo Finance)",
        f"https://finance.yahoo.com/quote/{ticker}/holders",
        {"institutional": [], "mutual_funds": []},
    )

    sub_statuses = [
        short_sec.meta.status,
        ats_sec.meta.status,
        ftd_sec.meta.status,
        occ_sec.meta.status,
        si_sec.meta.status,
        inst_sec.meta.status,
    ]
    if all(s == "LIVE" for s in sub_statuses):
        ms_status: StatusType = "LIVE"
        ms_stale_reason = None
    elif all(s == "UNAVAILABLE" for s in sub_statuses):
        ms_status = "UNAVAILABLE"
        ms_stale_reason = "All market structure feeds unavailable"
    else:
        ms_status = "STALE"
        degraded = [
            f"{name}:{st}"
            for name, st in zip(
                ("short_volume", "ats_dark_pools", "ftd", "occ_flex", "short_interest", "institutional_holders"),
                sub_statuses,
            )
            if st != "LIVE"
        ]
        ms_stale_reason = f"Degraded sub-feeds: {', '.join(degraded)}"

    ms_snap = MarketStructureSnapshot(
        _meta=ProvenanceMeta(
            source="FINRA RegSHO + FINRA Weekly ATS + SEC FTD + OCC FLEX + 13F Holders",
            source_url="https://api.finra.org/data/group/otcMarket/name/weeklySummary",
            fetched_at=utc_now_iso(),
            status=ms_status,
            stale_reason=ms_stale_reason,
        ),
        data=MarketStructurePayload(
            ticker=ticker,
            short_volume=short_sec,
            ats_dark_pools=ats_sec,
            ftd=ftd_sec,
            occ_flex=occ_sec,
            short_interest=si_sec,
            institutional_holders=inst_sec,
        ),
    )
    sm.write_model(ms_path, ms_snap)
    print(
        f"  [mkt_struct]   overall={ms_status} "
        f"(short={short_sec.meta.status}, ats={ats_sec.meta.status}, ftd={ftd_sec.meta.status}, "
        f"occ={occ_sec.meta.status}, si={si_sec.meta.status}, inst={inst_sec.meta.status})"
    )

    # 7. News RSS + SEC Corporate Catalyst Timeline (news.json)
    news_snap = sm.save_or_preserve_stale(
        ticker=ticker,
        module_name="news",
        model_cls=NewsSnapshot,
        fetch_fn=lambda: fetch_news_and_catalysts(manifest, fundamentals_snap.data, client),
        fallback_source="Yahoo Finance / Google News RSS + SEC EDGAR Filings",
        fallback_url=f"https://finance.yahoo.com/quote/{ticker}/news",
    )
    print(f"  [news]         status={news_snap.meta.status} (items={len(news_snap.data) if news_snap.data else 0})")

    all_statuses = [
        fundamentals_snap.meta.status,
        market_snap.meta.status,
        sotp_snap.meta.status,
        options_snap.meta.status,
        ms_snap.meta.status,
    ]
    if all(s == "LIVE" for s in all_statuses):
        overall_status: StatusType = "LIVE"
    elif all(s == "UNAVAILABLE" for s in all_statuses):
        overall_status = "UNAVAILABLE"
    else:
        overall_status = "STALE"

    history_snap = upsert_history_ledger(sm, ticker, market_snap, sotp_snap, options_snap, ms_snap)
    print(f"  [history]      days={len(history_snap.data)} (latest={history_snap.data[-1].date if history_snap.data else 'none'})")

    latest_short_pct = (
        round(float(ms_snap.data.short_volume.days[-1].short_pct), 2)
        if (ms_snap.data and ms_snap.data.short_volume.days)
        else None
    )

    return RegistryEntry(
        ticker=ticker,
        name=manifest.name,
        exchange=manifest.exchange,
        sector=manifest.sector,
        naics=manifest.naics,
        naics_label=manifest.naics_label,
        default_flagship=manifest.default_flagship,
        spot_price=market_snap.data.quote.price if market_snap.data else None,
        change_pct=market_snap.data.quote.change_pct if market_snap.data else None,
        sotp_floor_mtm=sotp_snap.data.sotp_floor_mtm if sotp_snap.data else None,
        margin_of_safety_pct=sotp_snap.data.margin_of_safety_pct if sotp_snap.data else None,
        net_gex_total_usd=options_snap.data.summary.net_gex_total_usd if options_snap.data else None,
        front_atm_iv=options_snap.data.summary.front_atm_iv if options_snap.data else None,
        finra_short_vol_pct=latest_short_pct,
        short_pct_float=si_sec.short_pct_float if si_sec.meta.status != "UNAVAILABLE" else None,
        next_earnings_date=manifest.earnings.next_earnings_date if manifest.earnings else None,
        overall_status=overall_status,
        last_updated=utc_now_iso(),
    )


def update_registry(data_dir: Path, updated_entries: list[RegistryEntry]) -> None:
    """Merge newly ingested entries into public/data/registry.json preserving other tickers."""
    reg_path = data_dir / "registry.json"
    sm = SnapshotManager(data_dir)
    existing = sm.load_existing_dict(reg_path)
    entries_by_ticker: dict[str, RegistryEntry] = {}
    if existing and isinstance(existing.get("tickers"), list):
        for item in existing["tickers"]:
            try:
                entry = RegistryEntry.model_validate(item)
                entries_by_ticker[entry.ticker] = entry
            except Exception:
                continue
    for e in updated_entries:
        entries_by_ticker[e.ticker] = e

    ordered = sorted(entries_by_ticker.values(), key=lambda r: (not r.default_flagship, r.ticker))
    default_ticker = next((r.ticker for r in ordered if r.default_flagship), ordered[0].ticker if ordered else "GME")

    reg = RegistrySnapshot(
        _meta=ProvenanceMeta(
            source="Terminal Registry Builder",
            source_url="config/tickers/",
            fetched_at=utc_now_iso(),
            status="LIVE",
        ),
        default_ticker=default_ticker,
        tickers=ordered,
    )
    sm.write_model(reg_path, reg)


def main() -> int:
    parser = argparse.ArgumentParser(description="Ingest $0 free-source institutional snapshots & evaluate alerts.")
    sub = parser.add_subparsers(dest="command", required=True)
    ing = sub.add_parser("ingest", help="Ingest snapshots for one or all configured tickers.")
    ing.add_argument("--ticker", type=str, help="Ticker symbol (e.g. gme, aapl)")
    ing.add_argument("--all", action="store_true", help="Ingest all manifests under config/tickers/")
    ing.add_argument("--repo-root", type=Path, default=None, help="Override repository root")

    al = sub.add_parser("alerts", help="Evaluate SEC/GEX/proximity alerts and dispatch via ALERT_WEBHOOK_URL.")
    al.add_argument("--ticker", type=str, help="Ticker symbol (e.g. gme)")
    al.add_argument("--all", action="store_true", help="Evaluate all configured tickers")
    al.add_argument("--dry-run", action="store_true", help="Print evaluated alerts without HTTP POST")
    al.add_argument("--repo-root", type=Path, default=None, help="Override repository root")

    args = parser.parse_args()
    repo_root: Path = args.repo_root or default_repo_root()
    config_dir = repo_root / "config" / "tickers"
    data_dir = repo_root / "public" / "data"

    if args.command == "ingest":
        if args.all:
            manifests = load_all_manifests(config_dir)
        elif args.ticker:
            manifests = [load_ticker_manifest(args.ticker, config_dir)]
        else:
            parser.error("Provide --ticker <SYMBOL> or --all")
            return 2

        entries: list[RegistryEntry] = []
        oi_cache_dir = repo_root / "backend" / ".cache" / "strike_oi"
        try:
            spy_benchmark = fetch_spy_benchmark()
        except Exception as exc:
            print(f"  [benchmark]    SPY fetch failed ({exc}); continuing without SPY overlay")
            spy_benchmark = []
        with RateLimitedClient() as client:
            for manifest in manifests:
                entries.append(
                    ingest_ticker(
                        manifest,
                        data_dir,
                        client,
                        spy_benchmark=spy_benchmark,
                        oi_cache_dir=oi_cache_dir,
                    )
                )
        update_registry(data_dir, entries)
        print("\nIngestion complete. Registry updated at:", data_dir / "registry.json")
        return 0

    if args.command == "alerts":
        if args.all:
            tickers = [m.ticker for m in load_all_manifests(config_dir)]
        elif args.ticker:
            tickers = [load_ticker_manifest(args.ticker, config_dir).ticker]
        else:
            parser.error("Provide --ticker <SYMBOL> or --all")
            return 2
        return dispatch_alerts(data_dir, tickers, dry_run=args.dry_run)

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
