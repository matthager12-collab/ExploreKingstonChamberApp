"use client";

// Client-side view switcher for /map. FeatureMap is a client component and the
// selection needs local state, so this thin wrapper owns the pill buttons and
// swaps which view FeatureMap renders.
//
// Deep links: /map?view=<id> opens on that view (e.g. /map?view=trails). /trails
// redirects there and is PRINTED on a QR code, so keep honouring `view`. It is
// read on the client after mount, not via searchParams in the page, so /map
// stays statically rendered. An unknown or unpublished id is ignored.

import { useState, useSyncExternalStore } from "react";
import { FeatureMap } from "@/components/feature-map";
import { EditableText } from "@/lib/copy-context";

interface SwitcherView {
  id: string;
  name: string;
  description?: string;
}

// The query string never changes under a mounted page here, so there is nothing
// to subscribe to; the server snapshot is null (no deep link during prerender).
const noSubscribe = () => () => {};
const readViewParam = () => new URLSearchParams(window.location.search).get("view");

export function MapSwitcher({ views }: { views: SwitcherView[] }) {
  // null until the visitor taps a pill; until then the ?view= deep link (if it
  // names a published view) wins over the first view.
  const [picked, setSelected] = useState<string | null>(null);
  const wanted = useSyncExternalStore(noSubscribe, readViewParam, () => null);
  const linked = wanted && views.some((v) => v.id === wanted) ? wanted : null;
  const selected = picked ?? linked ?? views[0]?.id ?? "";
  const active = views.find((v) => v.id === selected);

  if (views.length === 0) {
    return (
      <EditableText
        as="p"
        className="text-ink-soft"
        copyKey="mapswitcher.empty"/>
    );
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-2">
        {views.map((v) => (
          <button
            key={v.id}
            type="button"
            onClick={() => setSelected(v.id)}
            aria-pressed={v.id === selected}
            className={`rounded-full px-4 py-1.5 text-sm font-semibold transition-colors ${
              v.id === selected
                ? "bg-sound text-white"
                : "border border-sand bg-white text-sound-deep hover:bg-shell"
            }`}
          >
            {v.name}
          </button>
        ))}
      </div>

      <FeatureMap view={selected} height="min(70vh,560px)" />

      {active?.description && (
        <p className="mt-3 max-w-2xl text-ink">{active.description}</p>
      )}
    </div>
  );
}
