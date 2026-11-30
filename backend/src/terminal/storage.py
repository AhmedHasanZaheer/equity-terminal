"""Atomic JSON snapshot persistence with strict STALE preservation on failure."""

from __future__ import annotations

import json
import os
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Optional, TypeVar

from pydantic import BaseModel

from .models import (
    HistoryLedgerEntry,
    HistorySnapshot,
    MarketSnapshot,
    MarketStructureSnapshot,
    OptionsSnapshot,
    ProvenanceMeta,
    SotpSnapshot,
    StrikeOiDelta,
)


TModel = TypeVar("TModel", bound=BaseModel)


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def atomic_write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(payload, indent=2, ensure_ascii=False)
    fd, tmp_name = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(text)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp_name, path)
    except Exception:
        if os.path.exists(tmp_name):
            os.unlink(tmp_name)
        raise


class SnapshotManager:
    """Manages reading/writing validated snapshots and preserving STALE data on failures."""

    def __init__(self, data_dir: Path) -> None:
        self.data_dir = data_dir

    def path_for(self, ticker: str, module_name: str) -> Path:
        return self.data_dir / ticker.lower() / f"{module_name}.json"

    def write_model(self, path: Path, model: BaseModel) -> None:
        atomic_write_json(path, model.model_dump(by_alias=True))

    def load_existing_dict(self, path: Path) -> Optional[dict]:
        if not path.exists():
            return None
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            return None

    def save_or_preserve_stale(
        self,
        ticker: str,
        module_name: str,
        model_cls: type[TModel],
        fetch_fn: Callable[[], TModel],
        fallback_source: str,
        fallback_url: str,
        formula_notes: Optional[str] = None,
    ) -> TModel:
        target = self.path_for(ticker, module_name)
        try:
            fresh = fetch_fn()
            self.write_model(target, fresh)
            return fresh
        except Exception as exc:
            err_msg = f"{type(exc).__name__}: {exc}"
            attempted_at = utc_now_iso()
            existing = self.load_existing_dict(target)
            if existing is not None and isinstance(existing.get("_meta"), dict) and existing.get("data") is not None:
                # Preserve previous payload and original fetched_at timestamp, marking STALE.
                existing_meta = dict(existing["_meta"])
                existing_meta["status"] = "STALE"
                existing_meta["stale_reason"] = err_msg
                existing_meta["last_attempted_at"] = attempted_at
                existing["_meta"] = existing_meta
                preserved = model_cls.model_validate(existing)
                self.write_model(target, preserved)
                return preserved

            unavailable_meta = ProvenanceMeta(
                source=fallback_source,
                source_url=fallback_url,
                fetched_at=attempted_at,
                formula_notes=formula_notes,
                status="UNAVAILABLE",
                stale_reason=err_msg,
                last_attempted_at=attempted_at,
            )
            unavailable = model_cls.model_validate({"_meta": unavailable_meta.model_dump(by_alias=True), "data": None})
            self.write_model(target, unavailable)
            return unavailable


def upsert_history_ledger(
    sm: SnapshotManager,
    ticker: str,
    market_snap: MarketSnapshot,
    sotp_snap: SotpSnapshot,
    options_snap: OptionsSnapshot,
    ms_snap: MarketStructureSnapshot,
    backfill_days: int = 30,
) -> HistorySnapshot:
    """Append/upsert daily regime metrics into history.json, backfilling 30d OHLCV & FINRA short vol without fabricating options."""
    target = sm.path_for(ticker, "history")
    existing = sm.load_existing_dict(target)
    by_date: dict[str, HistoryLedgerEntry] = {}

    if existing and isinstance(existing.get("data"), list):
        try:
            prev_snap = HistorySnapshot.model_validate(existing)
            for row in prev_snap.data:
                by_date[row.date] = row
        except Exception:
            by_date = {}

    short_vol_by_date: dict[str, float] = {}
    if ms_snap.data and ms_snap.data.short_volume.days:
        for d in ms_snap.data.short_volume.days:
            short_vol_by_date[d.date] = round(float(d.short_pct), 2)

    bars = market_snap.data.history[-backfill_days:] if (market_snap.data and market_snap.data.history) else []
    for bar in bars:
        sv_pct = short_vol_by_date.get(bar.time)
        if bar.time not in by_date:
            by_date[bar.time] = HistoryLedgerEntry(
                date=bar.time,
                spot=round(float(bar.close), 4),
                finra_short_vol_pct=sv_pct,
            )
        else:
            prev = by_date[bar.time]
            if prev.spot is None:
                prev.spot = round(float(bar.close), 4)
            if prev.finra_short_vol_pct is None and sv_pct is not None:
                prev.finra_short_vol_pct = sv_pct

    asof_date = bars[-1].time if bars else utc_now_iso()[:10]
    spot = round(float(market_snap.data.quote.price), 4) if market_snap.data else None
    sotp_floor = round(float(sotp_snap.data.sotp_floor_pro_forma_par), 2) if sotp_snap.data else None
    sotp_prem = (
        round(((spot - sotp_floor) / sotp_floor) * 100.0, 2)
        if (spot is not None and sotp_floor is not None and sotp_floor > 0)
        else None
    )

    opt_sum = options_snap.data.summary if options_snap.data else None
    latest_short_pct = short_vol_by_date.get(asof_date)
    if latest_short_pct is None and ms_snap.data and ms_snap.data.short_volume.days:
        latest_short_pct = round(float(ms_snap.data.short_volume.days[-1].short_pct), 2)

    prev_today = by_date.get(asof_date)
    by_date[asof_date] = HistoryLedgerEntry(
        date=asof_date,
        spot=spot if spot is not None else (prev_today.spot if prev_today else None),
        sotp_floor_pro_forma=sotp_floor if sotp_floor is not None else (prev_today.sotp_floor_pro_forma if prev_today else None),
        sotp_premium_pct=sotp_prem if sotp_prem is not None else (prev_today.sotp_premium_pct if prev_today else None),
        net_gex=round(float(opt_sum.net_gex_total_usd), 2) if opt_sum else (prev_today.net_gex if prev_today else None),
        gamma_flip=round(float(opt_sum.zero_gamma_flip), 2) if (opt_sum and opt_sum.zero_gamma_flip is not None) else (prev_today.gamma_flip if prev_today else None),
        call_wall=round(float(opt_sum.call_wall), 2) if (opt_sum and opt_sum.call_wall is not None) else (prev_today.call_wall if prev_today else None),
        put_wall=round(float(opt_sum.put_wall), 2) if (opt_sum and opt_sum.put_wall is not None) else (prev_today.put_wall if prev_today else None),
        front_atm_iv=round(float(opt_sum.front_atm_iv), 2) if (opt_sum and opt_sum.front_atm_iv is not None) else (prev_today.front_atm_iv if prev_today else None),
        finra_short_vol_pct=latest_short_pct if latest_short_pct is not None else (prev_today.finra_short_vol_pct if prev_today else None),
        pcr_oi=round(float(opt_sum.put_call_oi_ratio), 3) if (opt_sum and opt_sum.put_call_oi_ratio is not None) else (prev_today.pcr_oi if prev_today else None),
    )

    ordered_rows = [by_date[k] for k in sorted(by_date.keys())][-365:]
    snap = HistorySnapshot(
        _meta=ProvenanceMeta(
            source="Daily Regime Ledger (Derived from market, sotp, options & market_structure)",
            source_url=f"/data/{ticker.lower()}/history.json",
            fetched_at=utc_now_iso(),
            formula_notes=(
                "Backfilled historical dates include verified OHLCV close & FINRA RegSHO short-vol % only; "
                "options GEX/IV & SOTP floor remain null until observed on live ingest dates."
            ),
            status="LIVE",
        ),
        data=ordered_rows,
    )
    sm.write_model(target, snap)
    return snap


def compute_and_cache_strike_oi_deltas(
    cache_dir: Path,
    ticker: str,
    asof_date: str,
    options_snap: OptionsSnapshot,
    top_n: int = 12,
) -> None:
    """Persist rolling 2-day strike OI snapshots outside public/data and populate compact top_oi_deltas."""
    if not options_snap.data or not options_snap.data.contracts:
        return

    agg: dict[str, int] = {}
    for c in options_snap.data.contracts:
        key = f"{c.strike:g}|{c.option_type}"
        agg[key] = agg.get(key, 0) + int(c.open_interest)

    cache_dir.mkdir(parents=True, exist_ok=True)
    cache_path = cache_dir / f"{ticker.lower()}.json"
    history_map: dict[str, dict[str, int]] = {}
    if cache_path.exists():
        try:
            loaded = json.loads(cache_path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                for dt_k, oi_dict in loaded.items():
                    if isinstance(dt_k, str) and isinstance(oi_dict, dict):
                        history_map[dt_k] = {str(k): int(v) for k, v in oi_dict.items()}
        except Exception:
            history_map = {}

    history_map[asof_date] = agg
    kept_dates = sorted(history_map.keys())[-2:]
    pruned_cache = {dt: history_map[dt] for dt in kept_dates}
    atomic_write_json(cache_path, pruned_cache)

    if len(kept_dates) < 2:
        options_snap.data.oi_delta_prev_date = None
        options_snap.data.oi_delta_curr_date = asof_date
        options_snap.data.top_oi_deltas = []
        return

    prev_date = kept_dates[-2]
    curr_date = kept_dates[-1]
    prev_oi_map = pruned_cache.get(prev_date, {})
    curr_oi_map = pruned_cache.get(curr_date, {})

    deltas: list[StrikeOiDelta] = []
    for k in set(prev_oi_map.keys()) | set(curr_oi_map.keys()):
        parts = k.split("|")
        if len(parts) != 2 or parts[1] not in ("call", "put"):
            continue
        p_oi = int(prev_oi_map.get(k, 0))
        c_oi = int(curr_oi_map.get(k, 0))
        d_oi = c_oi - p_oi
        if d_oi == 0:
            continue
        deltas.append(
            StrikeOiDelta(
                strike=float(parts[0]),
                option_type=parts[1],  # type: ignore[arg-type]
                prev_oi=p_oi,
                curr_oi=c_oi,
                delta_oi=d_oi,
                delta_pct=round((d_oi / p_oi) * 100.0, 2) if p_oi > 0 else None,
            )
        )

    deltas.sort(key=lambda r: abs(r.delta_oi), reverse=True)
    options_snap.data.oi_delta_prev_date = prev_date
    options_snap.data.oi_delta_curr_date = curr_date
    options_snap.data.top_oi_deltas = deltas[:top_n]
