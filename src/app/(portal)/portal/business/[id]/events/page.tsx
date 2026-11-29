import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { similarForDrafts } from "@/lib/events/member-page-similar";
import { getEventsForOwner } from "@/lib/stores/event-store";
import { todayPacific } from "@/lib/time";
import {
  getEventPage,
  listNewDrafts,
} from "@/lib/stores/member-event-page-store";
import { EventsTab } from "../events-tab";
import { requireBusinessRecord } from "../record";

// Events is a restaurant-only tab — same 404 reasoning as Hours.
//
// The owner-scoped read (E08) stays here rather than in the layout: it is the
// only pane that needs it, and loading every owner's events on the Listing and
// Hours tabs would be work nobody asked for.

export const metadata: Metadata = { title: "Events" };
export const dynamic = "force-dynamic";

// Hand-declared params, NOT the generated PageProps/LayoutProps globals.
// Those are written into .next/types by a BUILD, and CI runs `npm run
// typecheck` ten steps before `npm run build` — so they do not exist when
// tsc runs and every file using them fails with TS2304. It passed locally
// only because a build had already happened. The rest of the repo
// hand-declares (directory/[id], hunt/[slug], itineraries/[slug]); match it.
export default async function BusinessEventsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { record } = await requireBusinessRecord(id);
  if (record.kind !== "restaurant") notFound();

  // Includes this listing's pending event submissions with status surfaced.
  const events = await getEventsForOwner(id);

  const [page, drafts] = await Promise.all([
    getEventPage(id),
    listNewDrafts(id),
  ]);
  const similar = await similarForDrafts(id, drafts);

  return (
    <EventsTab
      today={todayPacific()}
      ownerId={id}
      organizer={record.restaurant.name}
      initialPage={
        page
          ? {
              url: page.url,
              lastCheckedAt: page.lastCheckedAt?.toISOString() ?? null,
              lastError: page.lastError,
            }
          : null
      }
      initialDrafts={drafts.map((d) => ({
        id: d.id,
        title: d.title,
        start: d.start,
        end: d.end,
        venue: d.venue,
        description: d.description,
        category: d.category,
        rrule: d.rrule,
        ticketUrl: d.ticketUrl,
        artworkRef: d.artworkRef,
        timeMissing: d.timeMissing,
        similarTo: similar.get(d.id) ?? null,
      }))}
      events={events}
      restaurant={record.restaurant}
    />
  );
}
