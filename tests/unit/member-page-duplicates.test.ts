import { describe, expect, it } from "vitest";
import { findSimilarEvents } from "@/lib/events/member-page-duplicates";
import type { EventItem } from "@/lib/types";

const NOW = new Date("2026-12-01T20:00:00Z"); // Tue Dec 1, noon Pacific

const ev = (over: Partial<EventItem>): EventItem => ({
  id: "e1",
  title: "Jazz Night",
  start: "2026-12-05T19:00:00-08:00",
  venue: "Cellar Cat",
  description: "",
  category: "music",
  organizer: "Cellar Cat",
  ownerId: "owner",
  ...over,
});
const draft = (over: Partial<{ id: string; title: string; start: string; rrule: string; timeMissing: boolean }>) => ({
  id: "d1",
  title: "Jazz Night",
  start: "2026-12-05T19:00",
  ...over,
});

describe("findSimilarEvents", () => {
  it("matches a reworded title on the same day", () => {
    const m = findSimilarEvents([draft({ title: "Jazz Night with the Trio" })], [ev({})], "owner", NOW);
    expect(m.get("d1")?.id).toBe("e1");
  });

  it("matches a one-off draft against one date of an existing weekly series", () => {
    const series = ev({ start: "2026-12-04T18:00:00-08:00", rrule: "FREQ=WEEKLY;BYDAY=FR", title: "Friday Trivia" });
    const m = findSimilarEvents([draft({ title: "Trivia", start: "2026-12-18T18:00" })], [series], "owner", NOW);
    expect(m.get("d1")).toMatchObject({ id: "e1", rrule: "FREQ=WEEKLY;BYDAY=FR" });
  });

  it("matches the owner's own event at the same time even when titles differ", () => {
    const m = findSimilarEvents([draft({ title: "Quiz Night" })], [ev({ title: "Trivia" })], "owner", NOW);
    expect(m.get("d1")?.id).toBe("e1");
  });

  it("does not match another owner's different event at the same time", () => {
    const m = findSimilarEvents([draft({ title: "Quiz Night" })], [ev({ title: "Trivia", ownerId: "other" })], "owner", NOW);
    expect(m.has("d1")).toBe(false);
  });

  it("does not match a similar title on a different day", () => {
    const m = findSimilarEvents([draft({ start: "2026-12-06T19:00" })], [ev({})], "owner", NOW);
    expect(m.has("d1")).toBe(false);
  });

  it("matches a series draft against the same existing series", () => {
    const series = ev({ start: "2026-12-04T18:00:00-08:00", rrule: "FREQ=WEEKLY;BYDAY=FR" });
    const m = findSimilarEvents(
      [draft({ start: "2026-12-04T18:00", rrule: "FREQ=WEEKLY;BYDAY=FR" })],
      [series],
      "owner",
      NOW,
    );
    expect(m.get("d1")?.id).toBe("e1");
  });

  it("an untimed draft still matches by title and day", () => {
    const m = findSimilarEvents([draft({ start: "2026-12-05T00:00", timeMissing: true })], [ev({})], "owner", NOW);
    expect(m.get("d1")?.id).toBe("e1");
  });
});
