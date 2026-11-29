// @vitest-environment jsdom

// The member portal's event editor opens as a popup (Mat, 2026-11-29), not as
// a panel under the event list: a named modal dialog, focus in its first
// field, Escape / × / Cancel close it without saving, and the backdrop is not
// a close target (a stray tap must not throw away a half-typed event).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";

import type { EventItem, Restaurant } from "@/lib/types";
import { EventsForm } from "@/app/(portal)/portal/business/[id]/events-form";

const restaurant = { id: "r1", name: "The Invented Pier Tavern" } as Restaurant;
const existing: EventItem = {
  id: "quiz-1",
  title: "Quiz night",
  start: "2099-02-03T19:00",
  venue: "The Invented Pier Tavern",
  description: "",
  category: "community",
  organizer: "The Invented Pier Tavern",
  ownerId: "r1",
};

let posts: number;
beforeEach(() => {
  posts = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") posts++;
      return Response.json({ events: [] });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.body.style.overflow = "";
});

const renderForm = () => render(<EventsForm initial={restaurant} initialEvents={[existing]} today="2026-11-29" />);

describe("event editor popup", () => {
  it("+ Add an event opens a named modal with the caret in Title, and locks page scroll", async () => {
    const user = userEvent.setup();
    renderForm();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "+ Add an event" }));
    const dialog = screen.getByRole("dialog", { name: "New event" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(within(dialog).getByLabelText("Title")).toHaveFocus();
    expect(document.body.style.overflow).toBe("hidden");
  });

  it("Edit opens the same popup filled with that event", async () => {
    const user = userEvent.setup();
    renderForm();
    await user.click(screen.getByRole("button", { name: "Edit" }));
    const dialog = screen.getByRole("dialog", { name: "Edit event" });
    expect(within(dialog).getByLabelText("Title")).toHaveValue("Quiz night");
  });

  it.each([
    ["Escape", async (u: ReturnType<typeof userEvent.setup>) => u.keyboard("{Escape}")],
    ["the × button", async (u: ReturnType<typeof userEvent.setup>) => u.click(screen.getByRole("button", { name: "Close" }))],
    ["Cancel", async (u: ReturnType<typeof userEvent.setup>) => u.click(screen.getByRole("button", { name: "Cancel" }))],
  ])("%s closes it without saving and gives focus back", async (_label, close) => {
    const user = userEvent.setup();
    renderForm();
    const opener = screen.getByRole("button", { name: "Edit" });
    await user.click(opener);
    await close(user);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(posts).toBe(0);
    expect(document.body.style.overflow).toBe("");
    expect(opener).toHaveFocus();
  });

  it("a click on the backdrop keeps it open", async () => {
    const user = userEvent.setup();
    renderForm();
    await user.click(screen.getByRole("button", { name: "+ Add an event" }));
    await user.click(screen.getByRole("dialog").parentElement!);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("Tab wraps inside the popup", async () => {
    const user = userEvent.setup();
    renderForm();
    await user.click(screen.getByRole("button", { name: "+ Add an event" }));
    const dialog = screen.getByRole("dialog");
    within(dialog).getByRole("button", { name: "Cancel" }).focus();
    await user.tab();
    expect(within(dialog).getByRole("button", { name: "Close" })).toHaveFocus();
  });
});

describe("past events archive automatically", () => {
  const events: EventItem[] = [
    { ...existing, id: "old", title: "Red Hot Friday", start: "2026-11-13T17:30" },
    { ...existing, id: "next", title: "Quiz night", start: "2026-12-04T19:00" },
    { ...existing, id: "series", title: "Piano Bar", start: "2026-11-13T18:30", rrule: "FREQ=WEEKLY;BYDAY=FR;UNTIL=20270101T075959Z" },
  ];
  const renderList = () =>
    render(<EventsForm initial={restaurant} initialEvents={events} today="2026-11-29" />);

  it("opens on Upcoming: a finished one-off is hidden, a running series is not", () => {
    renderList();
    expect(screen.getByRole("button", { name: "Upcoming (2)" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Quiz night")).toBeInTheDocument();
    expect(screen.getByText("Piano Bar")).toBeInTheDocument();
    expect(screen.queryByText("Red Hot Friday")).not.toBeInTheDocument();
  });

  it("Past shows the archived event with a Past badge; All shows everything", async () => {
    const user = userEvent.setup();
    renderList();
    await user.click(screen.getByRole("button", { name: "Past (1)" }));
    const row = screen.getByText("Red Hot Friday").closest("li")!;
    expect(within(row).getByText("Past")).toBeInTheDocument();
    expect(screen.queryByText("Quiz night")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "All (3)" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });

  it("search narrows the list and the counts", async () => {
    const user = userEvent.setup();
    renderList();
    await user.type(screen.getByLabelText("Search your events"), "piano");
    expect(screen.getByRole("button", { name: "Upcoming (1)" })).toBeInTheDocument();
    expect(screen.queryByText("Quiz night")).not.toBeInTheDocument();
    await user.clear(screen.getByLabelText("Search your events"));
    await user.type(screen.getByLabelText("Search your events"), "zzz");
    expect(screen.getByText("No events match that search.")).toBeInTheDocument();
  });
});
