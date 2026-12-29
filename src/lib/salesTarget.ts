// Annual sales target maths, shared by Settings → Annual Target and the
// Sales Target page. The plan is a company target split by quarter weight and
// by each person's share; a person can also have their own quarter weights
// (someone who joined or left part-way through the year).

export const QUARTERS = [0, 1, 2, 3] as const;
export const TARGET_CURRENCIES = ['USD', 'AED', 'EUR', 'GBP'] as const;
export const DEFAULT_QUARTER_WEIGHTS = [24, 20, 28, 28];
/** Both are pegged; EUR and GBP float, so an admin has to enter those. */
export const DEFAULT_EXCHANGE_RATES: Record<string, number> = { USD: 3.75, AED: 1.0211 };

export interface TargetMember {
  id: string;
  /** Null for someone without an account, e.g. they left the company. */
  user_id: string | null;
  name: string;
  role: string;
  /** Share of the company annual target. */
  percent: number;
  /** Null = follows the company quarter weighting. */
  quarter_weights: number[] | null;
}

export interface SalesTarget {
  year: number;
  annual_target: number;
  quarter_weights: number[];
  quarter_notes: string[];
  members: TargetMember[];
  /** SAR per 1 unit of the currency. */
  exchange_rates: Record<string, number>;
}

/** One row of get_sales_by_owner(). */
export interface SalesRow {
  owner_id: string | null;
  month: number;
  currency: string;
  amount: number;
  deals: number;
}

export const ALL_MEMBERS = 'all';
/** 'year', or a quarter index 0-3. */
export type TargetPeriod = 'year' | 0 | 1 | 2 | 3;

export const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
/** Percentages are typed by hand; ignore floating-point dust when totalling. */
export const sumPercent = (values: number[]) => Math.round(sum(values) * 100) / 100;

export function emptySalesTarget(year: number): SalesTarget {
  return {
    year,
    annual_target: 0,
    quarter_weights: [...DEFAULT_QUARTER_WEIGHTS],
    quarter_notes: ['', '', '', ''],
    members: [],
    exchange_rates: { ...DEFAULT_EXCHANGE_RATES },
  };
}

export function memberAnnualTarget(plan: SalesTarget, member: TargetMember): number {
  return Math.round((plan.annual_target * member.percent) / 100);
}

export function memberQuarterTargets(plan: SalesTarget, member: TargetMember): number[] {
  const annual = (plan.annual_target * member.percent) / 100;
  return (member.quarter_weights ?? plan.quarter_weights).map((w) => Math.round((annual * w) / 100));
}

export function companyQuarterTargets(plan: SalesTarget): number[] {
  return plan.quarter_weights.map((w) => Math.round((plan.annual_target * w) / 100));
}

/** The first thing stopping this plan from being saved, or null. */
export function validateSalesTarget(plan: SalesTarget): string | null {
  if (!(plan.annual_target > 0)) return 'Enter the company annual target';
  const inRange = (n: number) => Number.isFinite(n) && n >= 0 && n <= 100;
  if (!plan.quarter_weights.every(inRange)) return 'Quarter weights must be between 0% and 100%';
  if (sumPercent(plan.quarter_weights) !== 100) return 'Quarter weights must add up to 100%';
  const seen = new Set<string>();
  for (const m of plan.members) {
    if (!m.name.trim()) return 'Every employee needs a name';
    if (m.user_id && seen.has(m.user_id)) return `${m.name} is linked to an account that is already in the plan`;
    if (m.user_id) seen.add(m.user_id);
    if (!inRange(m.percent)) return `${m.name}'s share must be between 0% and 100%`;
    if (m.quarter_weights) {
      if (!m.quarter_weights.every(inRange)) return `${m.name}'s quarter weights must be between 0% and 100%`;
      if (sumPercent(m.quarter_weights) !== 100) return `${m.name}'s quarter weights must add up to 100%`;
    }
  }
  if (sumPercent(plan.members.map((m) => m.percent)) > 100) return 'Employee shares add up to more than 100%';
  return null;
}

export interface QuarterProgress {
  target: number;
  achieved: number;
  deals: number;
}

export interface TargetProgress extends QuarterProgress {
  /** Always all four quarters, whatever the period. */
  quarters: QuarterProgress[];
  /** Where sales should be by now if they followed the plan evenly. */
  expected: number;
  /** Sales left out because their currency has no exchange rate. */
  unconverted: { currency: string; deals: number }[];
}

/** Share of a quarter that has passed, by Riyadh's calendar. */
function quarterElapsed(year: number, quarter: number, now: Date): number {
  const riyadhOffset = 3 * 3_600_000;
  const start = Date.UTC(year, quarter * 3, 1) - riyadhOffset;
  const end = Date.UTC(year, quarter * 3 + 3, 1) - riyadhOffset;
  return Math.min(1, Math.max(0, (now.getTime() - start) / (end - start)));
}

/** The current year and quarter index in Riyadh. */
export function currentTargetPeriod(now = new Date()): { year: number; quarter: number } {
  const local = new Date(now.getTime() + 3 * 3_600_000);
  return { year: local.getUTCFullYear(), quarter: Math.floor(local.getUTCMonth() / 3) };
}

function buildProgress(plan: SalesTarget, targets: number[], rows: SalesRow[], period: TargetPeriod, now: Date): TargetProgress {
  const quarters: QuarterProgress[] = targets.map((target) => ({ target, achieved: 0, deals: 0 }));
  const included = period === 'year' ? [...QUARTERS] : [period];
  const missing = new Map<string, number>();

  for (const row of rows) {
    const q = Math.floor((row.month - 1) / 3);
    const rate = row.currency === 'SAR' ? 1 : plan.exchange_rates[row.currency];
    if (!rate) {
      if (included.some((i) => i === q)) missing.set(row.currency, (missing.get(row.currency) ?? 0) + row.deals);
      continue;
    }
    quarters[q].achieved += row.amount * rate;
    quarters[q].deals += row.deals;
  }

  return {
    target: sum(included.map((q) => quarters[q].target)),
    achieved: sum(included.map((q) => quarters[q].achieved)),
    deals: sum(included.map((q) => quarters[q].deals)),
    expected: sum(included.map((q) => quarters[q].target * quarterElapsed(plan.year, q, now))),
    quarters,
    unconverted: [...missing].map(([currency, deals]) => ({ currency, deals })),
  };
}

export function memberProgress(plan: SalesTarget, member: TargetMember, rows: SalesRow[], period: TargetPeriod, now = new Date()) {
  const own = member.user_id ? rows.filter((r) => r.owner_id === member.user_id) : [];
  return buildProgress(plan, memberQuarterTargets(plan, member), own, period, now);
}

/** The whole company: every confirmed sale counts, whoever made it. */
export function companyProgress(plan: SalesTarget, rows: SalesRow[], period: TargetPeriod, now = new Date()) {
  return buildProgress(plan, companyQuarterTargets(plan), rows, period, now);
}

/** Sales by people who aren't in the plan. They count for the company only. */
export function otherProgress(plan: SalesTarget, rows: SalesRow[], period: TargetPeriod, now = new Date()) {
  const inPlan = new Set(plan.members.map((m) => m.user_id).filter(Boolean));
  return buildProgress(plan, [0, 0, 0, 0], rows.filter((r) => !r.owner_id || !inPlan.has(r.owner_id)), period, now);
}

/** Percent of target reached. Null when there is no target to reach. */
export function percentOf(achieved: number, target: number): number | null {
  return target > 0 ? (achieved / target) * 100 : null;
}

/** 8.25M, 950K, 1,200 — two decimals so close targets stay distinguishable. */
export function formatCompactSar(value: number): string {
  const trim = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (value >= 1_000_000) return `${trim(value / 1_000_000)}M`;
  if (value >= 10_000) return `${Math.round(value / 1_000)}K`;
  return Math.round(value).toLocaleString('en-US');
}

export const formatFullSar = (value: number) => `SAR ${Math.round(value).toLocaleString('en-US')}`;
