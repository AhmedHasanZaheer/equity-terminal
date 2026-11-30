"""Strict Pydantic v2 schemas for ticker manifests and data snapshots."""

from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, ConfigDict, Field


StatusType = Literal["LIVE", "STALE", "UNAVAILABLE"]


class ProvenanceMeta(BaseModel):
    """Verifiable provenance metadata attached to every snapshot and feed."""

    model_config = ConfigDict(populate_by_name=True)

    source: str
    source_url: str
    fetched_at: str
    filing_accession: Optional[str] = None
    formula_notes: Optional[str] = None
    status: StatusType = "LIVE"
    stale_reason: Optional[str] = None
    last_attempted_at: Optional[str] = None


# ---------------------------------------------------------------------------
# Ticker Manifest Schemas (config/tickers/<ticker>.json)
# ---------------------------------------------------------------------------


class LiveAssetConfig(BaseModel):
    id: str
    label: str
    asset_type: Literal["equity", "crypto"]
    quote_symbol: str
    units_fallback: float
    carrying_fallback_usd: Optional[float] = None
    xbrl_carrying_tag: Optional[str] = None
    xbrl_units_tag: Optional[str] = None
    filing_accession: Optional[str] = None
    notes: Optional[str] = None


class DebtItemConfig(BaseModel):
    id: str
    label: str
    xbrl_tags: list[str]
    par_value_usd: Optional[float] = None
    carrying_value_fallback_usd: Optional[float] = None
    post_filing_adjustment_usd: float = 0.0
    post_filing_carrying_adjustment_usd: Optional[float] = None
    coupon_pct: Optional[float] = None
    maturity_date: Optional[str] = None
    put_date: Optional[str] = None
    call_date: Optional[str] = None
    conversion_rate: Optional[float] = None
    conversion_price: Optional[float] = None
    cusip_or_ref: Optional[str] = None
    edgar_url: Optional[str] = None
    post_filing_note: Optional[str] = None
    filing_accession: Optional[str] = None


class OpCoConfig(BaseModel):
    label: str
    metric: Literal["operating_income_ttm", "ebitda_ttm", "revenue_ttm"] = "operating_income_ttm"
    default_multiple: float = 8.0
    min_multiple: float = 0.0
    max_multiple: float = 25.0
    liquidation_floor_multiple: float = 0.0


class ShareCountConfig(BaseModel):
    dei_tag: str = "EntityCommonStockSharesOutstanding"
    basic_tag: str = "CommonStockSharesOutstanding"
    diluted_tag: str = "WeightedAverageNumberOfDilutedSharesOutstanding"


class SotpConfig(BaseModel):
    cash_tags: list[str]
    marketable_securities_tags: list[str]
    post_filing_cash_adjustment_usd: float = 0.0
    post_filing_cash_note: Optional[str] = None
    default_capital_structure: Literal["pro_forma", "reported", "diluted"] = "pro_forma"
    live_assets: list[LiveAssetConfig] = Field(default_factory=list)
    debt_items: list[DebtItemConfig] = Field(default_factory=list)
    opco: OpCoConfig
    share_count: ShareCountConfig = Field(default_factory=ShareCountConfig)


class RevenueSegmentConfig(BaseModel):
    name: str
    revenue_usd: float
    period_label: str
    filing_accession: Optional[str] = None


class ThesisMatrix(BaseModel):
    bull: list[str] = Field(default_factory=list)
    bear: list[str] = Field(default_factory=list)


class NaicsBenchmarkItem(BaseModel):
    metric: str
    peer_median: str
    peer_range: str
    note: str


class SectorKpiConfig(BaseModel):
    id: str
    label: str
    formula_key: str
    benchmark_range: str
    naics_reference: str
    format: Literal["percent", "currency", "multiple", "number"] = "percent"
    higher_is_better: bool = True


class EarningsEventConfig(BaseModel):
    next_earnings_date: Optional[str] = None
    fiscal_quarter_label: Optional[str] = None
    consensus_eps: Optional[float] = None
    consensus_revenue_usd: Optional[float] = None
    source_note: Optional[str] = None


class AnalystCallItem(BaseModel):
    firm: str
    rating: str
    target_usd: Optional[float] = None
    date: str
    note: str


class AnalystCoverageConfig(BaseModel):
    consensus_rating: str
    target_mean_usd: Optional[float] = None
    target_low_usd: Optional[float] = None
    target_high_usd: Optional[float] = None
    analyst_count: Optional[int] = None
    notable_calls: list[AnalystCallItem] = Field(default_factory=list)
    source: str
    source_url: Optional[str] = None
    updated_at: str


class SupplyChainFactor(BaseModel):
    category: str
    exposure_level: Literal["SHIELDED", "LOW", "MODERATE", "HIGH"]
    detail: str
    source: str


class VendorDependencyItem(BaseModel):
    name: str
    role: str
    concentration_risk: Literal["LOW", "MODERATE", "HIGH"]
    region: str
    source: str


class FootprintMetricItem(BaseModel):
    label: str
    value: str
    note: str
    source: str


class DrsDisclosureConfig(BaseModel):
    shares: float
    as_of_filing: str
    filed_date: str
    accession: str
    note: Optional[str] = None


class SupplyChainShieldConfig(BaseModel):
    title: str
    summary: str
    factors: list[SupplyChainFactor] = Field(default_factory=list)
    vendors: list[VendorDependencyItem] = Field(default_factory=list)
    footprint_metrics: list[FootprintMetricItem] = Field(default_factory=list)
    source_url: Optional[str] = None
    updated_at: str


class TickerManifest(BaseModel):
    ticker: str
    name: str
    exchange: str
    cik: str
    sic: str
    naics: str
    naics_label: str
    sector: str
    default_flagship: bool = False
    common_cusip: Optional[str] = None
    drs_disclosure: Optional[DrsDisclosureConfig] = None
    description: str = ""
    sotp: SotpConfig
    revenue_segments: list[RevenueSegmentConfig] = Field(default_factory=list)
    thesis: Optional[ThesisMatrix] = None
    naics_benchmarks: list[NaicsBenchmarkItem] = Field(default_factory=list)
    sector_kpis: list[SectorKpiConfig] = Field(default_factory=list)
    earnings: Optional[EarningsEventConfig] = None
    analyst_coverage: Optional[AnalystCoverageConfig] = None
    supply_chain_shield: Optional[SupplyChainShieldConfig] = None


class ManifestSnapshot(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    meta: ProvenanceMeta = Field(alias="_meta")
    manifest: TickerManifest


# ---------------------------------------------------------------------------
# Market Snapshot (public/data/<ticker>/market.json)
# ---------------------------------------------------------------------------


class QuoteData(BaseModel):
    price: float
    previous_close: Optional[float] = None
    change: Optional[float] = None
    change_pct: Optional[float] = None
    open: Optional[float] = None
    day_high: Optional[float] = None
    day_low: Optional[float] = None
    volume: Optional[int] = None
    avg_volume: Optional[int] = None
    market_cap: Optional[float] = None
    fifty_two_week_high: Optional[float] = None
    fifty_two_week_low: Optional[float] = None
    dividend_yield: float = 0.0
    currency: str = "USD"
    market_state: Optional[str] = None


class OhlcvBar(BaseModel):
    time: str
    open: float
    high: float
    low: float
    close: float
    volume: int


class LiveAssetQuote(BaseModel):
    id: str
    label: str
    asset_type: Literal["equity", "crypto"]
    quote_symbol: str
    price: float
    previous_close: Optional[float] = None
    change_pct: Optional[float] = None
    source: str
    source_url: str
    fetched_at: str


class RateObservation(BaseModel):
    series_id: str
    label: str
    rate_pct: float
    rate_decimal: float
    observation_date: str
    source_url: str


class BenchmarkPoint(BaseModel):
    time: str
    close: float


class EarningsSurpriseRow(BaseModel):
    quarter: str
    eps_actual: Optional[float] = None
    eps_estimate: Optional[float] = None
    eps_diff: Optional[float] = None
    surprise_pct: Optional[float] = None


class MarketPayload(BaseModel):
    ticker: str
    quote: QuoteData
    history: list[OhlcvBar]
    benchmark_symbol: str = "SPY"
    benchmark_history: list[BenchmarkPoint] = Field(default_factory=list)
    earnings_history: list[EarningsSurpriseRow] = Field(default_factory=list)
    live_assets: dict[str, LiveAssetQuote] = Field(default_factory=dict)
    risk_free_rate: RateObservation
    treasury_10y: Optional[RateObservation] = None


class MarketSnapshot(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    meta: ProvenanceMeta = Field(alias="_meta")
    data: Optional[MarketPayload] = None


# ---------------------------------------------------------------------------
# Fundamentals Snapshot (public/data/<ticker>/fundamentals.json)
# ---------------------------------------------------------------------------


class XbrlFactPoint(BaseModel):
    tag: str
    value: float
    unit: str
    end: str
    start: Optional[str] = None
    form: str
    filed: str
    accession: str
    frame: Optional[str] = None


class PeriodStatementRow(BaseModel):
    period_end: str
    fiscal_period: str
    form: str
    filed: str
    accession: str
    revenue: Optional[float] = None
    gross_profit: Optional[float] = None
    operating_income: Optional[float] = None
    net_income: Optional[float] = None
    sga_expense: Optional[float] = None
    cash_and_equivalents: Optional[float] = None
    marketable_securities: Optional[float] = None
    equity_investments: Optional[float] = None
    crypto_units: Optional[float] = None
    crypto_carrying_value: Optional[float] = None
    total_debt: Optional[float] = None
    total_assets: Optional[float] = None
    total_liabilities: Optional[float] = None
    stockholders_equity: Optional[float] = None
    basic_shares: Optional[float] = None
    diluted_shares: Optional[float] = None


class SecFilingRecord(BaseModel):
    accession: str
    form: str
    filing_date: str
    report_date: Optional[str] = None
    primary_document: str
    description: str
    edgar_url: str


class InsiderTransaction(BaseModel):
    filing_date: str
    transaction_date: str
    accession: str
    owner_name: str
    owner_title: str
    is_director: bool = False
    is_officer: bool = False
    is_ten_percent: bool = False
    transaction_code: str
    acquired_disposed: Literal["A", "D"]
    shares: float
    price_per_share: Optional[float] = None
    notional_usd: Optional[float] = None
    shares_owned_after: Optional[float] = None
    edgar_url: str


class FundamentalsPayload(BaseModel):
    ticker: str
    cik: str
    entity_name: str
    sic: Optional[str] = None
    sic_description: Optional[str] = None
    dei_shares: Optional[XbrlFactPoint] = None
    ttm_operating_cash_flow_usd: Optional[float] = None
    ttm_capex_usd: Optional[float] = None
    ttm_fcf_usd: Optional[float] = None
    latest_facts: dict[str, XbrlFactPoint] = Field(default_factory=dict)
    quarterly_statements: list[PeriodStatementRow] = Field(default_factory=list)
    annual_statements: list[PeriodStatementRow] = Field(default_factory=list)
    filings: list[SecFilingRecord] = Field(default_factory=list)
    insider_transactions: list[InsiderTransaction] = Field(default_factory=list)


class FundamentalsSnapshot(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    meta: ProvenanceMeta = Field(alias="_meta")
    data: Optional[FundamentalsPayload] = None


# ---------------------------------------------------------------------------
# SOTP Snapshot (public/data/<ticker>/sotp.json)
# ---------------------------------------------------------------------------


class SotpComponentItem(BaseModel):
    id: str
    label: str
    category: Literal["cash", "marketable_securities", "equity_stake", "crypto", "opco"]
    units: Optional[float] = None
    unit_label: Optional[str] = None
    live_price: Optional[float] = None
    mtm_value_usd: float
    carrying_value_usd: float
    mtm_per_share: float
    carrying_per_share: float
    xbrl_tag: Optional[str] = None
    filing_accession: Optional[str] = None
    quote_symbol: Optional[str] = None
    notes: Optional[str] = None


class SotpDebtLine(BaseModel):
    id: str
    label: str
    par_value_usd: float
    adjusted_par_value_usd: float
    carrying_value_usd: float
    post_filing_adjustment_usd: float = 0.0
    adjusted_value_usd: float
    coupon_pct: Optional[float] = None
    maturity_date: Optional[str] = None
    put_date: Optional[str] = None
    call_date: Optional[str] = None
    conversion_rate: Optional[float] = None
    conversion_price: Optional[float] = None
    conversion_status: Literal["CONVERTED", "OTM_DEBT", "NON_CONVERTIBLE"] = "NON_CONVERTIBLE"
    if_converted_shares: float = 0.0
    cusip_or_ref: Optional[str] = None
    edgar_url: Optional[str] = None
    post_filing_note: Optional[str] = None
    xbrl_tag: Optional[str] = None
    filing_accession: Optional[str] = None


class SankeyNode(BaseModel):
    name: str


class SankeyLink(BaseModel):
    source: str
    target: str
    value: float


class SensitivityGrid(BaseModel):
    row_label: str
    col_label: str
    row_values: list[float]
    col_values: list[float]
    matrix: list[list[float]]


class EvaluatedSectorKpi(BaseModel):
    id: str
    label: str
    value: Optional[float] = None
    benchmark_range: str
    naics_reference: str
    format: Literal["percent", "currency", "multiple", "number"]
    higher_is_better: bool = True


class SotpPayload(BaseModel):
    ticker: str
    spot_price: float
    shares_basis: str
    shares_count: float
    dei_shares: Optional[float] = None
    basic_shares: Optional[float] = None
    diluted_shares: Optional[float] = None
    if_converted_shares: Optional[float] = None
    default_capital_structure: Literal["pro_forma", "reported", "diluted"] = "pro_forma"
    post_filing_cash_adjustment_usd: float = 0.0
    post_filing_cash_note: Optional[str] = None
    opco_metric_name: str
    opco_metric_ttm_usd: float
    opco_default_multiple: float
    opco_min_multiple: float
    opco_max_multiple: float
    gross_assets_mtm_usd: float
    gross_assets_carrying_usd: float
    total_debt_par_usd: float
    total_debt_adjusted_par_usd: float
    total_debt_carrying_usd: float
    total_debt_adjusted_usd: float
    net_equity_mtm_usd: float
    net_equity_carrying_usd: float
    sotp_floor_mtm: float
    sotp_floor_carrying: float
    sotp_floor_post_exchange: float
    sotp_floor_pro_forma_par: float
    sotp_floor_pro_forma_carrying: float
    sotp_floor_reported_par: float
    sotp_floor_if_converted: float
    margin_of_safety_pct: float
    components: list[SotpComponentItem]
    debt_items: list[SotpDebtLine]
    sankey_nodes: list[SankeyNode]
    sankey_links: list[SankeyLink]
    sensitivity_grid: SensitivityGrid
    sector_kpis: list[EvaluatedSectorKpi] = Field(default_factory=list)
    revenue_segments: list[RevenueSegmentConfig] = Field(default_factory=list)
    thesis: Optional[ThesisMatrix] = None
    naics_benchmarks: list[NaicsBenchmarkItem] = Field(default_factory=list)


class SotpSnapshot(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    meta: ProvenanceMeta = Field(alias="_meta")
    data: Optional[SotpPayload] = None


# ---------------------------------------------------------------------------
# Options & GEX Snapshot (public/data/<ticker>/options.json)
# ---------------------------------------------------------------------------


class OptionContractRecord(BaseModel):
    contract_symbol: str
    expiration: str
    dte: int
    dte_years: float
    option_type: Literal["call", "put"]
    strike: float
    bid: float
    ask: float
    mid: float
    last_price: float
    mark: float
    volume: int
    open_interest: int
    iv: float
    iv_source: Literal["yfinance", "bsm_solved"]
    delta: float
    gamma: float
    theta: float
    vega: float
    rho: float
    vanna: float
    charm: float
    gex_usd: float
    vanna_exposure_usd: float
    charm_exposure_usd: float


class StrikeExposure(BaseModel):
    strike: float
    call_oi: int
    put_oi: int
    call_volume: int
    put_volume: int
    call_gex_usd: float
    put_gex_usd: float
    net_gex_usd: float
    net_vanna_usd: float
    net_charm_usd: float


class BucketPositioning(BaseModel):
    bucket: Literal["all", "dte_0_7", "dte_0_30", "monthly", "leaps"]
    label: str
    contract_count: int
    total_call_oi: int
    total_put_oi: int
    total_call_vol: int
    total_put_vol: int
    net_gex_usd: float
    net_vanna_usd: float
    net_charm_usd: float
    zero_gamma_flip: Optional[float] = None
    call_wall: Optional[float] = None
    put_wall: Optional[float] = None
    max_pain: Optional[float] = None
    by_strike: list[StrikeExposure]


class SkewPoint(BaseModel):
    strike: float
    moneyness: float
    call_iv: Optional[float] = None
    put_iv: Optional[float] = None
    avg_iv: float


class TermStructurePoint(BaseModel):
    expiration: str
    dte: int
    atm_iv: float
    call_25d_iv: Optional[float] = None
    put_25d_iv: Optional[float] = None
    expected_move_usd: float
    expected_move_pct: float
    total_oi: int


class Surface3DData(BaseModel):
    spot: float
    moneyness_grid: list[float]
    strike_grid: list[float]
    dte_grid: list[int]
    expirations: list[str]
    iv_matrix: list[list[float]]
    gex_matrix: list[list[float]]
    vanna_matrix: list[list[float]]


class OptionsSummary(BaseModel):
    spot: float
    risk_free_rate: float
    dividend_yield: float
    front_expiry: Optional[str] = None
    front_dte: Optional[int] = None
    front_atm_iv: Optional[float] = None
    expected_move_usd: Optional[float] = None
    expected_move_pct: Optional[float] = None
    net_gex_total_usd: float
    net_vanna_total_usd: float
    net_charm_total_usd: float
    zero_gamma_flip: Optional[float] = None
    call_wall: Optional[float] = None
    put_wall: Optional[float] = None
    max_pain: Optional[float] = None
    total_call_oi: int
    total_put_oi: int
    total_call_vol: int
    total_put_vol: int
    put_call_oi_ratio: Optional[float] = None
    put_call_vol_ratio: Optional[float] = None


class StrikeOiDelta(BaseModel):
    strike: float
    option_type: Literal["call", "put"]
    prev_oi: int
    curr_oi: int
    delta_oi: int
    delta_pct: Optional[float] = None


class OptionsPayload(BaseModel):
    ticker: str
    expirations: list[str]
    summary: OptionsSummary
    buckets: dict[str, BucketPositioning]
    iv_skew: list[SkewPoint]
    term_structure: list[TermStructurePoint]
    surface_3d: Surface3DData
    contracts: list[OptionContractRecord]
    oi_delta_prev_date: Optional[str] = None
    oi_delta_curr_date: Optional[str] = None
    top_oi_deltas: list[StrikeOiDelta] = Field(default_factory=list)


class OptionsSnapshot(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    meta: ProvenanceMeta = Field(alias="_meta")
    data: Optional[OptionsPayload] = None


# ---------------------------------------------------------------------------
# Market Structure Snapshot (public/data/<ticker>/market_structure.json)
# ---------------------------------------------------------------------------


class ShortVolumeDay(BaseModel):
    date: str
    short_volume: float
    short_exempt_volume: float
    total_volume: float
    short_pct: float
    market: str


class ShortVolumeSection(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    meta: ProvenanceMeta = Field(alias="_meta")
    days: list[ShortVolumeDay] = Field(default_factory=list)


class AtsWeeklySummary(BaseModel):
    week_start_date: str
    total_shares: int
    total_trades: int
    total_notional_usd: Optional[float] = None
    tier: Optional[str] = None


class AtsVenueRow(BaseModel):
    week_start_date: str
    mpid: str
    market_participant_name: str
    total_shares: int
    total_trades: int
    share_of_ats_pct: Optional[float] = None


class AtsSection(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    meta: ProvenanceMeta = Field(alias="_meta")
    weekly_totals: list[AtsWeeklySummary] = Field(default_factory=list)
    venue_breakdown: list[AtsVenueRow] = Field(default_factory=list)


class FtdRecord(BaseModel):
    settlement_date: str
    cusip: str
    symbol: str
    quantity: int
    price: float
    notional_usd: float
    description: str


class FtdSection(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    meta: ProvenanceMeta = Field(alias="_meta")
    records: list[FtdRecord] = Field(default_factory=list)


class OccFlexRecord(BaseModel):
    report_date: str
    raw_symbol: str
    root_symbol: str
    style: Literal["American", "European", "Cash-Settled"]
    option_type: Literal["C", "P"]
    expiration: str
    strike: float
    mark_price: float
    open_interest: int
    notional_oi_usd: float
    paired_combo_id: Optional[str] = None


class OccFlexSection(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    meta: ProvenanceMeta = Field(alias="_meta")
    report_date: Optional[str] = None
    records: list[OccFlexRecord] = Field(default_factory=list)


class ShortInterestSection(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    meta: ProvenanceMeta = Field(alias="_meta")
    shares_short: Optional[int] = None
    short_pct_float: Optional[float] = None
    days_to_cover: Optional[float] = None
    settlement_date: Optional[str] = None
    float_shares: Optional[int] = None
    held_pct_insiders: Optional[float] = None
    held_pct_institutions: Optional[float] = None


class InstitutionalHolderRow(BaseModel):
    holder: str
    shares: int
    pct_held: Optional[float] = None
    value_usd: Optional[float] = None
    pct_change: Optional[float] = None
    date_reported: Optional[str] = None


class InstitutionalHoldersSection(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    meta: ProvenanceMeta = Field(alias="_meta")
    institutional: list[InstitutionalHolderRow] = Field(default_factory=list)
    mutual_funds: list[InstitutionalHolderRow] = Field(default_factory=list)


class MarketStructurePayload(BaseModel):
    ticker: str
    short_volume: ShortVolumeSection
    ats_dark_pools: AtsSection
    ftd: FtdSection
    occ_flex: OccFlexSection
    short_interest: Optional[ShortInterestSection] = None
    institutional_holders: Optional[InstitutionalHoldersSection] = None


class MarketStructureSnapshot(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    meta: ProvenanceMeta = Field(alias="_meta")
    data: Optional[MarketStructurePayload] = None


# ---------------------------------------------------------------------------
# News & Corporate Catalyst Timeline (public/data/<ticker>/news.json)
# ---------------------------------------------------------------------------


class CatalystTimelineItem(BaseModel):
    id: str
    published_at: str
    title: str
    tag: Literal["Filing", "Insider", "Earnings", "News"]
    source: str
    url: str
    summary: Optional[str] = None


class NewsSnapshot(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    meta: ProvenanceMeta = Field(alias="_meta")
    data: list[CatalystTimelineItem] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Regime History Ledger (public/data/<ticker>/history.json)
# ---------------------------------------------------------------------------


class HistoryLedgerEntry(BaseModel):
    date: str
    spot: Optional[float] = None
    sotp_floor_pro_forma: Optional[float] = None
    sotp_premium_pct: Optional[float] = None
    net_gex: Optional[float] = None
    gamma_flip: Optional[float] = None
    call_wall: Optional[float] = None
    put_wall: Optional[float] = None
    front_atm_iv: Optional[float] = None
    finra_short_vol_pct: Optional[float] = None
    pcr_oi: Optional[float] = None


class HistorySnapshot(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    meta: ProvenanceMeta = Field(alias="_meta")
    data: list[HistoryLedgerEntry] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Registry Index (public/data/registry.json)
# ---------------------------------------------------------------------------


class RegistryEntry(BaseModel):
    ticker: str
    name: str
    exchange: str
    sector: str
    naics: str
    naics_label: str
    default_flagship: bool = False
    spot_price: Optional[float] = None
    change_pct: Optional[float] = None
    sotp_floor_mtm: Optional[float] = None
    margin_of_safety_pct: Optional[float] = None
    net_gex_total_usd: Optional[float] = None
    front_atm_iv: Optional[float] = None
    finra_short_vol_pct: Optional[float] = None
    short_pct_float: Optional[float] = None
    next_earnings_date: Optional[str] = None
    overall_status: StatusType = "LIVE"
    last_updated: str


class RegistrySnapshot(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    meta: ProvenanceMeta = Field(alias="_meta")
    default_ticker: str
    tickers: list[RegistryEntry]
