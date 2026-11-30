import type { SotpScenarioControls } from "./sotp";
import type { StrategyLeg } from "./strategy";

export interface SavedSotpPreset {
  id: string;
  name: string;
  createdAt: string;
  controls: SotpScenarioControls;
}

export interface SavedStrategyTrade {
  id: string;
  name: string;
  createdAt: string;
  legs: StrategyLeg[];
  sharesOverlay: number;
}

export interface RiskChecklistItem {
  id: string;
  label: string;
  checked: boolean;
}

export const DEFAULT_RISK_CHECKLIST: RiskChecklistItem[] = [
  { id: "sotp_floor", label: "Entry strike / cost basis compared against SOTP Floor", checked: false },
  { id: "iv_rank", label: "Implied Volatility vs 30D realized / skew verified", checked: false },
  { id: "gex_regime", label: "Dealer Net GEX & Zero-Gamma Flip regime confirmed", checked: false },
  { id: "earnings_8k", label: "Upcoming 10-Q / 8-K catalysts & ex-dates checked", checked: false },
  { id: "max_loss_cap", label: "Position max loss <= 2% portfolio risk budget", checked: false },
];

function safeReadJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson<T>(key: string, value: T): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota / privacy mode errors cleanly
  }
}

export function loadSotpPresets(ticker: string): SavedSotpPreset[] {
  return safeReadJson<SavedSotpPreset[]>(`ngt:${ticker.toUpperCase()}:sotp_presets`, []);
}

export function saveSotpPresets(ticker: string, presets: SavedSotpPreset[]): void {
  safeWriteJson(`ngt:${ticker.toUpperCase()}:sotp_presets`, presets);
}

export function loadSavedStrategies(ticker: string): SavedStrategyTrade[] {
  return safeReadJson<SavedStrategyTrade[]>(`ngt:${ticker.toUpperCase()}:strategies`, []);
}

export function saveSavedStrategies(ticker: string, trades: SavedStrategyTrade[]): void {
  safeWriteJson(`ngt:${ticker.toUpperCase()}:strategies`, trades);
}

export function loadRiskChecklist(ticker: string): RiskChecklistItem[] {
  const stored = safeReadJson<RiskChecklistItem[] | null>(`ngt:${ticker.toUpperCase()}:risk_checklist`, null);
  return stored && stored.length > 0 ? stored : DEFAULT_RISK_CHECKLIST;
}

export function saveRiskChecklist(ticker: string, items: RiskChecklistItem[]): void {
  safeWriteJson(`ngt:${ticker.toUpperCase()}:risk_checklist`, items);
}
