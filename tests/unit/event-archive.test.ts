// Past events archive themselves in the member portal (Mat, 2026-11-29).
import { describe, expect, it } from "vitest";
import { eventLastDay, filterEvents, isPastEvent } from "@/lib/events/event-archive";
import { seriesLastDay } from "@/lib/events/recurrence";

const TODAY = "2026-11-29";
const ev = (title: string, start: string, extra: { end?: string; rrule?: string } = {}) => ({
  title,
  venue: "Cellar Cat",
  start,
  ...extra,
});

describe("isPastEvent", () => {
  it("archives a one-off the day after it ends, not on the day", () => {
    expect(isPastEvent(ev("a", "2026-11-28T19:00"), TODAY)).toBe(true);
    expect(isPastEvent(ev("b", "2026-11-29T09:00"), TODAY)).toBe(false);
    expect(isPastEvent(ev("c", "2026-11-30T19:00"), TODAY)).toBe(false);
  });

  it("uses the end day for a multi-day event", () => {
    expect(isPastEvent(ev("fest", "2026-11-27T10:00", { end: "2026-11-29T18:00" }), TODAY)).toBe(false);
  });

  it("keeps a repeating series upcoming until its last date", () => {
    // The screenshot's case: weekly from Nov 13, through Dec 31.
    const piano = ev("Piano Bar", "2026-11-13T18:30", { rrule: "FREQ=WEEKLY;BYDAY=FR;UNTIL=20270101T075959Z" });
    expect(eventLastDay(piano)).toBe("2026-12-31");
    expect(isPastEvent(piano, TODAY)).toBe(false);
    expect(isPastEvent(piano, "2027-01-01")).toBe(true);
  });

  it("never archives a series with no last date (or a COUNT-only rule)", () => {
    expect(isPastEvent(ev("weekly", "2020-01-03T18:00", { rrule: "FREQ=WEEKLY;BYDAY=FR" }), TODAY)).toBe(false);
    expect(seriesLastDay("RRULE:FREQ=DAILY;COUNT=3")).toBeNull();
  });
});

describe("filterEvents", () => {
  const list = [
    ev("Red Hot Friday", "2026-11-13T17:30"),
    ev("Quiz", "2026-12-04T19:00"),
    ev("Piano Bar", "2026-11-13T18:30", { rrule: "FREQ=WEEKLY;BYDAY=FR;UNTIL=20270101T075959Z" }),
    ev("Crab feed", "2026-10-02T17:00"),
  ];

  it("Upcoming is soonest first; Past is most recent first; All is both", () => {
    expect(filterEvents(list, "upcoming", TODAY).map((e) => e.title)).toEqual(["Piano Bar", "Quiz"]);
    expect(filterEvents(list, "past", TODAY).map((e) => e.title)).toEqual(["Red Hot Friday", "Crab feed"]);
    expect(filterEvents(list, "all", TODAY).map((e) => e.title)).toEqual(["Piano Bar", "Quiz", "Red Hot Friday", "Crab feed"]);
  });

  it("search matches title or venue, case-insensitively", () => {
    expect(filterEvents(list, "all", TODAY, "crab").map((e) => e.title)).toEqual(["Crab feed"]);
    expect(filterEvents(list, "all", TODAY, "CELLAR")).toHaveLength(4);
  });
});
