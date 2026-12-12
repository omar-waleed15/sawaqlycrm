/**
 * Monthly KPI targets per client (table `client_kpi_targets`), compared with the
 * month's report numbers in `client_reports`.
 */

export const KPI_TARGET_METRICS = [
  { key: 'reach', column: 'target_reach', reportColumn: 'reach' },
  { key: 'followerGrowth', column: 'target_follower_growth', reportColumn: 'follower_growth' },
  { key: 'interactions', column: 'target_interactions', reportColumn: 'interactions' },
  { key: 'views', column: 'target_views', reportColumn: 'views' },
  { key: 'messages', column: 'target_messages', reportColumn: 'messages' },
] as const;

export type KpiMetricKey = (typeof KPI_TARGET_METRICS)[number]['key'];
export type KpiNumbers = Record<KpiMetricKey, number | null>;

export const KPI_TARGET_COLUMNS = KPI_TARGET_METRICS.map((m) => m.column).join(', ');

export function isValidMonth(m: unknown): m is string {
  return typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
}

/** Targets from a `client_kpi_targets` row (null when no row or no value). */
export function targetsFromRow(row: any | null | undefined): KpiNumbers {
  const out = {} as KpiNumbers;
  KPI_TARGET_METRICS.forEach((m) => {
    const v = row?.[m.column];
    out[m.key] = v == null ? null : Number(v);
  });
  return out;
}

/** Actual numbers from a `client_reports` row (null when there is no report for the month). */
export function actualsFromReport(report: any | null | undefined): KpiNumbers {
  const out = {} as KpiNumbers;
  KPI_TARGET_METRICS.forEach((m) => {
    out[m.key] = report ? Number(report[m.reportColumn] || 0) : null;
  });
  return out;
}

/**
 * Share of the targets reached, 0–100: each metric with a target above zero counts
 * min(actual / target, 1), and the result is their average. Null when nothing can be
 * compared (no targets set, or no report for the month yet).
 */
export function targetsAchievement(targets: KpiNumbers, actuals: KpiNumbers): number | null {
  const parts: number[] = [];
  KPI_TARGET_METRICS.forEach((m) => {
    const t = targets[m.key];
    const a = actuals[m.key];
    if (t == null || t <= 0 || a == null) return;
    parts.push(Math.min(Math.max(a, 0) / t, 1));
  });
  if (parts.length === 0) return null;
  return Math.round((parts.reduce((s, p) => s + p, 0) / parts.length) * 1000) / 10;
}

/** Validates a PUT body into column values; returns an error message for bad input. */
export function parseTargetsBody(body: any): { values: Record<string, number | null>; notes: string | null } | { error: string } {
  const values: Record<string, number | null> = {};
  for (const m of KPI_TARGET_METRICS) {
    const raw = body?.[m.key];
    if (raw === undefined || raw === null || raw === '') {
      values[m.column] = null;
      continue;
    }
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n) || n > 2_000_000_000) {
      return { error: `Invalid value for ${m.key}: use a whole number of 0 or more.` };
    }
    values[m.column] = n;
  }
  const notes = typeof body?.notes === 'string' && body.notes.trim() ? body.notes.trim().slice(0, 2000) : null;
  return { values, notes };
}
