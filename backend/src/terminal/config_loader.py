"""Loads and validates ticker-agnostic manifest configs from config/tickers/."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Optional

from .models import TickerManifest


def default_repo_root() -> Path:
    return Path(__file__).resolve().parents[3]


def load_ticker_manifest(ticker: str, config_dir: Optional[Path] = None) -> TickerManifest:
    base = config_dir or (default_repo_root() / "config" / "tickers")
    path = base / f"{ticker.lower()}.json"
    if not path.exists():
        raise FileNotFoundError(f"Ticker manifest not found: {path}")
    data = json.loads(path.read_text(encoding="utf-8"))
    return TickerManifest.model_validate(data)


def load_all_manifests(config_dir: Optional[Path] = None) -> list[TickerManifest]:
    base = config_dir or (default_repo_root() / "config" / "tickers")
    manifests: list[TickerManifest] = []
    if not base.exists():
        return manifests
    for file_path in sorted(base.glob("*.json")):
        data = json.loads(file_path.read_text(encoding="utf-8"))
        manifests.append(TickerManifest.model_validate(data))
    # Sort default flagship first, then alphabetical
    manifests.sort(key=lambda m: (not m.default_flagship, m.ticker))
    return manifests
