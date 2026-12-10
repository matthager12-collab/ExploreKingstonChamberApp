// Monthly reporting: the Chamber files monthly, so the dashboard and CSV split
// traffic and survey counts by Pacific calendar month. These pin the month
// boundary (Pacific, not UTC), the exclusions inherited from summarize(), and
// that the monthly rows add back up to the all-time totals.

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { saveEvent, summarize, type AnalyticsEvent } from "@/lib/analytics-store";
import { buildMonthlyReport, dailyTrafficCsv, monthlyReportCsv } from "@/lib/monthly-report";
import { surveyStore } from "@/lib/survey-store";
import { formatMonthLabel, pacificMonth } from "@/lib/time";
import type { SurveyResponse } from "@/lib/types";
import { createTestDb, type TestDb } from "../setup/pglite-db";

vi.mock("@/lib/auth", () => ({
  getSessionUser: vi.fn(async () => null),
  requireAdmin: vi.fn(async () => null),
  can: vi.fn(() => false),
}));

function event(over: Partial<AnalyticsEvent>): AnalyticsEvent {
  return {
    ts: "2026-10-15T18:00:00Z",
    type: "pageview",
    path: "/eat",
    sessionId: "s1",
    geo: { source: "unknown" },
    ...over,
  };
}

function survey(over: Partial<SurveyResponse>): SurveyResponse {
  return { submittedAt: "2026-10-15T18:00:00Z", distanceBand: "local", overnight: false, ...over };
}

let tdb: TestDb;
beforeAll(async () => {
  tdb = await createTestDb();

  // October: two visitors.
  await saveEvent(event({ sessionId: "oct-a" }));
  await saveEvent(event({ sessionId: "oct-a", path: "/ferry" }));
  await saveEvent(event({ sessionId: "oct-b", type: "outbound", href: "https://x.test", label: "Menu" }));
  // 2026-11-01T05:00Z is still Oct 31, 10pm in Kingston — October, not November.
  await saveEvent(event({ sessionId: "oct-c", ts: "2026-11-01T05:00:00Z" }));
  // November: one visitor, plus our own traffic and the kiosk, which never count.
  await saveEvent(event({ sessionId: "nov-a", ts: "2026-11-10T20:00:00Z" }));
  await saveEvent(event({ sessionId: "us", ts: "2026-11-10T20:00:00Z", source: "internal" }));
  await saveEvent(event({ sessionId: "kiosk", ts: "2026-11-10T20:00:00Z", source: "kiosk" }));

  await surveyStore.save(survey({ distanceBand: "50mi-plus", overnight: true, lodgingNights: 2 }));
  await surveyStore.save(survey({ distanceBand: "out-of-state", overnight: true, lodgingNights: 3 }));
  await surveyStore.save(survey({ submittedAt: "2026-11-10T20:00:00Z", distanceBand: "local" }));
});
afterAll(async () => {
  await tdb.close();
});

describe("month helpers", () => {
  it("uses the Pacific calendar month", () => {
    expect(pacificMonth("2026-11-01T05:00:00Z")).toBe("2026-10");
    expect(pacificMonth("2026-11-01T09:00:00Z")).toBe("2026-11");
  });
  it("labels months for people", () => {
    expect(formatMonthLabel("2026-11")).toBe("November 2026");
    expect(formatMonthLabel("unknown")).toBe("unknown");
  });
});

describe("summarize().byMonth", () => {
  it("splits visitor traffic by Pacific month and excludes internal + kiosk", async () => {
    const s = await summarize();
    expect(s.byMonth).toEqual([
      { month: "2026-10", pageviews: 3, outboundClicks: 1, sessions: 3 },
      { month: "2026-11", pageviews: 1, outboundClicks: 0, sessions: 1 },
    ]);
    expect(s.byMonth.reduce((n, m) => n + m.pageviews, 0)).toBe(s.pageviews);
  });

  it("honours the analytics baseline", async () => {
    // The baseline filters on the row's insert time, which in this fixture is
    // "now" — a future baseline must leave no months at all.
    const s = await summarize("2999-01-01T00:00:00Z");
    expect(s.byMonth).toEqual([]);
  });
});

describe("buildMonthlyReport", () => {
  it("joins traffic and survey per month, newest first", async () => {
    const [a, sv] = await Promise.all([summarize(), surveyStore.summarize()]);
    const rows = buildMonthlyReport(a, sv);
    expect(rows.map((r) => r.month)).toEqual(["2026-11", "2026-10"]);
    const oct = rows[1];
    expect(oct).toMatchObject({
      visits: 3,
      pageviews: 3,
      outboundClicks: 1,
      surveyResponses: 2,
      surveyFiftyPlus: 2,
      surveyOvernight: 2,
      surveyLodgingNights: 5,
    });
    expect(rows[0]).toMatchObject({ visits: 1, surveyResponses: 1, surveyFiftyPlus: 0 });
  });

  it("includes a survey-only month and sorts unknown last", () => {
    const rows = buildMonthlyReport(
      { byMonth: [{ month: "2026-09", pageviews: 1, outboundClicks: 0, sessions: 1 }] },
      {
        byMonth: [
          { month: "unknown", responses: 1, overnightCount: 0, lodgingNights: 0, byDistance: {} },
          { month: "2026-12", responses: 1, overnightCount: 0, lodgingNights: 0, byDistance: {} },
        ],
      },
    );
    expect(rows.map((r) => r.month)).toEqual(["2026-12", "2026-09", "unknown"]);
  });
});

describe("CSV exports", () => {
  it("monthly CSV is oldest first with one column per survey band", async () => {
    const [a, sv] = await Promise.all([summarize(), surveyStore.summarize()]);
    const lines = monthlyReportCsv(buildMonthlyReport(a, sv)).trim().split("\r\n");
    expect(lines[0]).toBe(
      "month,visits,pageviews,outbound_link_taps,survey_responses,survey_50plus_miles,survey_stayed_overnight,survey_lodging_nights,survey_local,survey_10_50mi,survey_50mi_plus,survey_out_of_state,survey_international",
    );
    expect(lines[1]).toBe("2026-10,3,3,1,2,2,2,5,0,0,1,1,0");
    expect(lines[2]).toBe("2026-11,1,1,0,1,0,0,0,1,0,0,0,0");
  });

  it("daily CSV carries a month column for filtering", async () => {
    const a = await summarize();
    const lines = dailyTrafficCsv(a.byDay).trim().split("\r\n");
    expect(lines[0]).toBe("date,month,visits,pageviews,outbound_link_taps");
    expect(lines).toContain("2026-10-31,2026-10,1,1,0");
  });
});
