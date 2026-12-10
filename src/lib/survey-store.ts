// Storage for anonymous LTAC visitor-survey responses.
//
// Append-only Postgres log (survey_response) via the data layer's append
// helpers (src/lib/db/append.ts). No PII is ever collected (see types.ts).

import { appendSurveyResponse, readSurveyResponses } from "./db/append";
import { pacificMonth } from "./time";
import type { SurveyResponse } from "./types";

export interface SurveyStore {
  save(response: SurveyResponse): Promise<void>;
  /**
   * Aggregate counts for the LTAC report — never raw rows with timestamps.
   *
   * `sinceIso` is the analytics BASELINE
   * (src/lib/stores/analytics-baseline-store.ts), threaded through so survey
   * figures honour the same counting window as the pageview figures they are
   * rendered beside. The dashboard states one window over all of them; if this
   * parameter is ever dropped at a call site, that statement becomes false for
   * half the page.
   */
  summarize(sinceIso?: string): Promise<SurveySummary>;
}

export interface SurveySummary {
  total: number;
  byDistance: Record<string, number>;
  overnightCount: number;
  totalLodgingNights: number;
  /**
   * The same figures per Pacific calendar month ("YYYY-MM"), ascending, keyed
   * on the response's submittedAt. Counts only — still never a raw row.
   */
  byMonth: SurveyMonth[];
}

export interface SurveyMonth {
  month: string;
  responses: number;
  overnightCount: number;
  lodgingNights: number;
  byDistance: Record<string, number>;
}

class DbSurveyStore implements SurveyStore {
  async save(response: SurveyResponse): Promise<void> {
    await appendSurveyResponse(response);
  }

  async summarize(sinceIso?: string): Promise<SurveySummary> {
    const rows = await readSurveyResponses<SurveyResponse>(sinceIso);
    const byDistance: Record<string, number> = {};
    const byMonth = new Map<string, SurveyMonth>();
    for (const r of rows) {
      byDistance[r.distanceBand] = (byDistance[r.distanceBand] ?? 0) + 1;
      let month = "unknown";
      try {
        if (r.submittedAt) month = pacificMonth(r.submittedAt);
      } catch {
        // Malformed timestamp: keep the row counted, under "unknown".
      }
      const m = byMonth.get(month) ?? {
        month,
        responses: 0,
        overnightCount: 0,
        lodgingNights: 0,
        byDistance: {},
      };
      m.responses++;
      if (r.overnight) m.overnightCount++;
      m.lodgingNights += r.lodgingNights ?? 0;
      m.byDistance[r.distanceBand] = (m.byDistance[r.distanceBand] ?? 0) + 1;
      byMonth.set(month, m);
    }
    return {
      total: rows.length,
      byDistance,
      overnightCount: rows.filter((r) => r.overnight).length,
      totalLodgingNights: rows.reduce((sum, r) => sum + (r.lodgingNights ?? 0), 0),
      byMonth: [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month)),
    };
  }
}

export const surveyStore: SurveyStore = new DbSurveyStore();
