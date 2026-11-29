// THE MODERATION GATE (E08) — CI-blocking enforcement of the launch floor
// (M-16-01 / FR-A01 / FR-A98): nothing a non-admin submits appears publicly
// without Chamber approval, and a member write NEVER mutates live content.
//
// Layers under test, member-role mocked end to end:
//  (a) store gating — pending/draft records are invisible through every
//      default getter and visible (status surfaced) through the *Admin one;
//  (b) member write paths (listing PUT, events POST/DELETE, org PUT/POST,
//      needs POST incl. the slots stepper) — no live-content change, exactly
//      one open moderation item;
//  (c) approve / reject / takedown — approve publishes + resolves + audits,
//      reject changes nothing, takedown unpublishes now;
//  (d) the public feeds and ?onDate= branches exclude pending records.
// The report-intake privacy invariant lives in src/lib/schemas/worklist.test.ts
// and the sweep idempotency suite arrives with the sweep route.

import { NextRequest } from "next/server";
import { count, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { audit } from "@/lib/db/schema";
import { readRecordRows, readRecords, writeRecord } from "@/lib/db/records";
import { charities as charitySeed } from "@/lib/data/charities";
import { itineraries as itinerarySeed } from "@/lib/data/itineraries";
import { lodging as lodgingSeed } from "@/lib/data/lodging";
import { restaurants as restaurantSeed } from "@/lib/data/restaurants";
import { webcams as webcamSeed } from "@/lib/data/webcams";
import {
  approveModerationItem,
  holdNewRecord,
  rejectModerationItem,
  takedownLiveRecord,
} from "@/lib/moderation";
import { getCharities, getCharitiesAdmin, getVolunteerNeeds, getVolunteerNeedsAdmin } from "@/lib/stores/charity-store";
import { getEvents, getEventsAdmin } from "@/lib/stores/event-store";
import { getItineraries, getItinerariesAdmin } from "@/lib/stores/itinerary-store";
import { getLodging, getLodgingAdmin, getWebcams, getWebcamsAdmin } from "@/lib/stores/listing-stores";
import { getRestaurant, getRestaurants, getRestaurantsAdmin } from "@/lib/stores/business-store";
import {
  getDirectoryListings,
  getDirectoryListingsAdmin,
} from "@/lib/stores/directory-store";
import { listWorklistItems } from "@/lib/stores/worklist-store";
import { createTestDb, type TestDb } from "../setup/pglite-db";

// Switchable session: admin publishes directly, members hold for review.
const authState = vi.hoisted(() => ({
  user: null as null | {
    id: string;
    role: string;
    orgId: string | null;
    editableIds: string[];
    entitlements: Record<string, unknown>;
    name: string;
    email: string;
  },
}));

vi.mock("@/lib/auth", () => ({
  getSessionUser: vi.fn(async () => authState.user),
  // Mirrors the real rule closely enough for these routes: admin passes,
  // org roles pass when the resource id is linked.
  can: vi.fn(
    (u: { role: string; editableIds: string[] }, _a: string, r?: string) =>
      u.role === "admin" || (r != null && u.editableIds.includes(r)),
  ),
  // E12 trusted-org bypass reads the org row; no org here → untrusted, so
  // every assertion below keeps its original (hold-for-review) semantics.
  // The trusted cases live in tests/unit/events/trusted-and-suggest.test.ts.
  getOrg: vi.fn(async () => undefined),
}));

import { PUT as listingPUT } from "@/app/api/portal/listing/route";
import {
  DELETE as eventsDELETE,
  GET as eventsGET,
  POST as eventsPOST,
} from "@/app/api/portal/events/route";
import { POST as orgPOST, PUT as orgPUT } from "@/app/api/portal/org/route";
import { POST as needsPOST } from "@/app/api/portal/needs/route";
import { GET as feedsEventsGET } from "@/app/api/feeds/events/route";
import { GET as feedsBusinessGET } from "@/app/api/feeds/business/[id]/route";

const seedRestaurant = restaurantSeed[0];
const seedCharity = charitySeed[0];

function asMember(...editableIds: string[]) {
  authState.user = {
    id: "member-1",
    role: "member-business",
    orgId: "org-x",
    editableIds,
    entitlements: {},
    name: "Member",
    email: "member@example.test",
  };
}
function asAdmin() {
  authState.user = {
    id: "admin-1",
    role: "admin",
    orgId: null,
    editableIds: [],
    entitlements: {},
    name: "Admin",
    email: "admin@example.test",
  };
}
const ADMIN = { id: "admin-1", email: "admin@example.test" };

function jsonReq(url: string, method: string, body?: unknown) {
  return new NextRequest(`http://localhost${url}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
}

async function openModeration(subjectStore?: string) {
  const items = await listWorklistItems({ type: "moderation", state: "open" });
  return subjectStore ? items.filter((i) => i.subjectStore === subjectStore) : items;
}

let tdb: TestDb;
beforeAll(async () => {
  tdb = await createTestDb();
});
afterAll(async () => {
  await tdb.close();
});

/* ------------------------- (a) store-layer gating ------------------------- */

describe("(a) default getters are live-only; *Admin variants surface everything", () => {
  // One pending + one draft doc per store, shaped to satisfy the store
  // write-gate whether it is running baseline or strict schemas: derived
  // from a real seed record where one exists.
  const CASES: {
    store: string;
    docs: [Record<string, unknown>, Record<string, unknown>];
    getPublic: () => Promise<{ id: string }[]>;
    getAdmin: () => Promise<({ id: string } & { status: string })[]>;
  }[] = [
    {
      store: "restaurants",
      docs: [
        { ...seedRestaurant, id: "gate-pending-restaurant", name: "Pending Cafe" },
        { ...seedRestaurant, id: "gate-draft-restaurant", name: "Draft Cafe" },
      ],
      getPublic: getRestaurants,
      getAdmin: getRestaurantsAdmin,
    },
    {
      store: "events",
      docs: [
        { id: "gate-pending-event", title: "Pending Fest", start: "2027-06-01T10:00:00-07:00" },
        { id: "gate-draft-event", title: "Draft Fest", start: "2027-06-02T10:00:00-07:00" },
      ],
      getPublic: getEvents,
      getAdmin: getEventsAdmin,
    },
    {
      store: "charities",
      docs: [
        { id: "gate-pending-charity", name: "Pending Org" },
        { id: "gate-draft-charity", name: "Draft Org" },
      ],
      getPublic: getCharities,
      getAdmin: getCharitiesAdmin,
    },
    {
      store: "volunteer-needs",
      docs: [
        {
          id: "gate-pending-need",
          title: "Pending Shift",
          date: "2027-06-01T00:00:00-07:00",
          charityId: "org-x",
          timeRange: "9–1",
          slotsTotal: 4,
          slotsFilled: 0,
        },
        {
          id: "gate-draft-need",
          title: "Draft Shift",
          date: "2027-06-02T00:00:00-07:00",
          charityId: "org-x",
          timeRange: "9–1",
          slotsTotal: 4,
          slotsFilled: 0,
        },
      ],
      getPublic: getVolunteerNeeds,
      getAdmin: getVolunteerNeedsAdmin,
    },
    {
      // Seed-derived docs: these three domains validate under the STRICT
      // DOMAIN_SCHEMAS since the #30 swap, so minimal stubs won't pass the
      // write-gate (which is the whole point of the gate).
      store: "lodging",
      docs: [
        { ...lodgingSeed[0], id: "gate-pending-lodging", name: "Pending Inn" },
        { ...lodgingSeed[0], id: "gate-draft-lodging", name: "Draft Inn" },
      ],
      getPublic: getLodging,
      getAdmin: getLodgingAdmin,
    },
    {
      store: "webcams",
      docs: [
        { ...webcamSeed[0], id: "gate-pending-webcam", name: "Pending Cam" },
        { ...webcamSeed[0], id: "gate-draft-webcam", name: "Draft Cam" },
      ],
      getPublic: getWebcams,
      getAdmin: getWebcamsAdmin,
    },
    {
      // E17 directory: seedless and strict-validated from birth — the doc
      // must satisfy directoryListingSchema to clear the write gate.
      store: "directory",
      docs: [
        {
          id: "gate-pending-directory",
          name: "Pending Shop",
          category: "shop",
          description: "Pending directory listing",
          tags: [],
        },
        {
          id: "gate-draft-directory",
          name: "Draft Shop",
          category: "shop",
          description: "Draft directory listing",
          tags: [],
        },
      ],
      getPublic: getDirectoryListings,
      getAdmin: getDirectoryListingsAdmin,
    },
    {
      store: "itineraries",
      docs: [
        {
          ...itinerarySeed[0],
          id: "gate-pending-itin",
          slug: "gate-pending-itin",
          title: "Pending Day",
        },
        {
          ...itinerarySeed[0],
          id: "gate-draft-itin",
          slug: "gate-draft-itin",
          title: "Draft Day",
        },
      ],
      getPublic: getItineraries,
      getAdmin: getItinerariesAdmin,
    },
  ];

  it.each(CASES.map((c) => [c.store, c] as const))(
    "%s: pending+draft invisible publicly, visible with status via admin",
    async (_store, c) => {
      const [pendingDoc, draftDoc] = c.docs;
      await writeRecord(c.store, pendingDoc as { id: string }, { status: "pending" });
      await writeRecord(c.store, draftDoc as { id: string }, { status: "draft" });

      const publicIds = (await c.getPublic()).map((r) => r.id);
      expect(publicIds).not.toContain(pendingDoc.id);
      expect(publicIds).not.toContain(draftDoc.id);

      const admin = await c.getAdmin();
      expect(admin.find((r) => r.id === pendingDoc.id)?.status).toBe("pending");
      expect(admin.find((r) => r.id === draftDoc.id)?.status).toBe("draft");
      // Seed-only records read as live through the admin variant.
      const anySeed = admin.find(
        (r) => r.id !== pendingDoc.id && r.id !== draftDoc.id,
      );
      if (anySeed) expect(anySeed.status).toBe("live");
    },
  );
});

/* -------------------- (b) member writes hold for review ------------------- */

describe("(b) member writes: no live-content change + exactly one open moderation item", () => {
  it("listing PUT: live restaurant untouched; open 'edit' item carries the proposal", async () => {
    asMember(seedRestaurant.id);
    const res = await listingPUT(
      jsonReq("/api/portal/listing", "PUT", {
        id: seedRestaurant.id,
        description: "A better description, pending review",
      }),
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.pending).toBe(true);

    const publicRecord = await getRestaurant(seedRestaurant.id);
    expect(publicRecord?.description).toBe(seedRestaurant.description);

    const items = await openModeration("restaurants");
    expect(items).toHaveLength(1);
    expect(items[0].payload).toMatchObject({ kind: "edit" });
    expect(
      (items[0].payload.proposed as { description: string }).description,
    ).toBe("A better description, pending review");
  });

  // Member events publish directly (Mat, 2026-11-29): only community-suggested
  // events hold for review. These pin the NEW behavior.
  it("events POST (create): a member's event publishes directly, no moderation item", async () => {
    asMember("owner-biz");
    const res = await eventsPOST(
      jsonReq("/api/portal/events", "POST", {
        ownerId: "owner-biz",
        title: "Members Direct Night",
        start: "2027-07-01T18:00",
        category: "community",
      }),
    );
    expect(res.status).toBe(200);
    const { event, pending } = await res.json();
    expect(pending).toBeUndefined();
    expect((await getEvents()).map((e) => e.id)).toContain(event.id);
    expect((await openModeration("events")).filter((i) => i.subjectId === event.id)).toHaveLength(0);
  });

  it("events POST (edit of a live event): the member's change is live at once", async () => {
    asAdmin();
    const created = await eventsPOST(
      jsonReq("/api/portal/events", "POST", {
        ownerId: "owner-biz",
        title: "Live Concert",
        start: "2027-07-02T19:00",
        category: "music",
      }),
    );
    const liveEvent = (await created.json()).event as { id: string; title: string };

    asMember("owner-biz");
    const res = await eventsPOST(
      jsonReq("/api/portal/events", "POST", {
        id: liveEvent.id,
        ownerId: "owner-biz",
        title: "Live Concert (new name)",
        start: "2027-07-02T20:00",
        category: "music",
      }),
    );
    expect((await res.json()).pending).toBeUndefined();
    expect((await getEvents()).find((e) => e.id === liveEvent.id)?.title).toBe("Live Concert (new name)");
    expect((await openModeration("events")).filter((i) => i.subjectId === liveEvent.id)).toHaveLength(0);
  });

  it("events POST: saving a record that still has an old open item closes that item", async () => {
    asMember("owner-biz");
    const held = {
      id: "old-flow-pending",
      title: "Old Flow Event",
      start: "2027-07-09T18:00:00-07:00",
      venue: "Here",
      description: "",
      category: "community" as const,
      organizer: "Biz",
      ownerId: "owner-biz",
    };
    await holdNewRecord("events", held, held.title, { id: "member-owner-biz", email: "m@example.com" });
    expect((await openModeration("events")).filter((i) => i.subjectId === held.id)).toHaveLength(1);

    const res = await eventsPOST(
      jsonReq("/api/portal/events", "POST", {
        id: held.id,
        ownerId: "owner-biz",
        title: "Old Flow Event",
        start: "2027-07-09T18:00",
        category: "community",
      }),
    );
    expect(res.status).toBe(200);
    expect((await getEvents()).map((e) => e.id)).toContain(held.id);
    expect((await openModeration("events")).filter((i) => i.subjectId === held.id)).toHaveLength(0);
  });

  it("events POST: a member edit of a Chamber-hidden event keeps it hidden", async () => {
    asAdmin();
    await writeRecord(
      "events",
      { id: "hidden-ev", title: "Hidden", start: "2027-07-10T18:00:00-07:00", venue: "v", description: "", category: "community", organizer: "o", ownerId: "owner-biz" },
      { status: "hidden" },
    );
    asMember("owner-biz");
    await eventsPOST(
      jsonReq("/api/portal/events", "POST", {
        id: "hidden-ev",
        ownerId: "owner-biz",
        title: "Hidden (renamed)",
        start: "2027-07-10T18:00",
        category: "community",
      }),
    );
    expect((await getEvents()).map((e) => e.id)).not.toContain("hidden-ev");
    expect((await getEventsAdmin()).find((e) => e.id === "hidden-ev")?.status).toBe("hidden");
  });

  it("org PUT: live charity untouched; open 'edit' item holds the proposal", async () => {
    asMember(seedCharity.id);
    const res = await orgPUT(
      jsonReq("/api/portal/org", "PUT", { id: seedCharity.id, mission: "A bolder mission" }),
    );
    expect((await res.json()).pending).toBe(true);
    expect((await getCharities()).find((c) => c.id === seedCharity.id)?.mission).toBe(
      seedCharity.mission,
    );
    const item = (await openModeration("charities")).find((i) => i.subjectId === seedCharity.id);
    expect((item?.payload.proposed as { mission: string }).mission).toBe("A bolder mission");
  });

  it("org POST saveEvent: a nonprofit's event publishes directly", async () => {
    asAdmin();
    await writeRecord("charities", { id: "org-np", name: "Nonprofit X" }, { status: "live" });
    asMember("org-np");
    const res = await orgPOST(
      jsonReq("/api/portal/org", "POST", {
        action: "saveEvent",
        orgId: "org-np",
        event: {
          title: "Charity Gala Direct",
          date: "2027-07-03",
          startTime: "18:00",
          venue: "Community Hall",
        },
      }),
    );
    expect(res.status).toBe(200);
    const { event, pending } = await res.json();
    expect(pending).toBeUndefined();
    expect((await getEvents()).map((e) => e.id)).toContain(event.id);
    expect((await openModeration("events")).filter((i) => i.subjectId === event.id)).toHaveLength(0);
  });

  it("needs POST create holds; slots stepper on a LIVE shift writes directly (documented exception, 2026-07-20)", async () => {
    asAdmin();
    await writeRecord(
      "volunteer-needs",
      {
        id: "live-shift",
        title: "Live Shift",
        date: "2027-07-04T00:00:00-07:00",
        charityId: "org-np",
        timeRange: "9–1",
        slotsTotal: 4,
        slotsFilled: 1,
      },
      { status: "live" },
    );

    asMember("org-np");
    const created = await needsPOST(
      jsonReq("/api/portal/needs", "POST", {
        charityId: "org-np",
        title: "New Shift",
        date: "2027-07-05",
        timeRange: "10–2",
      }),
    );
    const createdJson = await created.json();
    expect(createdJson.pending).toBe(true);
    expect((await getVolunteerNeeds()).map((n) => n.id)).not.toContain(createdJson.need.id);

    // THE EXCEPTION: a member's ±1 on their own APPROVED shift is a clamped
    // integer on a record the Chamber already reviewed — it publishes
    // directly, no queue item, no pending flag (operator decision 2026-07-20).
    const stepped = await needsPOST(
      jsonReq("/api/portal/needs", "POST", { action: "slots", id: "live-shift", delta: 1 }),
    );
    const steppedJson = await stepped.json();
    expect(steppedJson.pending).toBeUndefined();
    expect(
      (await getVolunteerNeeds()).find((n) => n.id === "live-shift")?.slotsFilled,
    ).toBe(2);
    expect(
      (await openModeration("volunteer-needs")).filter((i) => i.subjectId === "live-shift"),
    ).toHaveLength(0);

    // The exception is LIVE-only: a tick on an admin-parked (hidden) shift
    // must not resurface it — it holds for review like any member edit.
    asAdmin();
    await writeRecord(
      "volunteer-needs",
      {
        id: "hidden-shift",
        title: "Hidden Shift",
        date: "2027-07-06T00:00:00-07:00",
        charityId: "org-np",
        timeRange: "9–1",
        slotsTotal: 4,
        slotsFilled: 0,
      },
      { status: "hidden" },
    );
    asMember("org-np");
    const hiddenTick = await needsPOST(
      jsonReq("/api/portal/needs", "POST", { action: "slots", id: "hidden-shift", delta: 1 }),
    );
    expect((await hiddenTick.json()).pending).toBe(true);
    expect((await getVolunteerNeeds()).map((n) => n.id)).not.toContain("hidden-shift");
    expect(
      (await getVolunteerNeedsAdmin()).find((n) => n.id === "hidden-shift")?.status,
    ).toBe("hidden");
  });

  it("events DELETE: a member removes their own live event directly", async () => {
    asAdmin();
    const created = await eventsPOST(
      jsonReq("/api/portal/events", "POST", {
        ownerId: "owner-biz",
        title: "Doomed Event",
        start: "2027-07-06T12:00",
        category: "community",
      }),
    );
    const liveEvent = (await created.json()).event as { id: string };

    asMember("owner-biz");
    const del = await eventsDELETE(
      new NextRequest(`http://localhost/api/portal/events?id=${liveEvent.id}`, {
        method: "DELETE",
      }),
    );
    const out = await del.json();
    expect(out.ok).toBe(true);
    expect(out.pending).toBeUndefined();
    expect((await getEvents()).map((e) => e.id)).not.toContain(liveEvent.id);
    expect((await openModeration("events")).filter((i) => i.subjectId === liveEvent.id)).toHaveLength(0);
  });

  // The pending events the (c) resolutions below act on. Member events no
  // longer hold, so these stand in for community-suggested submissions.
  it("community-style holds still land pending (fixtures for (c))", async () => {
    const actor = { id: "community", email: "public" };
    for (const [id, title] of [["members-night", "Members Night"], ["charity-gala", "Charity Gala"]]) {
      await holdNewRecord(
        "events",
        { id, title, start: "2027-07-01T18:00:00-07:00", venue: "Hall", description: "", category: "community", organizer: "X" },
        title,
        actor,
      );
    }
    expect((await getEvents()).map((e) => e.id)).not.toContain("members-night");
    expect((await openModeration("events")).filter((i) => i.subjectLabel === "Members Night")).toHaveLength(1);
  });
});

/* ---------------------- (c) approve / reject / takedown ------------------- */

describe("(c) admin resolutions", () => {
  it("approve of an edit publishes the proposal, resolves the item, writes ≥2 audit rows", async () => {
    const item = (await openModeration("restaurants")).find(
      (i) => i.subjectId === seedRestaurant.id,
    );
    expect(item).toBeDefined();

    const [{ n: before }] = await tdb.db.select({ n: count() }).from(audit);
    await approveModerationItem(item!, ADMIN);
    const [{ n: after }] = await tdb.db.select({ n: count() }).from(audit);
    expect(Number(after) - Number(before)).toBeGreaterThanOrEqual(2);

    expect((await getRestaurant(seedRestaurant.id))?.description).toBe(
      "A better description, pending review",
    );
    const resolved = await listWorklistItems({ type: "moderation", state: "resolved" });
    expect(
      resolved.find((i) => i.subjectId === seedRestaurant.id)?.resolution,
    ).toBe("approved");
  });

  it("approve of a 'new' flips the pending record live and the feed serves it", async () => {
    const item = (await openModeration("events")).find(
      (i) => i.subjectLabel === "Members Night",
    );
    expect(item).toBeDefined();
    await approveModerationItem(item!, ADMIN);

    expect((await getEvents()).map((e) => e.id)).toContain(item!.subjectId);
    const feed = await feedsEventsGET(new NextRequest("http://localhost/api/feeds/events"));
    const feedJson = await feed.json();
    expect((feedJson.events as { id: string }[]).map((e) => e.id)).toContain(item!.subjectId);
  });

  it("reject leaves a pending record pending and records the note", async () => {
    const item = (await openModeration("events")).find(
      (i) => i.subjectLabel === "Charity Gala",
    );
    expect(item).toBeDefined();
    await rejectModerationItem(item!, "Needs a venue address", ADMIN);

    expect((await getEvents()).map((e) => e.id)).not.toContain(item!.subjectId);
    const stored = await readRecords<{ id: string }>("events", { statuses: ["pending"] });
    expect(stored.map((r) => r.id)).toContain(item!.subjectId);
    const resolved = await listWorklistItems({ type: "moderation", state: "resolved" });
    const done = resolved.find((i) => i.id === item!.id);
    expect(done?.resolution).toBe("rejected");
    expect(done?.resolutionNote).toBe("Needs a venue address");
  });

  it("one-click takedown pulls a live record off every public surface now", async () => {
    asAdmin();
    const created = await eventsPOST(
      jsonReq("/api/portal/events", "POST", {
        ownerId: "owner-biz",
        title: "Problem Event",
        start: "2027-07-08T12:00",
        category: "community",
      }),
    );
    const liveEvent = (await created.json()).event as { id: string };
    expect((await getEvents()).map((e) => e.id)).toContain(liveEvent.id);

    await takedownLiveRecord("events", liveEvent.id, ADMIN, "Reported as fraudulent");

    expect((await getEvents()).map((e) => e.id)).not.toContain(liveEvent.id);
    const feed = await feedsEventsGET(new NextRequest("http://localhost/api/feeds/events"));
    expect(
      ((await feed.json()).events as { id: string }[]).map((e) => e.id),
    ).not.toContain(liveEvent.id);
    expect(
      (await getEventsAdmin()).find((e) => e.id === liveEvent.id)?.status,
    ).toBe("pending");

    const resolved = await listWorklistItems({ type: "moderation", state: "resolved" });
    const item = resolved.find(
      (i) => i.subjectId === liveEvent.id && i.resolution === "taken_down",
    );
    expect(item?.payload).toMatchObject({ kind: "takedown" });
  });

  it("business feed 404s a pending restaurant (indistinguishable from unknown)", async () => {
    const res = await feedsBusinessGET(
      new NextRequest("http://localhost/api/feeds/business/gate-pending-restaurant"),
      { params: Promise.resolve({ id: "gate-pending-restaurant" }) },
    );
    expect(res.status).toBe(404);
  });
});

/* --------------------- (e) lodging listings (portal-lodging) --------------------- */
//
// PUT /api/portal/listing routes lodging ids into the lodging store with the
// same moderation floor as restaurants: member writes hold (live record
// untouched, proposal in the item payload), admin writes publish instantly,
// and only the whitelisted fields (description / address / website /
// bookingUrl / tags) can change — name and type stay Chamber-controlled.

describe("(e) lodging listing PUT: member holds, admin publishes, whitelist enforced", () => {
  const seedLodging = lodgingSeed[0];
  const otherLodging = lodgingSeed[1];

  it("404s an id in neither listing store", async () => {
    asMember("anything");
    const res = await listingPUT(
      jsonReq("/api/portal/listing", "PUT", { id: "no-such-listing", description: "x" }),
    );
    expect(res.status).toBe(404);
  });

  it("403s a member whose account is not linked to the lodging listing", async () => {
    asMember("some-other-listing");
    const res = await listingPUT(
      jsonReq("/api/portal/listing", "PUT", { id: seedLodging.id, description: "x" }),
    );
    expect(res.status).toBe(403);
  });

  it("member edit: live lodging untouched; open 'edit' item carries the proposal; name/type stay Chamber-controlled", async () => {
    asMember(seedLodging.id);
    const res = await listingPUT(
      jsonReq("/api/portal/listing", "PUT", {
        id: seedLodging.id,
        description: "A fresh description, pending review",
        bookingUrl: "https://book.example.com/rooms",
        // Whitelist probes — a member must not be able to touch these:
        name: "Renamed By Member",
        type: "marina",
      }),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).pending).toBe(true);

    // The live record keeps serving untouched.
    const live = (await getLodging()).find((l) => l.id === seedLodging.id);
    expect(live?.description).toBe(seedLodging.description);
    expect(live?.bookingUrl).toBe(seedLodging.bookingUrl);

    const items = await openModeration("lodging");
    expect(items).toHaveLength(1);
    expect(items[0].subjectId).toBe(seedLodging.id);
    expect(items[0].payload).toMatchObject({ kind: "edit" });
    const proposed = items[0].payload.proposed as Record<string, unknown>;
    expect(proposed.description).toBe("A fresh description, pending review");
    expect(proposed.bookingUrl).toBe("https://book.example.com/rooms");
    expect(proposed.name).toBe(seedLodging.name);
    expect(proposed.type).toBe(seedLodging.type);
  });

  it("rejects a malformed booking link with a 400 and holds nothing new", async () => {
    asMember(seedLodging.id);
    const res = await listingPUT(
      jsonReq("/api/portal/listing", "PUT", { id: seedLodging.id, bookingUrl: "not-a-url" }),
    );
    expect(res.status).toBe(400);
    expect(await openModeration("lodging")).toHaveLength(1); // still just the held edit
  });

  it("approve publishes the held lodging proposal", async () => {
    const item = (await openModeration("lodging")).find((i) => i.subjectId === seedLodging.id);
    expect(item).toBeDefined();
    await approveModerationItem(item!, ADMIN);

    const nowLive = (await getLodging()).find((l) => l.id === seedLodging.id);
    expect(nowLive?.description).toBe("A fresh description, pending review");
    expect(nowLive?.bookingUrl).toBe("https://book.example.com/rooms");
    expect(nowLive?.name).toBe(seedLodging.name);
  });

  it("admin edit publishes instantly with no queue item", async () => {
    asAdmin();
    const res = await listingPUT(
      jsonReq("/api/portal/listing", "PUT", {
        id: otherLodging.id,
        description: "Chamber-corrected description",
      }),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).pending).toBeUndefined();
    expect((await getLodging()).find((l) => l.id === otherLodging.id)?.description).toBe(
      "Chamber-corrected description",
    );
    expect(
      (await openModeration("lodging")).filter((i) => i.subjectId === otherLodging.id),
    ).toHaveLength(0);
  });
});

/* --------------------- (f) directory listings (E16 portal) --------------------- */
//
// PUT /api/portal/listing routes directory ids through the ADMIN read (a
// draft its owner cannot load is a listing they can never fill in) with a
// status-dependent floor: a DRAFT has never been public, so the owner's
// edits save in place — draft status preserved, no queue item, publishing
// stays an explicit admin act — while an edit to a LIVE directory listing
// holds for review exactly like restaurants and lodging. Name and category
// stay Chamber-controlled either way.

describe("(f) directory listing PUT: draft saves in place, live holds, whitelist enforced", () => {
  const draftDoc = {
    id: "portal-dir-draft",
    name: "Imported Draft Co",
    category: "services" as const,
    description: "",
    tags: [],
    sourceCategories: ["Consulting"],
  };
  const liveDoc = {
    id: "portal-dir-live",
    name: "Published Directory Co",
    category: "shop" as const,
    description: "Already public.",
    tags: [],
  };

  it("member edit of their DRAFT: saves in place, stays draft, no queue item, provenance intact", async () => {
    await writeRecord("directory", draftDoc, {
      actor: "import:growthzone",
      source: "import",
      status: "draft",
      action: "import",
    });

    asMember(draftDoc.id);
    const res = await listingPUT(
      jsonReq("/api/portal/listing", "PUT", {
        id: draftDoc.id,
        description: "We fixed our own description.",
        phone: "(360) 555-0177",
        // Whitelist probes — a member must not be able to touch these:
        name: "Renamed By Member",
        category: "eat",
      }),
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.draft).toBe(true);
    expect(json.pending).toBeUndefined();

    // Saved in place: the admin read sees the new text, status still draft…
    const admin = (await getDirectoryListingsAdmin()).find((d) => d.id === draftDoc.id);
    expect(admin?.description).toBe("We fixed our own description.");
    expect(admin?.phone).toBe("(360) 555-0177");
    expect(admin?.status).toBe("draft");
    // …Chamber-controlled fields and import provenance survived…
    expect(admin?.name).toBe(draftDoc.name);
    expect(admin?.category).toBe(draftDoc.category);
    expect(admin?.sourceCategories).toEqual(["Consulting"]);
    // …the public read still hides it, and nothing landed in the queue.
    expect((await getDirectoryListings()).map((d) => d.id)).not.toContain(draftDoc.id);
    expect(await openModeration("directory")).toHaveLength(0);

    // The member's save correctly ends importer refresh rights (updated_by
    // is the precedence-law discriminator — a human touched this record).
    const row = (await readRecordRows("directory")).find((r) => r.id === draftDoc.id);
    expect(row?.updatedBy).toBe("member@example.test");
    expect(row?.source).toBe("portal");
  });

  it("member edit of a LIVE directory listing: live record untouched, one open 'edit' item", async () => {
    await writeRecord("directory", liveDoc, {
      actor: "admin@example.test",
      source: "admin",
      status: "live",
      action: "create",
    });

    asMember(liveDoc.id);
    const res = await listingPUT(
      jsonReq("/api/portal/listing", "PUT", {
        id: liveDoc.id,
        description: "A better public description, pending review",
      }),
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.pending).toBe(true);
    expect(json.draft).toBeUndefined();

    const live = (await getDirectoryListings()).find((d) => d.id === liveDoc.id);
    expect(live?.description).toBe(liveDoc.description);

    const items = await openModeration("directory");
    expect(items).toHaveLength(1);
    expect(items[0].subjectId).toBe(liveDoc.id);
    expect(items[0].payload).toMatchObject({ kind: "edit" });
    expect(
      (items[0].payload.proposed as { description: string }).description,
    ).toBe("A better public description, pending review");
  });

  it("403s a member not linked to the directory listing", async () => {
    asMember("some-other-listing");
    const res = await listingPUT(
      jsonReq("/api/portal/listing", "PUT", { id: draftDoc.id, description: "x" }),
    );
    expect(res.status).toBe(403);
  });

  it("rejects a malformed website with a 400 and writes nothing", async () => {
    asMember(draftDoc.id);
    const res = await listingPUT(
      jsonReq("/api/portal/listing", "PUT", { id: draftDoc.id, website: "not a url" }),
    );
    expect(res.status).toBe(400);
    const admin = (await getDirectoryListingsAdmin()).find((d) => d.id === draftDoc.id);
    expect(admin?.website).toBeUndefined();
  });

  it("admin edit preserves status — fixing a typo never publishes a draft", async () => {
    asAdmin();
    const res = await listingPUT(
      jsonReq("/api/portal/listing", "PUT", {
        id: draftDoc.id,
        description: "Chamber-polished description.",
        category: "community",
      }),
    );
    expect(res.status).toBe(200);
    const admin = (await getDirectoryListingsAdmin()).find((d) => d.id === draftDoc.id);
    expect(admin?.description).toBe("Chamber-polished description.");
    expect(admin?.category).toBe("community"); // admins MAY move the bucket
    expect(admin?.status).toBe("draft"); // …but an edit never publishes
    expect((await getDirectoryListings()).map((d) => d.id)).not.toContain(draftDoc.id);
  });
});
