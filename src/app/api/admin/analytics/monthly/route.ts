// GET /api/admin/analytics/monthly — the Visitor Insights numbers as a CSV,
// for the Chamber's monthly reporting. 401 signed out · 403 not admin (API
// routes bypass the /admin layout gate, so this re-checks).
//
//   ?by=month (default)  one row per Pacific calendar month: visits,
//                        pageviews, outbound taps, survey counts
//   ?by=day              one row per Pacific day (traffic only), for
//                        filtering to any range in a spreadsheet
//
// Same window as the dashboard: counts since the analytics baseline, with
// internal and kiosk traffic excluded (inherited from summarize()).

import { NextRequest } from "next/server";

import { summarize } from "@/lib/analytics-store";
import { requireAdmin } from "@/lib/auth";
import { buildMonthlyReport, dailyTrafficCsv, monthlyReportCsv } from "@/lib/monthly-report";
import { getAnalyticsBaseline } from "@/lib/stores/analytics-baseline-store";
import { surveyStore } from "@/lib/survey-store";
import { todayPacific } from "@/lib/time";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const denied = await requireAdmin();
  if (denied) return denied;

  const by = request.nextUrl.searchParams.get("by") === "day" ? "day" : "month";
  const baseline = await getAnalyticsBaseline();
  const since = baseline?.since ?? undefined;

  let csv: string;
  if (by === "day") {
    const analytics = await summarize(since);
    csv = dailyTrafficCsv(analytics.byDay);
  } else {
    const [analytics, survey] = await Promise.all([summarize(since), surveyStore.summarize(since)]);
    csv = monthlyReportCsv(buildMonthlyReport(analytics, survey));
  }

  const filename = `explore-kingston-${by === "day" ? "daily" : "monthly"}-traffic-${todayPacific()}.csv`;
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
