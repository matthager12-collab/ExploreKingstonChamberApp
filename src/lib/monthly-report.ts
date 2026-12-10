// Month-by-month visitor report for the Chamber, which files monthly.
//
// A join of two summaries that already exist — the analytics log's byMonth and
// the survey's byMonth — into one row per Pacific calendar month. It reads
// nothing new and applies no new rules: every exclusion (internal traffic,
// kiosk, sensitive paths, the analytics baseline) is inherited from
// summarize(), so a month's numbers always add up to what the dashboard's
// all-time totals say.
//
// Shared by the /admin table and the CSV download at
// /api/admin/analytics/monthly so the two can never disagree.

import type { AnalyticsSummary } from "./analytics-store";
import type { SurveySummary } from "./survey-store";

/** Survey distance bands in report order — the CSV's column order. */
export const SURVEY_DISTANCE_BANDS = [
  "local",
  "10-50mi",
  "50mi-plus",
  "out-of-state",
  "international",
] as const;

/** Bands JLARC counts as travelers from 50+ miles away. */
const FIFTY_PLUS_BANDS = new Set<string>(["50mi-plus", "out-of-state", "international"]);

export interface MonthlyReportRow {
  /** Pacific calendar month, "YYYY-MM". */
  month: string;
  visits: number;
  pageviews: number;
  outboundClicks: number;
  surveyResponses: number;
  /** Survey respondents from 50+ miles, out of state, or abroad. */
  surveyFiftyPlus: number;
  surveyOvernight: number;
  surveyLodgingNights: number;
  surveyByDistance: Record<string, number>;
}

/** One row per month that has any traffic or survey response, NEWEST FIRST. */
export function buildMonthlyReport(
  analytics: Pick<AnalyticsSummary, "byMonth">,
  survey: Pick<SurveySummary, "byMonth">,
): MonthlyReportRow[] {
  const rows = new Map<string, MonthlyReportRow>();
  const row = (month: string): MonthlyReportRow => {
    let r = rows.get(month);
    if (!r) {
      r = {
        month,
        visits: 0,
        pageviews: 0,
        outboundClicks: 0,
        surveyResponses: 0,
        surveyFiftyPlus: 0,
        surveyOvernight: 0,
        surveyLodgingNights: 0,
        surveyByDistance: {},
      };
      rows.set(month, r);
    }
    return r;
  };

  for (const m of analytics.byMonth) {
    const r = row(m.month);
    r.visits = m.sessions;
    r.pageviews = m.pageviews;
    r.outboundClicks = m.outboundClicks;
  }
  for (const m of survey.byMonth) {
    const r = row(m.month);
    r.surveyResponses = m.responses;
    r.surveyOvernight = m.overnightCount;
    r.surveyLodgingNights = m.lodgingNights;
    r.surveyByDistance = { ...m.byDistance };
    r.surveyFiftyPlus = Object.entries(m.byDistance)
      .filter(([band]) => FIFTY_PLUS_BANDS.has(band))
      .reduce((sum, [, n]) => sum + n, 0);
  }

  // "unknown" (a malformed timestamp) sorts after every real month.
  return [...rows.values()].sort((a, b) => {
    if (a.month === "unknown") return 1;
    if (b.month === "unknown") return -1;
    return b.month.localeCompare(a.month);
  });
}

/** CSV cell: formula-injection-proofed, then RFC-quoted when needed. */
function csvCell(value: string | number): string {
  const s = String(value);
  const guarded = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
}

export function toCsv(header: string[], rows: (string | number)[][]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** The monthly report as CSV, oldest month first (how spreadsheets read). */
export function monthlyReportCsv(rows: MonthlyReportRow[]): string {
  const header = [
    "month",
    "visits",
    "pageviews",
    "outbound_link_taps",
    "survey_responses",
    "survey_50plus_miles",
    "survey_stayed_overnight",
    "survey_lodging_nights",
    ...SURVEY_DISTANCE_BANDS.map((b) => `survey_${b.replace(/-/g, "_")}`),
  ];
  const body = [...rows].reverse().map((r) => [
    r.month,
    r.visits,
    r.pageviews,
    r.outboundClicks,
    r.surveyResponses,
    r.surveyFiftyPlus,
    r.surveyOvernight,
    r.surveyLodgingNights,
    ...SURVEY_DISTANCE_BANDS.map((b) => r.surveyByDistance[b] ?? 0),
  ]);
  return toCsv(header, body);
}

/** Daily traffic as CSV, oldest day first — for filtering to any date range. */
export function dailyTrafficCsv(byDay: AnalyticsSummary["byDay"]): string {
  return toCsv(
    ["date", "month", "visits", "pageviews", "outbound_link_taps"],
    byDay.map((d) => [d.day, d.day.slice(0, 7), d.sessions, d.pageviews, d.outboundClicks]),
  );
}
