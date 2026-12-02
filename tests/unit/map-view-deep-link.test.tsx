// @vitest-environment jsdom

// /trails is PRINTED on a QR code. It redirects to /map?view=trails, and the
// map switcher opens on whichever published view ?view= names. These guard
// both halves so the printed link keeps landing on Parks and Trails.

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

vi.mock("@/components/feature-map", () => ({
  FeatureMap: ({ view }: { view?: string }) => <div data-testid="map" data-view={view} />,
}));

import nextConfig from "../../next.config";
import { MapSwitcher } from "@/app/(site)/map/switcher";

const VIEWS = [
  { id: "food-drink", name: "Food & Drink" },
  { id: "trails", name: "Parks and Trails" },
];

function at(search: string) {
  window.history.replaceState(null, "", `/map${search}`);
}

afterEach(() => {
  cleanup();
  at("");
});

describe("/trails printed short link", () => {
  it("redirects /trails to the map's trails view, non-permanently", async () => {
    const redirects = await nextConfig.redirects!();
    expect(redirects).toContainEqual({
      source: "/trails",
      destination: "/map?view=trails",
      permanent: false,
    });
  });
});

describe("MapSwitcher ?view= deep link", () => {
  it("opens on the view named in ?view=", () => {
    at("?view=trails");
    render(<MapSwitcher views={VIEWS} />);
    expect(screen.getByTestId("map")).toHaveAttribute("data-view", "trails");
    expect(screen.getByRole("button", { name: "Parks and Trails" })).toHaveAttribute("aria-pressed", "true");
  });

  it("falls back to the first view for an unknown id", () => {
    at("?view=nope");
    render(<MapSwitcher views={VIEWS} />);
    expect(screen.getByTestId("map")).toHaveAttribute("data-view", "food-drink");
  });

  it("lets the visitor switch away from the linked view", () => {
    at("?view=trails");
    render(<MapSwitcher views={VIEWS} />);
    fireEvent.click(screen.getByRole("button", { name: "Food & Drink" }));
    expect(screen.getByTestId("map")).toHaveAttribute("data-view", "food-drink");
  });
});
