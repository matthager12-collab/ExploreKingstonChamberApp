import { describe, expect, it } from "vitest";
import { expandEvents } from "@/lib/events/rrule-expand";
import { eventItemToNormalized } from "@/lib/events/normalize";
import { repeatSummary } from "@/lib/events/recurrence";

describe("repeat indicator", () => {
  it("every expanded occurrence carries its series rule; one-offs carry none", () => {
    const series = eventItemToNormalized({
      id: "s", title: "Market", start: "2026-12-05T10:00:00-08:00", venue: "", description: "",
      category: "market", organizer: "", rrule: "FREQ=WEEKLY;BYDAY=SA",
    });
    const single = eventItemToNormalized({
      id: "o", title: "Gala", start: "2026-12-06T18:00:00-08:00", venue: "", description: "",
      category: "charity", organizer: "",
    });
    const { events } = expandEvents([series, single], {
      windowStart: new Date("2026-12-01T00:00:00Z"),
      windowEnd: new Date("2026-12-31T00:00:00Z"),
    });
    const market = events.filter((e) => e.externalId === "s");
    expect(market.length).toBeGreaterThan(1);
    expect(market.every((e) => e.seriesRrule === "FREQ=WEEKLY;BYDAY=SA" && !e.rrule)).toBe(true);
    expect(events.find((e) => e.externalId === "o")?.seriesRrule).toBeUndefined();
  });

  it("summarises preset rules and falls back for others", () => {
    expect(repeatSummary("FREQ=WEEKLY;BYDAY=SA")).toBe("Every week on Saturday");
    expect(repeatSummary("FREQ=MONTHLY;BYSETPOS=2;BYDAY=SU")).toBe("Repeats");
  });
});
