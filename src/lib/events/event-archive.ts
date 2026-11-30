// "Is this event over?" for the member portal's event list, which archives
// past events automatically (Mat, 2026-11-29): they move from Upcoming to Past
// the day after they end. Nothing here changes data; it only sorts the list.
//
// A one-off is over once its end day (or start day, if it has no end) is
// before today. A repeating series is over only after its last date (UNTIL);
// a series with no last date never is.
//
// PURE and client-safe: `today` is a Pacific "YYYY-MM-DD" from the caller, and
// stored starts are naive Pacific wall times, so the day is the first 10 chars.

import type { EventItem } from "@/lib/types";
import { seriesLastDay } from "./recurrence";

type Dated = Pick<EventItem, "start" | "end" | "rrule">;

/** The last Pacific day the event happens on, or null when it never ends. */
export function eventLastDay(ev: Dated): string | null {
  if (ev.rrule) return seriesLastDay(ev.rrule);
  return (ev.end || ev.start).slice(0, 10);
}

export function isPastEvent(ev: Dated, today: string): boolean {
  const last = eventLastDay(ev);
  return last !== null && last < today;
}

export type EventFilter = "upcoming" | "past" | "all";

/** The events a filter shows, in reading order: upcoming soonest first, past
 *  most recent first, all = upcoming then past. `query` matches title or venue. */
export function filterEvents<T extends Dated & Pick<EventItem, "title" | "venue">>(
  events: T[],
  filter: EventFilter,
  today: string,
  query = "",
): T[] {
  const q = query.trim().toLowerCase();
  const matches = q
    ? events.filter((e) => `${e.title} ${e.venue}`.toLowerCase().includes(q))
    : events;
  const upcoming = matches
    .filter((e) => !isPastEvent(e, today))
    .sort((a, b) => a.start.localeCompare(b.start));
  const past = matches
    .filter((e) => isPastEvent(e, today))
    .sort((a, b) => (eventLastDay(b) ?? "").localeCompare(eventLastDay(a) ?? "") || b.start.localeCompare(a.start));
  if (filter === "upcoming") return upcoming;
  if (filter === "past") return past;
  return [...upcoming, ...past];
}
