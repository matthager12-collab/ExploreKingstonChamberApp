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

const renderForm = () => render(<EventsForm initial={restaurant} initialEvents={[existing]} />);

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
