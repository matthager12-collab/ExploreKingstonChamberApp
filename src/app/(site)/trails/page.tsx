import type { Metadata } from "next";
import Link from "next/link";
import { FeatureMap } from "@/components/feature-map";
import { PageHeader, Section } from "@/components/ui";
import { resolveMapView } from "@/lib/map/resolve";
import { getCopyOverrides, copyText } from "@/lib/stores/site-store";

// /trails — the short, permanent address printed on the parks-and-trails QR
// code. It lands straight on the "trails" map view instead of /map, where the
// visitor would first see Food & Drink and have to find the right tab.
//
// THIS URL IS PRINTED. Do not rename or move it, and do not change the view id
// it reads. To change what the map shows, edit the "trails" view in
// /admin/maps; that needs no change here.
//
// Deliberately NOT wired to assertPageVisible/HIDEABLE_PAGES, same as
// /map/restrooms: a printed QR code must never land on a 404 because a page
// was toggled off. resolveMapView() does not gate on `published` either, so
// unpublishing the layer from the /map switcher leaves this page working.

const VIEW_ID = "trails";

export const metadata: Metadata = {
  title: "Parks & trails map",
  description:
    "Map of parks, trails, and walks in and around Kingston, WA, starting from the Edmonds–Kingston ferry.",
};

export const revalidate = 60;

export default async function TrailsPage() {
  const [copy, resolved] = await Promise.all([getCopyOverrides(), resolveMapView(VIEW_ID)]);

  return (
    <>
      <PageHeader
        eyebrow={copyText(copy, "trails.header.eyebrow")}
        title={copyText(copy, "trails.header.title")}
        intro={copyText(copy, "trails.header.intro")}
      />

      <Section>
        <FeatureMap resolved={resolved} height="min(75vh,620px)" />
      </Section>

      <Section>
        <Link
          href="/map"
          className="inline-flex min-h-[44px] items-center rounded-full border border-tide px-5 py-2.5 text-sm font-semibold text-tide-deep hover:bg-tide/5"
        >
          {copyText(copy, "trails.map.link")}
        </Link>
      </Section>
    </>
  );
}
