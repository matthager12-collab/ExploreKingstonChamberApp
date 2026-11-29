// The /ferry page header, rendered OUTSIDE the segment's loading boundary.
//
// WHY A LAYOUT (2026-11-29): the header's intro paragraph is the page's
// Lighthouse LCP element. When it lived in page.tsx it sat inside the
// loading.tsx Suspense boundary, so a direct load painted the skeleton first
// and React 19.2 held the streamed body's reveal until ~300ms after that
// paint (its Suspense reveal throttle). Lantern then counted every request
// hydration started in that window (Link prefetches, chunk preloads) against
// LCP, and the CI median sat at ~4315ms against a 4300ms budget. A segment's
// layout renders above its own loading.tsx, so the header now ships in the
// first HTML flush and the boundary only covers the slower body below it.
//
// Client navigation keeps its instant feedback: a dynamic route with a
// loading.tsx is partially prefetched, and that prefetch includes the shared
// layouts above the boundary (bundled docs, 01-getting-started/
// 04-linking-and-navigating.md §Streaming). The boarding-pass card refetches
// /api/ferry/status on mount, so a header served from a prefetch does not
// show a stale pass status.
//
// The visibility gate runs here as well as in page.tsx. Here it runs before
// anything streams, so a hidden /ferry now answers with a real HTTP 404
// instead of the not-found body under a 200 (the trade-off the old
// loading.tsx documented). page.tsx keeps its own call for the
// visibility-gate guard test.

import type { ReactNode } from "react";
import { PageHeader } from "@/components/ui";
import { getTerminalStatus } from "@/lib/wsf";
import { getCopyOverrides, copyText } from "@/lib/stores/site-store";
import { assertPageVisible, HiddenPageBanner } from "@/lib/page-visibility";
import { BoardingPassStatusCard } from "@/components/boarding-pass-status";
import { getEffectiveBoardingPass } from "@/lib/stores/boarding-pass-store";
import { getSide } from "@/lib/side-server";
import { SideSwitcher } from "@/components/side-switcher";

export default async function FerryBoardLayout({ children }: { children: ReactNode }) {
  const hiddenPreview = await assertPageVisible("/ferry");
  const [kingston, copy, side, boardingPass] = await Promise.all([
    getTerminalStatus("kingston"),
    getCopyOverrides(),
    getSide(),
    getEffectiveBoardingPass().catch(() => null),
  ]);
  const serverNow = new Date().toISOString();

  return (
    <>
      {hiddenPreview && <HiddenPageBanner />}
      {side === "edmonds" ? (
        <PageHeader
          eyebrow={copyText(copy, "ferry.header.edmonds.eyebrow")}
          title={copyText(copy, "ferry.header.edmonds.title")}
          intro={copyText(copy, "ferry.header.edmonds.intro")}
        >
          <div className="pt-4"><SideSwitcher side={side} tone="light" /></div>
          <BoardingPassStatusCard key={serverNow} initial={boardingPass} checkedAt={serverNow} side={side} waitEstimate={kingston.waitEstimate}
            navigation={{ pass: copyText(copy, "ferryLine.navButtonPass"), terminal: copyText(copy, "ferryLine.navButton") }} />
        </PageHeader>
      ) : (
        <PageHeader
          eyebrow={copyText(copy, "ferry.header.eyebrow")}
          title={copyText(copy, "ferry.header.title")}
          intro={copyText(copy, "ferry.header.intro")}
        >
          <div className="pt-4"><SideSwitcher side={side} tone="light" /></div>
          <BoardingPassStatusCard key={serverNow} initial={boardingPass} checkedAt={serverNow} side={side} waitEstimate={kingston.waitEstimate}
            navigation={{ pass: copyText(copy, "ferryLine.navButtonPass"), terminal: copyText(copy, "ferryLine.navButton") }} />
        </PageHeader>
      )}
      {children}
    </>
  );
}
