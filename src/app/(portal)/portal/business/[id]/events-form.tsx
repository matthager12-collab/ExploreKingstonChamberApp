"use client";

// Tab 3 of the business listing editor: the events manager, including the
// "what else happens that day" deconfliction check.
//
// Was "section c" of editor.tsx. Every handler, endpoint, payload and piece of
// copy is moved across unchanged — including the best-effort deconfliction
// fetch and the pending-removal behaviour, where a member's delete of a live
// event keeps the row visible so the portal doesn't pretend it has gone.

import { useEffect, useState, type FormEvent } from "react";
import type { EventCategory, EventItem, Restaurant } from "@/lib/types";
import { Badge, Callout } from "@/components/ui";
import { RepeatField, type RepeatValue } from "@/components/repeat-field";
import {
  Button,
  FormSection,
  SelectField,
  TextAreaField,
  TextField,
} from "@/components/portal/form";
import { SaveMessage, useSave } from "@/components/portal/business-save";
import { Modal } from "@/components/portal/modal";
import { attachmentPublicUrl } from "@/lib/events/attachment-refs";
import { repeatSummary } from "@/lib/events/recurrence";
import { filterEvents, isPastEvent, type EventFilter } from "@/lib/events/event-archive";
import { todayPacific } from "@/lib/time";

const FILTERS: { id: EventFilter; label: string }[] = [
  { id: "upcoming", label: "Upcoming" },
  { id: "past", label: "Past" },
  { id: "all", label: "All" },
];

const CATEGORIES: EventCategory[] = [
  "festival",
  "market",
  "music",
  "community",
  "charity",
  "sports",
  "arts",
];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Deterministic date-time label straight from the ISO string (no timezone math). */
export function fmtEventDate(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return iso;
  const [, y, mo, d, h, min] = m;
  const weekday = WEEKDAYS[new Date(Date.UTC(+y, +mo - 1, +d)).getUTCDay()];
  const hour = +h;
  const suffix = hour >= 12 ? "pm" : "am";
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  const time = min === "00" ? `${hour12} ${suffix}` : `${hour12}:${min} ${suffix}`;
  return `${weekday}, ${MONTHS[+mo - 1]} ${+d} · ${time}`;
}

export interface EventDraft {
  id?: string;
  title: string;
  start: string; // datetime-local value
  end: string;
  venue: string;
  description: string;
  category: EventCategory;
  url: string;
  /** Repeat rule + skipped dates, straight from RepeatField. */
  repeat: RepeatValue;
  /** Stored artwork to attach on save (a suggested event's pulled-in image). */
  artworkRef?: string;
  /** Set when the editor was opened from a suggested event; see `prefill`. */
  prefillKey?: string;
  /** One line shown above the form, e.g. "your page shows no time". */
  note?: string;
}

/** Opens the editor in "new event" mode with these values. `key` must be
 *  different on every open, so the same suggestion can be reopened after Cancel. */
export interface EventPrefill {
  key: string;
  draft: EventDraft;
  attachments?: string[];
}

export function EventsForm({
  initial,
  initialEvents,
  prefill,
  onSaved,
  onCancel,
  today: todayProp,
}: {
  initial: Restaurant;
  initialEvents: EventItem[];
  prefill?: EventPrefill | null;
  /** Called after a successful save; `prefillKey` is set only when the editor was opened from `prefill`. */
  onSaved?: (event: EventItem, prefillKey: string | undefined) => void;
  /** Called when the member closes the editor without saving. */
  onCancel?: () => void;
  /** Pacific "YYYY-MM-DD" that decides what counts as past; from the server
   *  so its render and the browser's agree. Defaults to today. */
  today?: string;
}) {
  const [events, setEvents] = useState<EventItem[]>(initialEvents);
  const [today] = useState(() => todayProp ?? todayPacific());
  // Past events archive themselves: the list opens on Upcoming.
  const [filter, setFilter] = useState<EventFilter>("upcoming");
  const [query, setQuery] = useState("");
  const shown = filterEvents(events, filter, today, query);
  const counts = {
    upcoming: filterEvents(events, "upcoming", today, query).length,
    past: filterEvents(events, "past", today, query).length,
    all: filterEvents(events, "all", today, query).length,
  };
  const [draft, setDraft] = useState<EventDraft | null>(null);
  // Adopt a new prefill during render (React's "adjust state when a prop changes"):
  // an effect would paint the empty editor first.
  const [adoptedKey, setAdoptedKey] = useState<string | null>(null);
  if (prefill && prefill.key !== adoptedKey) {
    setAdoptedKey(prefill.key);
    setDraft({ ...prefill.draft, prefillKey: prefill.key, artworkRef: prefill.attachments?.[0] });
  }
  // Fetched deconfliction results, remembered with the date they answer for —
  // the visible list is derived, so a date change instantly clears stale hits.
  const [dayCheck, setDayCheck] = useState<{ date: string; events: EventItem[] }>({
    date: "",
    events: [],
  });
  const eventSave = useSave();

  const draftDate = draft && draft.start.length >= 10 ? draft.start.slice(0, 10) : "";
  const draftId = draft?.id ?? "";
  const conflicts = draftDate && dayCheck.date === draftDate ? dayCheck.events : [];

  useEffect(() => {
    if (!draftDate) return;
    let cancelled = false;
    const params = new URLSearchParams({ onDate: draftDate });
    if (draftId) params.set("exclude", draftId);
    fetch(`/api/portal/events?${params.toString()}`)
      .then((res) => res.json())
      .then((data: { events?: EventItem[] }) => {
        if (!cancelled) setDayCheck({ date: draftDate, events: data.events ?? [] });
      })
      .catch(() => {
        /* deconfliction is best-effort — never block the form on it */
      });
    return () => {
      cancelled = true;
    };
  }, [draftDate, draftId]);

  function blankDraft(): EventDraft {
    return {
      title: "",
      start: "",
      end: "",
      venue: initial.name,
      description: "",
      category: "community",
      url: "",
      repeat: {},
    };
  }

  function editEvent(ev: EventItem) {
    setDraft({
      id: ev.id,
      title: ev.title,
      repeat: { ...(ev.rrule ? { rrule: ev.rrule } : {}), ...(ev.exdates ? { exdates: ev.exdates } : {}) },
      start: ev.start.slice(0, 16),
      end: ev.end ? ev.end.slice(0, 16) : "",
      venue: ev.venue,
      description: ev.description,
      category: ev.category,
      url: ev.url ?? "",
    });
  }

  const setE =
    (key: keyof EventDraft) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      setDraft((d) => (d ? { ...d, [key]: e.target.value } : d));

  function closeEditor() {
    setDraft(null);
    onCancel?.();
  }

  function saveDraft(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const current = draft;
    void eventSave.save(async () => {
      const res = await fetch("/api/portal/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: current.id,
          title: current.title,
          start: current.start,
          end: current.end || undefined,
          venue: current.venue || initial.name,
          description: current.description,
          category: current.category,
          url: current.url || undefined,
          ownerId: initial.id,
          organizer: initial.name,
          rrule: current.repeat.rrule,
          exdates: current.repeat.exdates,
          attachments: current.artworkRef ? [current.artworkRef] : undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        event?: EventItem;
        pending?: boolean;
      };
      if (!res.ok || !data.event) throw new Error(data.error ?? "Save failed");
      const saved = data.event;
      setEvents((prev) =>
        prev
          .filter((x) => x.id !== saved.id)
          .concat(saved)
          .sort((a, b) => a.start.localeCompare(b.start)),
      );
      setDraft(null);
      onSaved?.(saved, current.prefillKey);
      return Boolean(data.pending);
    }, "Event saved — it's on the town calendar now.");
  }

  async function removeEvent(ev: EventItem) {
    if (!window.confirm(`Delete "${ev.title}"? It disappears from the calendar.`)) return;
    void eventSave.save(
      async () => {
        const res = await fetch(`/api/portal/events?id=${encodeURIComponent(ev.id)}`, {
          method: "DELETE",
        });
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          pending?: boolean;
        };
        if (!res.ok) throw new Error(data.error ?? "Delete failed");
        // Owners delete directly now (2026-11-29); `pending` is kept only
        // so an older server response can't make the row vanish early.
        if (!data.pending) setEvents((prev) => prev.filter((x) => x.id !== ev.id));
        return Boolean(data.pending);
      },
      "Event deleted.",
      "Removal submitted — the event stays on the calendar until the Chamber approves.",
    );
  }

  return (
    <FormSection
      title="Your events"
      description="Trivia night, live music, a crab feed — post it here and it lands on the town calendar."
    >
      {events.length === 0 && !draft && (
        <p className="text-ink-soft">
          Nothing scheduled yet. Your first event is one click away.
        </p>
      )}

      {events.length > 0 && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div role="group" aria-label="Show events" className="flex flex-wrap gap-2">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={filter === f.id}
                onClick={() => setFilter(f.id)}
                className={`min-h-11 rounded-full border px-4 py-2 text-sm font-semibold ${
                  filter === f.id
                    ? "border-primary-deep bg-primary-deep text-white"
                    : "border-border-strong bg-white text-ink hover:bg-surface-sunken"
                }`}
              >
                {f.label} ({counts[f.id]})
              </button>
            ))}
          </div>
          <div className="sm:w-64">
            <TextField
              label="Search your events"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Title or venue"
            />
          </div>
        </div>
      )}

      {events.length > 0 && filter !== "upcoming" && (
        <p className="text-sm text-ink-soft">
          Past events are archived automatically the day after they end. A repeating event stays
          under Upcoming until its last date.
        </p>
      )}

      {events.length > 0 && shown.length === 0 && (
        <p className="text-ink-soft">
          {query.trim()
            ? "No events match that search."
            : filter === "upcoming"
              ? "Nothing coming up. Past events are under Past."
              : "No past events yet."}
        </p>
      )}

      {shown.length > 0 && (
        <ul className="flex flex-col gap-2">
          {shown.map((ev) => {
            const past = isPastEvent(ev, today);
            return (
            <li
              key={ev.id}
              className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4 ${
                past ? "bg-surface-sunken" : ""
              }`}
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-primary-deep">{ev.title}</p>
                  <Badge tone="teal">{ev.category}</Badge>
                  {ev.rrule && <Badge tone="coral">Repeats</Badge>}
                  {past && <Badge tone="sand">Past</Badge>}
                </div>
                <p className="mt-0.5 text-sm text-ink-soft">
                  {ev.rrule ? `Starts ${fmtEventDate(ev.start)}` : fmtEventDate(ev.start)} · {ev.venue}
                </p>
                {ev.rrule && (
                  <p className="mt-0.5 text-sm font-medium text-ink">
                    {repeatSummary(ev.rrule)}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 gap-2">
                <Button variant="ghost" type="button" onClick={() => editEvent(ev)}>
                  Edit
                </Button>
                <Button variant="ghost" type="button" onClick={() => void removeEvent(ev)}>
                  Delete
                </Button>
              </div>
            </li>
            );
          })}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={() => setDraft(blankDraft())}>
          + Add an event
        </Button>
        {!draft && <SaveMessage message={eventSave.message} />}
      </div>

      {/* The editor is a popup (Mat, 2026-11-29): it used to open below the
          list, out of sight when launched from a suggestion or a long list. */}
      {draft && (
        <Modal title={draft.id ? "Edit event" : "New event"} onClose={closeEditor}>
          {draft.note && <p className="mt-2 text-sm text-ink-soft">{draft.note}</p>}
          {draft.artworkRef && (
            <p className="mt-2 flex items-center gap-2 text-sm text-ink-soft">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={attachmentPublicUrl(draft.artworkRef)}
                alt={`${draft.title} artwork`}
                className="h-12 w-12 rounded-lg object-cover"
              />
              Artwork from your page will be attached.
            </p>
          )}
          <form onSubmit={saveDraft} className="mt-4 flex flex-col gap-5">
            <TextField label="Title" value={draft.title} onChange={setE("title")} required />

            <div className="grid gap-5 sm:grid-cols-2">
              <TextField
                label="Starts"
                type="datetime-local"
                value={draft.start}
                onChange={setE("start")}
                required
              />
              <TextField
                label="Ends"
                hint="Optional."
                type="datetime-local"
                value={draft.end}
                onChange={setE("end")}
              />
              <TextField label="Venue" value={draft.venue} onChange={setE("venue")} />
              <SelectField
                label="Category"
                value={draft.category}
                onChange={setE("category")}
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </SelectField>
            </div>

            <TextAreaField
              label="Description"
              value={draft.description}
              onChange={setE("description")}
              rows={3}
            />
            <TextField
              label="Link"
              hint="Tickets or info. Optional."
              value={draft.url}
              onChange={setE("url")}
              type="url"
              placeholder="https://…"
            />

            {/* Repeat. Sits after the one-off details on purpose: you
                describe the event first, then say how often it happens —
                and the preview needs a start date to be meaningful. */}
            {draft.start.length >= 16 ? (
              <RepeatField
                startIso={draft.start}
                value={draft.repeat}
                onChange={(repeat) => setDraft((d) => (d ? { ...d, repeat } : d))}
                idPrefix="portal-repeat"
                inputClass="mt-1 block w-full rounded-lg border border-border-strong bg-white px-3 py-2.5 text-base text-ink"
                labelClass="block text-sm font-semibold text-ink"
              />
            ) : (
              <p className="text-sm text-ink-soft">
                Set a start date and time above to make this event repeat.
              </p>
            )}

            {conflicts.length > 0 && (
              <Callout
                title={`${conflicts.length} other thing${conflicts.length === 1 ? " happens" : "s happen"} that day — still fine, just know`}
              >
                <ul className="list-disc space-y-0.5 pl-4">
                  {conflicts.map((c) => (
                    <li key={c.id}>
                      {c.title} · {fmtEventDate(c.start)}
                    </li>
                  ))}
                </ul>
              </Callout>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" pending={eventSave.busy}>
                {draft.id ? "Save changes" : "Add event"}
              </Button>
              <Button variant="ghost" type="button" onClick={closeEditor}>
                Cancel
              </Button>
              <SaveMessage message={eventSave.message} />
            </div>
          </form>
        </Modal>
      )}
    </FormSection>
  );
}
