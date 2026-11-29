// Server wiring for member-page-duplicates.ts: loads what a suggestion is
// compared against — the whole live calendar plus this owner's own pending
// events — so the panel can ask "is this a duplicate?" before publishing.
// Only the match's title, start and repeat reach the browser (all public, or
// the owner's own).

import "server-only";

import { getEvents, getEventsForOwner } from "@/lib/stores/event-store";
import type { EventItem } from "@/lib/types";
import { findSimilarEvents, type DuplicateDraftInput, type SimilarEvent } from "./member-page-duplicates";

export async function similarForDrafts(
  ownerId: string,
  drafts: DuplicateDraftInput[],
): Promise<Map<string, SimilarEvent>> {
  if (drafts.length === 0) return new Map();
  const [live, own] = await Promise.all([getEvents(), getEventsForOwner(ownerId)]);
  const byId = new Map<string, EventItem & { status?: string }>();
  for (const e of live) byId.set(e.id, e);
  for (const e of own) byId.set(e.id, e);
  return findSimilarEvents(drafts, [...byId.values()], ownerId);
}
