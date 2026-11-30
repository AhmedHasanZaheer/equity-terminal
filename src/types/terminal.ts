export type StatusType = "LIVE" | "STALE" | "STALE_FALLBACK" | "UNAVAILABLE";

export interface ProvenanceMeta {
  source: string;
  source_url: string;
  fetched_at: string;
  filing_accession?: string | null;
  formula_notes?: string | null;
  status: StatusType;
  stale_reason?: string | null;
  last_attempted_at?: string | null;
}

export interface LiveAssetConfig {
  id: string;
  label: string;
  asset_type: "equity" | "crypto";
  quote_symbol: string;
  units_fallback: number;
  carrying_fallback_usd?: number | null;
  xbrl_carrying_tag?: string | null;
  xbrl_units_tag?: string | null;
  filing_accession?: string | null;
  notes?: string | null;
}

export interface DebtItemConfig {
  id: string;
  label: string;
  xbrl_tags: string[];
  par_value_usd?: number | null;
  carrying_value_fallback_usd?: number | null;
  post_filing_adjustment_usd: number;
  post_filing_carrying_adjustment_usd?: number | null;
  coupon_pct?: number | null;
  maturity_date?: string | null;
  put_date?: string | null;
  call_date?: string | null;
  conversion_rate?: number | null;
  conversion_price?: number | null;
  conversion_status?: "CONVERTED" | "OTM_DEBT" | "NON_CONVERTIBLE";
  if_converted_shares?: number;
  cusip_or_ref?: string | null;
  edgar_url?: string | null;
  post_filing_note?: string | null;
  filing_accession?: string | null;
}

export interface OpCoConfig {
  label: string;
  metric: "operating_income_ttm" | "ebitda_ttm" | "revenue_ttm";
  default_multiple: number;
  min_multiple: number;
  max_multiple: number;
  liquidation_floor_multiple: number;
}

export interface EarningsEventConfig {
  next_earnings_date?: string | null;
  fiscal_quarter_label?: string | null;
  consensus_eps?: number | null;
  consensus_revenue_usd?: number | null;
  source_note?: string | null;
}

export interface AnalystCallItem {
  firm: string;
  rating: string;
  target_usd?: number | null;
  date: string;
  note: string;
}

export interface AnalystCoverageConfig {
  consensus_rating: string;
  target_mean_usd?: number | null;
  target_low_usd?: number | null;
  target_high_usd?: number | null;
  analyst_count?: number | null;
  notable_calls: AnalystCallItem[];
  source: string;
  source_url?: string | null;
  updated_at: string;
}

export interface SupplyChainFactor {
  category: string;
  exposure_level: "SHIELDED" | "LOW" | "MODERATE" | "HIGH";
  detail: string;
  source: string;
}

export interface VendorDependencyItem {
  name: string;
  role: string;
  concentration_risk: "LOW" | "MODERATE" | "HIGH";
  region: string;
  source: string;
}

export interface FootprintMetricItem {
  label: string;
  value: string;
  note: string;
  source: string;
}

export interface DrsDisclosureConfig {
  shares: number;
  as_of_filing: string;
  filed_date: string;
  accession: string;
  note?: string | null;
}

export interface SupplyChainShieldConfig {
  title: string;
  summary: string;
  factors: SupplyChainFactor[];
  vendors?: VendorDependencyItem[];
  footprint_metrics?: FootprintMetricItem[];
  source_url?: string | null;
  updated_at: string;
}

export interface RevenueSegmentConfig {
  name: string;
  revenue_usd: number;
  period_label: string;
  filing_accession?: string | null;
}

export interface ThesisMatrix {
  bull: string[];
  bear: string[];
}

export interface NaicsBenchmarkItem {
  metric: string;
  peer_median: string;
  peer_range: string;
  note: string;
}

export interface SectorKpiConfig {
  id: string;
  label: string;
  formula_key: string;
  benchmark_range: string;
  naics_reference: string;
  format: "percent" | "currency" | "multiple" | "number";
  higher_is_better: boolean;
}

export interface TickerManifest {
  ticker: string;
  name: string;
  exchange: string;
  cik: string;
  sic: string;
  naics: string;
  naics_label: string;
  sector: string;
  default_flagship: boolean;
  common_cusip?: string | null;
  drs_disclosure?: DrsDisclosureConfig | null;
  description: string;
  sotp: {
    cash_tags: string[];
    marketable_securities_tags: string[];
    post_filing_cash_adjustment_usd?: number;
    post_filing_cash_note?: string | null;
    default_capital_structure?: "pro_forma" | "reported" | "diluted";
    live_assets: LiveAssetConfig[];
    debt_items: DebtItemConfig[];
    opco: OpCoConfig;
    share_count: {
      dei_tag: string;
      basic_tag: string;
      diluted_tag: string;
    };
  };
  revenue_segments?: RevenueSegmentConfig[];
  thesis?: ThesisMatrix | null;
  naics_benchmarks?: NaicsBenchmarkItem[];
  sector_kpis: SectorKpiConfig[];
  earnings?: EarningsEventConfig | null;
  analyst_coverage?: AnalystCoverageConfig | null;
  supply_chain_shield?: SupplyChainShieldConfig | null;
}

export interface ManifestSnapshot {
  _meta: ProvenanceMeta;
  manifest: TickerManifest;
}

export interface QuoteData {
  price: number;
  previous_close?: number | null;
  change?: number | null;
  change_pct?: number | null;
  open?: number | null;
  day_high?: number | null;
  day_low?: number | null;
  volume?: number | null;
  avg_volume?: number | null;
  market_cap?: number | null;
  fifty_two_week_high?: number | null;
  fifty_two_week_low?: number | null;
  dividend_yield: number;
  currency: string;
  market_state?: string | null;
}

export interface OhlcvBar {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface LiveAssetQuote {
  id: string;
  label: string;
  asset_type: "equity" | "crypto";
  quote_symbol: string;
  price: number;
  previous_close?: number | null;
  change_pct?: number | null;
  source: string;
  source_url: string;
  fetched_at: string;
}

export interface RateObservation {
  series_id: string;
  label: string;
  rate_pct: number;
  rate_decimal: number;
  observation_date: string;
  source_url: string;
}

export interface BenchmarkPoint {
  time: string;
  close: number;
}

export interface EarningsSurpriseRow {
  quarter: string;
  eps_actual?: number | null;
  eps_estimate?: number | null;
  eps_diff?: number | null;
  surprise_pct?: number | null;
}

export interface MarketPayload {
  ticker: string;
  quote: QuoteData;
  history: OhlcvBar[];
  benchmark_symbol?: string;
  benchmark_history?: BenchmarkPoint[];
  earnings_history?: EarningsSurpriseRow[];
  live_assets: Record<string, LiveAssetQuote>;
  risk_free_rate: RateObservation;
  treasury_10y?: RateObservation | null;
}

export interface MarketSnapshot {
  _meta: ProvenanceMeta;
  data: MarketPayload | null;
}

export interface XbrlFactPoint {
  tag: string;
  value: number;
  unit: string;
  end: string;
  start?: string | null;
  form: string;
  filed: string;
  accession: string;
  frame?: string | null;
}

export interface PeriodStatementRow {
  period_end: string;
  fiscal_period: string;
  form: string;
  filed: string;
  accession: string;
  revenue?: number | null;
  gross_profit?: number | null;
  operating_income?: number | null;
  net_income?: number | null;
  sga_expense?: number | null;
  cash_and_equivalents?: number | null;
  marketable_securities?: number | null;
  equity_investments?: number | null;
  crypto_units?: number | null;
  crypto_carrying_value?: number | null;
  total_debt?: number | null;
  total_assets?: number | null;
  total_liabilities?: number | null;
  stockholders_equity?: number | null;
  basic_shares?: number | null;
  diluted_shares?: number | null;
}

export interface SecFilingRecord {
  accession: string;
  form: string;
  filing_date: string;
  report_date?: string | null;
  primary_document: string;
  description: string;
  edgar_url: string;
}

export interface InsiderTransaction {
  filing_date: string;
  transaction_date: string;
  accession: string;
  owner_name: string;
  owner_title: string;
  is_director: boolean;
  is_officer: boolean;
  is_ten_percent: boolean;
  transaction_code: string;
  acquired_disposed: "A" | "D";
  shares: number;
  price_per_share?: number | null;
  notional_usd?: number | null;
  shares_owned_after?: number | null;
  edgar_url: string;
}

export interface FundamentalsPayload {
  ticker: string;
  cik: string;
  entity_name: string;
  sic?: string | null;
  sic_description?: string | null;
  dei_shares?: XbrlFactPoint | null;
  ttm_operating_cash_flow_usd?: number | null;
  ttm_capex_usd?: number | null;
  ttm_fcf_usd?: number | null;
  latest_facts: Record<string, XbrlFactPoint>;
  quarterly_statements: PeriodStatementRow[];
  annual_statements: PeriodStatementRow[];
  filings: SecFilingRecord[];
  insider_transactions: InsiderTransaction[];
}

export interface FundamentalsSnapshot {
  _meta: ProvenanceMeta;
  data: FundamentalsPayload | null;
}

export interface SotpComponentItem {
  id: string;
  label: string;
  category: "cash" | "marketable_securities" | "equity_stake" | "crypto" | "opco";
  units?: number | null;
  unit_label?: string | null;
  live_price?: number | null;
  mtm_value_usd: number;
  carrying_value_usd: number;
  mtm_per_share: number;
  carrying_per_share: number;
  xbrl_tag?: string | null;
  filing_accession?: string | null;
  quote_symbol?: string | null;
  notes?: string | null;
}

export interface SotpDebtLine {
  id: string;
  label: string;
  par_value_usd: number;
  adjusted_par_value_usd: number;
  carrying_value_usd: number;
  post_filing_adjustment_usd: number;
  adjusted_value_usd: number;
  coupon_pct?: number | null;
  maturity_date?: string | null;
  put_date?: string | null;
  call_date?: string | null;
  conversion_rate?: number | null;
  conversion_price?: number | null;
  conversion_status?: "CONVERTED" | "OTM_DEBT" | "NON_CONVERTIBLE";
  if_converted_shares?: number;
  cusip_or_ref?: string | null;
  edgar_url?: string | null;
  post_filing_note?: string | null;
  xbrl_tag?: string | null;
  filing_accession?: string | null;
}

export interface SankeyNode {
  name: string;
}

export interface SankeyLink {
  source: string;
  target: string;
  value: number;
}

export interface SensitivityGrid {
  row_label: string;
  col_label: string;
  row_values: number[];
  col_values: number[];
  matrix: number[][];
}

export interface EvaluatedSectorKpi {
  id: string;
  label: string;
  value?: number | null;
  benchmark_range: string;
  naics_reference: string;
  format: "percent" | "currency" | "multiple" | "number";
  higher_is_better: boolean;
}

export interface SotpPayload {
  ticker: string;
  spot_price: number;
  shares_basis: string;
  shares_count: number;
  dei_shares?: number | null;
  basic_shares?: number | null;
  diluted_shares?: number | null;
  if_converted_shares?: number | null;
  default_capital_structure: "pro_forma" | "reported" | "diluted";
  post_filing_cash_adjustment_usd: number;
  post_filing_cash_note?: string | null;
  opco_metric_name: string;
  opco_metric_ttm_usd: number;
  opco_default_multiple: number;
  opco_min_multiple: number;
  opco_max_multiple: number;
  gross_assets_mtm_usd: number;
  gross_assets_carrying_usd: number;
  total_debt_par_usd: number;
  total_debt_adjusted_par_usd: number;
  total_debt_carrying_usd: number;
  total_debt_adjusted_usd: number;
  net_equity_mtm_usd: number;
  net_equity_carrying_usd: number;
  sotp_floor_mtm: number;
  sotp_floor_carrying: number;
  sotp_floor_post_exchange: number;
  sotp_floor_pro_forma_par: number;
  sotp_floor_pro_forma_carrying: number;
  sotp_floor_reported_par: number;
  sotp_floor_if_converted: number;
  margin_of_safety_pct: number;
  components: SotpComponentItem[];
  debt_items: SotpDebtLine[];
  sankey_nodes: SankeyNode[];
  sankey_links: SankeyLink[];
  sensitivity_grid: SensitivityGrid;
  sector_kpis: EvaluatedSectorKpi[];
  revenue_segments: RevenueSegmentConfig[];
  thesis?: ThesisMatrix | null;
  naics_benchmarks: NaicsBenchmarkItem[];
}

export interface SotpSnapshot {
  _meta: ProvenanceMeta;
  data: SotpPayload | null;
}

export interface OptionContractRecord {
  contract_symbol: string;
  expiration: string;
  dte: number;
  dte_years: number;
  option_type: "call" | "put";
  strike: number;
  bid: number;
  ask: number;
  mid: number;
  last_price: number;
  mark: number;
  volume: number;
  open_interest: number;
  iv: number;
  iv_source: "yfinance" | "bsm_solved";
  delta: number;
  gamma: number;
  theta: number;
  vega: number;
  rho: number;
  vanna: number;
  charm: number;
  gex_usd: number;
  vanna_exposure_usd: number;
  charm_exposure_usd: number;
}

export interface StrikeExposure {
  strike: number;
  call_oi: number;
  put_oi: number;
  call_volume: number;
  put_volume: number;
  call_gex_usd: number;
  put_gex_usd: number;
  net_gex_usd: number;
  net_vanna_usd: number;
  net_charm_usd: number;
}

export type BucketKey = "all" | "dte_0_7" | "dte_0_30" | "monthly" | "leaps";

export interface BucketPositioning {
  bucket: BucketKey;
  label: string;
  contract_count: number;
  total_call_oi: number;
  total_put_oi: number;
  total_call_vol: number;
  total_put_vol: number;
  net_gex_usd: number;
  net_vanna_usd: number;
  net_charm_usd: number;
  zero_gamma_flip?: number | null;
  call_wall?: number | null;
  put_wall?: number | null;
  max_pain?: number | null;
  by_strike: StrikeExposure[];
}

export interface SkewPoint {
  strike: number;
  moneyness: number;
  call_iv?: number | null;
  put_iv?: number | null;
  avg_iv: number;
}

export interface TermStructurePoint {
  expiration: string;
  dte: number;
  atm_iv: number;
  call_25d_iv?: number | null;
  put_25d_iv?: number | null;
  expected_move_usd: number;
  expected_move_pct: number;
  total_oi: number;
}

export interface Surface3DData {
  spot: number;
  moneyness_grid: number[];
  strike_grid: number[];
  dte_grid: number[];
  expirations: string[];
  iv_matrix: number[][];
  gex_matrix: number[][];
  vanna_matrix: number[][];
}

export interface OptionsSummary {
  spot: number;
  risk_free_rate: number;
  dividend_yield: number;
  front_expiry?: string | null;
  front_dte?: number | null;
  front_atm_iv?: number | null;
  expected_move_usd?: number | null;
  expected_move_pct?: number | null;
  net_gex_total_usd: number;
  net_vanna_total_usd: number;
  net_charm_total_usd: number;
  zero_gamma_flip?: number | null;
  call_wall?: number | null;
  put_wall?: number | null;
  max_pain?: number | null;
  total_call_oi: number;
  total_put_oi: number;
  total_call_vol: number;
  total_put_vol: number;
  put_call_oi_ratio?: number | null;
  put_call_vol_ratio?: number | null;
}

export interface StrikeOiDelta {
  strike: number;
  option_type: "call" | "put";
  prev_oi: number;
  curr_oi: number;
  delta_oi: number;
  delta_pct?: number | null;
}

export interface OptionsPayload {
  ticker: string;
  expirations: string[];
  summary: OptionsSummary;
  buckets: Record<string, BucketPositioning>;
  iv_skew: list_or_arr<SkewPoint>;
  term_structure: TermStructurePoint[];
  surface_3d: Surface3DData;
  contracts: OptionContractRecord[];
  oi_delta_prev_date?: string | null;
  oi_delta_curr_date?: string | null;
  top_oi_deltas?: StrikeOiDelta[];
}

type list_or_arr<T> = T[];

export interface OptionsSnapshot {
  _meta: ProvenanceMeta;
  data: OptionsPayload | null;
}

export interface ShortVolumeDay {
  date: string;
  short_volume: number;
  short_exempt_volume: number;
  total_volume: number;
  short_pct: number;
  market: string;
}

export interface AtsWeeklySummary {
  week_start_date: string;
  total_shares: number;
  total_trades: number;
  total_notional_usd?: number | null;
  tier?: string | null;
}

export interface AtsVenueRow {
  week_start_date: string;
  mpid: string;
  market_participant_name: string;
  total_shares: number;
  total_trades: number;
  share_of_ats_pct?: number | null;
}

export interface FtdRecord {
  settlement_date: string;
  cusip: string;
  symbol: string;
  quantity: number;
  price: number;
  notional_usd: number;
  description: string;
}

export interface OccFlexRecord {
  report_date: string;
  raw_symbol: string;
  root_symbol: string;
  style: "American" | "European" | "Cash-Settled";
  option_type: "C" | "P";
  expiration: string;
  strike: number;
  mark_price: number;
  open_interest: number;
  notional_oi_usd: number;
  paired_combo_id?: string | null;
}

export interface ShortInterestSection {
  _meta: ProvenanceMeta;
  shares_short?: number | null;
  short_pct_float?: number | null;
  days_to_cover?: number | null;
  settlement_date?: string | null;
  float_shares?: number | null;
  held_pct_insiders?: number | null;
  held_pct_institutions?: number | null;
}

export interface InstitutionalHolderRow {
  holder: string;
  shares: number;
  pct_held?: number | null;
  value_usd?: number | null;
  pct_change?: number | null;
  date_reported?: string | null;
}

export interface InstitutionalHoldersSection {
  _meta: ProvenanceMeta;
  institutional: InstitutionalHolderRow[];
  mutual_funds: InstitutionalHolderRow[];
}

export interface MarketStructurePayload {
  ticker: string;
  short_volume: { _meta: ProvenanceMeta; days: ShortVolumeDay[] };
  ats_dark_pools: {
    _meta: ProvenanceMeta;
    weekly_totals: AtsWeeklySummary[];
    venue_breakdown: AtsVenueRow[];
  };
  ftd: { _meta: ProvenanceMeta; records: FtdRecord[] };
  occ_flex: {
    _meta: ProvenanceMeta;
    report_date?: string | null;
    records: OccFlexRecord[];
  };
  short_interest?: ShortInterestSection | null;
  institutional_holders?: InstitutionalHoldersSection | null;
}

export interface CatalystTimelineItem {
  id: string;
  published_at: string;
  title: string;
  tag: "Filing" | "Insider" | "Earnings" | "News";
  source: string;
  url: string;
  summary?: string | null;
}

export interface NewsSnapshot {
  _meta: ProvenanceMeta;
  data: CatalystTimelineItem[];
}

export interface MarketStructureSnapshot {
  _meta: ProvenanceMeta;
  data: MarketStructurePayload | null;
}

export interface HistoryLedgerEntry {
  date: string;
  spot?: number | null;
  sotp_floor_pro_forma?: number | null;
  sotp_premium_pct?: number | null;
  net_gex?: number | null;
  gamma_flip?: number | null;
  call_wall?: number | null;
  put_wall?: number | null;
  front_atm_iv?: number | null;
  finra_short_vol_pct?: number | null;
  pcr_oi?: number | null;
}

export interface HistorySnapshot {
  _meta: ProvenanceMeta;
  data: HistoryLedgerEntry[];
}

export interface RegistryEntry {
  ticker: string;
  name: string;
  exchange: string;
  sector: string;
  naics: string;
  naics_label: string;
  default_flagship: boolean;
  spot_price?: number | null;
  change_pct?: number | null;
  sotp_floor_mtm?: number | null;
  margin_of_safety_pct?: number | null;
  net_gex_total_usd?: number | null;
  front_atm_iv?: number | null;
  finra_short_vol_pct?: number | null;
  short_pct_float?: number | null;
  next_earnings_date?: string | null;
  overall_status: StatusType;
  last_updated: string;
}

export interface RegistrySnapshot {
  _meta: ProvenanceMeta;
  default_ticker: string;
  tickers: RegistryEntry[];
}

export interface TickerBundle {
  ticker: string;
  manifest: ManifestSnapshot | null;
  market: MarketSnapshot | null;
  fundamentals: FundamentalsSnapshot | null;
  sotp: SotpSnapshot | null;
  options: OptionsSnapshot | null;
  marketStructure: MarketStructureSnapshot | null;
  history: HistorySnapshot | null;
  news?: NewsSnapshot | null;
}

export type ReadingLens = "thesis" | "quant";

export interface LiveSotpApiResponse {
  ticker: string;
  quote: {
    price: number;
    previous_close: number | null;
    change: number | null;
    change_pct: number | null;
  } | null;
  live_assets: Record<string, LiveAssetQuote>;
  _meta: ProvenanceMeta;
}

export type TerminalTabId =
  | "overview"
  | "sotp"
  | "options"
  | "surface"
  | "structure"
  | "strategy"
  | "fundamentals";
