"""Optional $0 Discord/Telegram webhook alert evaluator & dispatcher."""

from __future__ import annotations

import argparse
import os
from pathlib import Path
from typing import Any, Optional

import httpx

from .config_loader import default_repo_root, load_all_manifests, load_ticker_manifest
from .storage import atomic_write_json, utc_now_iso


WATCHED_FORMS = {"8-K", "8-K/A", "10-Q", "10-Q/A", "10-K", "10-K/A", "4"}
PROXIMITY_PCT_THRESHOLD = 2.0


def _load_json(path: Path) -> Optional[dict[str, Any]]:
    if not path.exists():
        return None
    try:
        import json

        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else None
    except Exception:
        return None


def evaluate_ticker_alerts(
    ticker: str,
    data_dir: Path,
    prev_state: Optional[dict[str, Any]] = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Evaluate new SEC filings, GEX sign flips, and <=2% key-level crosses for one ticker."""
    upper = ticker.upper()
    tdir = data_dir / ticker.lower()
    state = dict(prev_state or {})
    alerts: list[dict[str, Any]] = []

    fundamentals = _load_json(tdir / "fundamentals.json") or {}
    market = _load_json(tdir / "market.json") or {}
    sotp = _load_json(tdir / "sotp.json") or {}
    options = _load_json(tdir / "options.json") or {}
    history = _load_json(tdir / "history.json") or {}

    f_data = fundamentals.get("data") or {}
    m_data = market.get("data") or {}
    s_data = sotp.get("data") or {}
    o_data = options.get("data") or {}
    h_rows = history.get("data") if isinstance(history.get("data"), list) else []

    # 1. SEC 8-K / 10-Q / 10-K / Form 4 new filings check
    filings = f_data.get("filings") if isinstance(f_data.get("filings"), list) else []
    watched_filings = [f for f in filings if isinstance(f, dict) and str(f.get("form") or "") in WATCHED_FORMS]
    current_accs = [str(f.get("accession") or "") for f in watched_filings if f.get("accession")]

    had_seen_key = "seen_accessions" in state and isinstance(state.get("seen_accessions"), list)
    seen_set = set(state.get("seen_accessions") or [])
    if had_seen_key:
        for f in watched_filings:
            acc = str(f.get("accession") or "")
            if acc and acc not in seen_set:
                alerts.append(
                    {
                        "ticker": upper,
                        "kind": "NEW_FILING",
                        "title": f"{upper}: New SEC Form {f.get('form')} ({f.get('filing_date')})",
                        "detail": f"Accession {acc} · {f.get('edgar_url')}",
                        "url": f.get("edgar_url"),
                    }
                )
    merged_seen = list(dict.fromkeys(current_accs + list(seen_set)))[:100]
    state["seen_accessions"] = merged_seen

    # 2. Net GEX Sign Flip check across last two non-null ledger observations
    gex_rows = [r for r in h_rows if isinstance(r, dict) and r.get("net_gex") is not None]
    last_flip_date = state.get("last_gex_flip_date")
    if len(gex_rows) >= 2:
        prev_row, curr_row = gex_rows[-2], gex_rows[-1]
        prev_gex = float(prev_row["net_gex"])
        curr_gex = float(curr_row["net_gex"])
        curr_date = str(curr_row.get("date") or "")
        flipped = (prev_gex < 0 <= curr_gex) or (prev_gex >= 0 > curr_gex)
        if flipped and curr_date and curr_date != last_flip_date:
            direction = "SHORT -> LONG GAMMA (+)" if curr_gex >= 0 else "LONG -> SHORT GAMMA (-)"
            alerts.append(
                {
                    "ticker": upper,
                    "kind": "GEX_FLIP",
                    "title": f"{upper}: Net Dealer GEX Sign Flip ({direction})",
                    "detail": (
                        f"GEX shifted from ${prev_gex / 1e6:,.1f}M ({prev_row.get('date')}) "
                        f"to ${curr_gex / 1e6:,.1f}M ({curr_date})."
                    ),
                }
            )
            state["last_gex_flip_date"] = curr_date

    # 3. Spot proximity <= 2% to SOTP Floor, Call Wall, or Put Wall
    spot = None
    if isinstance(m_data.get("quote"), dict) and m_data["quote"].get("price") is not None:
        spot = float(m_data["quote"]["price"])
    asof_date = str(h_rows[-1].get("date") if h_rows and isinstance(h_rows[-1], dict) else utc_now_iso()[:10])
    notified_levels = state.get("notified_levels") if isinstance(state.get("notified_levels"), dict) else {}

    if spot and spot > 0:
        levels: list[tuple[str, Optional[float]]] = [
            ("SOTP_FLOOR", float(s_data["sotp_floor_pro_forma_par"]) if s_data.get("sotp_floor_pro_forma_par") else None),
            (
                "CALL_WALL",
                float(o_data["summary"]["call_wall"])
                if isinstance(o_data.get("summary"), dict) and o_data["summary"].get("call_wall")
                else None,
            ),
            (
                "PUT_WALL",
                float(o_data["summary"]["put_wall"])
                if isinstance(o_data.get("summary"), dict) and o_data["summary"].get("put_wall")
                else None,
            ),
        ]
        for lvl_name, lvl_val in levels:
            if not lvl_val or lvl_val <= 0:
                continue
            dist_pct = abs(spot - lvl_val) / lvl_val * 100.0
            if dist_pct <= PROXIMITY_PCT_THRESHOLD and notified_levels.get(lvl_name) != asof_date:
                signed_pct = (spot - lvl_val) / lvl_val * 100.0
                alerts.append(
                    {
                        "ticker": upper,
                        "kind": "LEVEL_PROXIMITY",
                        "title": f"{upper}: Spot Within {dist_pct:.2f}% of {lvl_name.replace('_', ' ').title()}",
                        "detail": f"Spot ${spot:.2f} vs {lvl_name.replace('_', ' ')} ${lvl_val:.2f} ({signed_pct:+.2f}%).",
                    }
                )
                notified_levels[lvl_name] = asof_date

    state["notified_levels"] = notified_levels
    return alerts, state


def format_alert_message(alerts: list[dict[str, Any]]) -> str:
    lines = ["**Institutional $0 Terminal Alert**"]
    for a in alerts[:12]:
        lines.append(f"• **{a['title']}** — {a['detail']}")
    if len(alerts) > 12:
        lines.append(f"...and {len(alerts) - 12} more alerts.")
    return "\n".join(lines)[:1900]


def dispatch_alerts(
    data_dir: Path,
    tickers: list[str],
    dry_run: bool = False,
    timeout: float = 15.0,
) -> int:
    """Evaluate alerts across tickers, persist state, and optionally post to ALERT_WEBHOOK_URL."""
    webhook_url = os.environ.get("ALERT_WEBHOOK_URL", "").strip()
    if not webhook_url and not dry_run:
        print("ALERT_WEBHOOK_URL not configured; skipping webhook dispatch.")
        return 0

    state_path = data_dir / ".alert_state.json"
    all_state = _load_json(state_path) or {}
    all_alerts: list[dict[str, Any]] = []

    for tk in tickers:
        prev_t = all_state.get(tk.upper()) if isinstance(all_state.get(tk.upper()), dict) else None
        t_alerts, next_t_state = evaluate_ticker_alerts(tk, data_dir, prev_t)
        all_state[tk.upper()] = next_t_state
        all_alerts.extend(t_alerts)

    atomic_write_json(state_path, all_state)

    if not all_alerts:
        print("No alert triggers fired.")
        return 0

    msg = format_alert_message(all_alerts)
    if dry_run:
        print(f"[DRY RUN] {len(all_alerts)} alert(s) would be dispatched:\n{msg}")
        return 0

    chat_id = os.environ.get("ALERT_TELEGRAM_CHAT_ID", "").strip()
    if "api.telegram.org/bot" in webhook_url:
        payload: dict[str, Any] = {"text": msg}
        if chat_id:
            payload["chat_id"] = chat_id
    elif "discord.com/api/webhooks" in webhook_url or "discordapp.com/api/webhooks" in webhook_url:
        payload = {"content": msg}
    else:
        payload = {"text": msg, "content": msg, "alerts": all_alerts}

    resp = httpx.post(webhook_url, json=payload, timeout=timeout)
    resp.raise_for_status()
    print(f"Dispatched {len(all_alerts)} alert(s) via webhook.")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Evaluate and dispatch optional $0 webhook alerts.")
    parser.add_argument("--ticker", type=str, help="Ticker symbol (e.g. GME)")
    parser.add_argument("--all", action="store_true", help="Evaluate all configured tickers")
    parser.add_argument("--dry-run", action="store_true", help="Print alerts without HTTP post")
    parser.add_argument("--repo-root", type=Path, default=None)
    args = parser.parse_args()

    repo_root = args.repo_root or default_repo_root()
    config_dir = repo_root / "config" / "tickers"
    data_dir = repo_root / "public" / "data"
    if args.all:
        tickers = [m.ticker for m in load_all_manifests(config_dir)]
    elif args.ticker:
        tickers = [load_ticker_manifest(args.ticker, config_dir).ticker]
    else:
        parser.error("Provide --ticker <SYMBOL> or --all")
        return 2
    return dispatch_alerts(data_dir, tickers, dry_run=args.dry_run)


if __name__ == "__main__":
    raise SystemExit(main())
