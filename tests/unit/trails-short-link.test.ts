// /trails is printed on a QR code, so its target must not drift silently.
// Guards: the page file exists at that exact path, it reads the "trails" view,
// that view still exists in the seed, and the page is never admin-hideable
// (a printed link must not 404 because a page was toggled off).

import { existsSync, readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { HIDEABLE_PAGES } from "@/lib/page-visibility";

const PAGE = path.join(process.cwd(), "src/app/(site)/trails/page.tsx");

describe("/trails printed short link", () => {
  it("exists at the printed path and reads the trails view", () => {
    expect(existsSync(PAGE)).toBe(true);
    const src = readFileSync(PAGE, "utf8");
    expect(src).toMatch(/const VIEW_ID = "trails";/);
    expect(src).not.toMatch(/await assertPageVisible\w*\(/);
  });

  it("points at a view that still exists in the seed", () => {
    const seed = readFileSync(path.join(process.cwd(), "src/lib/data/map-views.ts"), "utf8");
    expect(seed).toMatch(/id: "trails"/);
  });

  it("is not a hideable page", () => {
    expect(HIDEABLE_PAGES.map((p) => p.path)).not.toContain("/trails");
  });

});
