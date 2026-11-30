import type { EarningsEventConfig } from "@/types/terminal";

export interface CatalystCountdownItem {
  id: string;
  label: string;
  targetDate: string | null;
  daysRemaining: number | null;
  subtitle: string;
  urgency: "imminent" | "upcoming" | "normal" | "tbd";
}

export interface FtdT35Status {
  settlementDate: string;
  deadlineDate: string;
  daysRemaining: number;
  status: "EXPIRED" | "IMMINENT" | "ACTIVE";
}

function toUtcDate(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

function formatUtcIso(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function shiftToWeekday(d: Date): Date {
  const res = new Date(d.getTime());
  const dow = res.getUTCDay();
  if (dow === 6) res.setUTCDate(res.getUTCDate() + 2);
  else if (dow === 0) res.setUTCDate(res.getUTCDate() + 1);
  return res;
}

export function diffCalendarDays(targetIso: string, refDate = new Date()): number {
  const todayUtc = Date.UTC(refDate.getUTCFullYear(), refDate.getUTCMonth(), refDate.getUTCDate());
  const targetUtc = toUtcDate(targetIso).getTime();
  return Math.round((targetUtc - todayUtc) / 86_400_000);
}

/** 3rd Friday of the given (year, monthIndex 0..11) in UTC. */
export function thirdFridayUtc(year: number, monthIndex: number): Date {
  const firstDay = new Date(Date.UTC(year, monthIndex, 1));
  const dow = firstDay.getUTCDay(); // 0=Sun .. 5=Fri .. 6=Sat
  const offsetToFirstFri = (5 - dow + 7) % 7;
  return new Date(Date.UTC(year, monthIndex, 1 + offsetToFirstFri + 14));
}

export function nextMonthlyOpEx(refDate = new Date()): string {
  const todayUtc = Date.UTC(refDate.getUTCFullYear(), refDate.getUTCMonth(), refDate.getUTCDate());
  let y = refDate.getUTCFullYear();
  let m = refDate.getUTCMonth();
  let opex = thirdFridayUtc(y, m);
  if (opex.getTime() < todayUtc) {
    m += 1;
    if (m > 11) {
      m = 0;
      y += 1;
    }
    opex = thirdFridayUtc(y, m);
  }
  return formatUtcIso(opex);
}

/** SEC publishes half-month FTD files ~15th (end of prior month) and end-of-month (mid-month). */
export function nextSecFtdWindow(refDate = new Date()): string {
  const todayUtc = Date.UTC(refDate.getUTCFullYear(), refDate.getUTCMonth(), refDate.getUTCDate());
  const y = refDate.getUTCFullYear();
  const m = refDate.getUTCMonth();
  const mid = shiftToWeekday(new Date(Date.UTC(y, m, 15)));
  if (mid.getTime() >= todayUtc) return formatUtcIso(mid);
  const monthEnd = shiftToWeekday(new Date(Date.UTC(y, m + 1, 0)));
  if (monthEnd.getTime() >= todayUtc) return formatUtcIso(monthEnd);
  return formatUtcIso(shiftToWeekday(new Date(Date.UTC(y, m + 1, 15))));
}

/** FINRA publishes bi-monthly Short Interest roughly around the 9th-11th and 24th-26th. */
export function nextFinraShortInterestWindow(refDate = new Date()): string {
  const todayUtc = Date.UTC(refDate.getUTCFullYear(), refDate.getUTCMonth(), refDate.getUTCDate());
  const y = refDate.getUTCFullYear();
  const m = refDate.getUTCMonth();
  const d1 = shiftToWeekday(new Date(Date.UTC(y, m, 10)));
  if (d1.getTime() >= todayUtc) return formatUtcIso(d1);
  const d2 = shiftToWeekday(new Date(Date.UTC(y, m, 25)));
  if (d2.getTime() >= todayUtc) return formatUtcIso(d2);
  return formatUtcIso(shiftToWeekday(new Date(Date.UTC(y, m + 1, 10))));
}

function classifyUrgency(days: number | null): CatalystCountdownItem["urgency"] {
  if (days == null) return "tbd";
  if (days <= 5) return "imminent";
  if (days <= 14) return "upcoming";
  return "normal";
}

export function buildCatalystCountdowns(
  earnings?: EarningsEventConfig | null,
  refDate = new Date(),
): CatalystCountdownItem[] {
  const earningsDate = earnings?.next_earnings_date ?? null;
  let earningsDays: number | null = null;
  if (earningsDate) {
    const raw = diffCalendarDays(earningsDate, refDate);
    earningsDays = raw >= 0 ? raw : null;
  }

  const opexDate = nextMonthlyOpEx(refDate);
  const opexDays = diffCalendarDays(opexDate, refDate);

  const ftdDate = nextSecFtdWindow(refDate);
  const ftdDays = diffCalendarDays(ftdDate, refDate);

  const siDate = nextFinraShortInterestWindow(refDate);
  const siDays = diffCalendarDays(siDate, refDate);

  return [
    {
      id: "earnings",
      label: "Next Earnings",
      targetDate: earningsDays !== null ? earningsDate : null,
      daysRemaining: earningsDays,
      subtitle: earnings?.fiscal_quarter_label || "Quarterly Report",
      urgency: classifyUrgency(earningsDays),
    },
    {
      id: "opex",
      label: "Monthly OpEx",
      targetDate: opexDate,
      daysRemaining: opexDays,
      subtitle: "3rd Friday Expiration",
      urgency: classifyUrgency(opexDays),
    },
    {
      id: "sec_ftd",
      label: "SEC FTD Release",
      targetDate: ftdDate,
      daysRemaining: ftdDays,
      subtitle: "Est. Bi-Monthly CNS Drop",
      urgency: classifyUrgency(ftdDays),
    },
    {
      id: "finra_si",
      label: "FINRA Short Int.",
      targetDate: siDate,
      daysRemaining: siDays,
      subtitle: "Est. Settlement Report",
      urgency: classifyUrgency(siDays),
    },
  ];
}

export function computeFtdT35Deadline(settlementDate: string, refDate = new Date()): FtdT35Status {
  const base = toUtcDate(settlementDate);
  base.setUTCDate(base.getUTCDate() + 35);
  const deadline = shiftToWeekday(base);
  const deadlineDate = formatUtcIso(deadline);
  const daysRemaining = diffCalendarDays(deadlineDate, refDate);
  let status: FtdT35Status["status"] = "ACTIVE";
  if (daysRemaining < 0) status = "EXPIRED";
  else if (daysRemaining <= 5) status = "IMMINENT";

  return {
    settlementDate,
    deadlineDate,
    daysRemaining,
    status,
  };
}
