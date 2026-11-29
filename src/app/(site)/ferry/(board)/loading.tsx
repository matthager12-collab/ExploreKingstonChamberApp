// Instant-navigation skeleton for /ferry, the dead-click route: dynamic via
// cookies(), cold renders measured at 6.6-8.5s, and without a loading.tsx a
// dynamic route prefetches NOTHING, so a nav tap showed zero feedback. See
// src/components/route-loading-skeleton.tsx for the placement rationale.
//
// This boundary sits BELOW ./layout.tsx, which renders the real page header,
// so the skeleton is body-only. Keeping the header out of the boundary is
// what keeps the Lighthouse LCP element (the header intro) in the first HTML
// flush; see the note at the top of ./layout.tsx.

import { RouteLoadingSkeleton } from "@/components/route-loading-skeleton";

export default function Loading() {
  return <RouteLoadingSkeleton header={false} />;
}
