// "Is this suggestion already on the calendar?" for member-page drafts.
//
// The scraper only knows its own drafts (one per start time per listing), so
// an event the member already posted by hand, or that the Chamber posted for
// them, came back as a fresh suggestion with a one-click Publish. This finds
// the closest existing event so the panel can ASK before publishing.
//
// Deliberately looser than the calendar merge in dedupe.ts: a false match here
// costs the member one "No, it's different" click; a missed one puts the same
// event on the town calendar twice. Nothing here changes data.
//
// PURE: the caller passes the drafts, the existing events and `now`.

import type { EventItem } from "@/lib/types";
import { normalizeEventTimestamp } from "@/lib/time";
import { titleContains, normalizeTitle, titleOverlap } from "./dedupe";
import { eventItemToNormalized } from "./normalize";
import { expandEvents } from "./rrule-expand";
import { pacificDateKey } from "./tz";

export interface DuplicateDraftInput {
  id: string;
  title: string;
  /** Naive Pacific wall time, YYYY-MM-DDTHH:MM. */
  start: string;
  end?: string | null;
  rrule?: string | null;
  timeMissing?: boolean;
}

export interface SimilarEvent {
  id: string;
  title: string;
  /** The existing event's (series anchor) start, as stored. */
  start: string;
  rrule?: string;
  /** Status when the caller knows it, e.g. "pending" for one awaiting review. */
  status?: string;
}

/** Title overlap that reads as "same event" for the prompt. */
const MIN_TITLE_OVERLAP = 0.5;
/** How far ahead occurrences are compared — the calendar's own window. */
const WINDOW_DAYS = 180;
const MS_DAY = 86_400_000;

function titlesSimilar(a: string, b: string): boolean {
  if (titleOverlap(a, b) >= MIN_TITLE_OVERLAP) return true;
  const ta = normalizeTitle(a).split(" ").filter(Boolean);
  const tb = normalizeTitle(b).split(" ").filter(Boolean);
  const [outer, inner] = ta.length >= tb.length ? [ta, tb] : [tb, ta];
  return inner.length >= 2 && titleContains(outer, inner);
}

interface Occ {
  day: string;
  /** Pacific HH:MM, or "" when untimed. */
  time: string;
}

function pacificTime(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Los_Angeles",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

function occurrences(e: EventItem, now: Date, untimed = false): Occ[] {
  const start = normalizeEventTimestamp(e.start);
  if (Number.isNaN(new Date(start).getTime())) return [];
  const { events } = expandEvents(
    [eventItemToNormalized({ ...e, start, end: e.end ? normalizeEventTimestamp(e.end) : undefined })],
    { windowStart: new Date(now.getTime() - MS_DAY), windowEnd: new Date(now.getTime() + WINDOW_DAYS * MS_DAY) },
  );
  return events.map((o) => ({
    day: pacificDateKey(o.startIso),
    time: untimed ? "" : pacificTime(o.startIso),
  }));
}

/**
 * The existing event each draft most likely duplicates, keyed by draft id.
 * A match needs a shared Pacific day (any occurrence of either side, so a
 * weekly series matches a one-off on one of its dates) AND either similar
 * titles, or — for the member's OWN events only — the same start time.
 */
export function findSimilarEvents(
  drafts: DuplicateDraftInput[],
  existing: (EventItem & { status?: string })[],
  ownerId: string,
  now: Date = new Date(),
): Map<string, SimilarEvent> {
  const existingOccs = existing.map((e) => ({ e, occs: occurrences(e, now) }));
  const out = new Map<string, SimilarEvent>();

  for (const d of drafts) {
    const draftOccs = occurrences(
      {
        id: `draft-${d.id}`,
        title: d.title,
        start: d.start,
        end: d.end ?? undefined,
        rrule: d.rrule ?? undefined,
        venue: "",
        description: "",
        category: "community",
        organizer: "",
      },
      now,
      d.timeMissing,
    );
    if (draftOccs.length === 0) continue;
    const draftDays = new Map<string, string>();
    for (const o of draftOccs) draftDays.set(o.day, o.time);

    let best: { e: EventItem & { status?: string }; score: number } | null = null;
    for (const { e, occs } of existingOccs) {
      const own = e.ownerId === ownerId || e.charityId === ownerId;
      const similar = titlesSimilar(d.title, e.title);
      let score = 0;
      for (const o of occs) {
        const draftTime = draftDays.get(o.day);
        if (draftTime === undefined) continue;
        const sameTime = draftTime !== "" && draftTime === o.time;
        if (similar) score = Math.max(score, sameTime ? 3 : 2);
        // Same owner, same day, same start minute: almost certainly the same
        // event even when the titles share little ("Trivia" vs "Quiz Night").
        else if (own && sameTime) score = Math.max(score, 1);
      }
      if (score > 0 && (!best || score > best.score)) best = { e, score };
    }
    if (best) {
      out.set(d.id, {
        id: best.e.id,
        title: best.e.title,
        start: best.e.start,
        ...(best.e.rrule ? { rrule: best.e.rrule } : {}),
        ...(best.e.status ? { status: best.e.status } : {}),
      });
    }
  }
  return out;
}
