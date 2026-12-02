import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Emit a self-contained server bundle (.next/standalone) so the production
  // Docker image ships only the files it needs — see Dockerfile / docs/DEPLOY.md.
  output: "standalone",
  // The patched sharp prebuilt library must ship beside its native binding.
  // Next's default trace includes the binding but can omit libvips itself.
  outputFileTracingIncludes: {
    "/*": ["./node_modules/@img/sharp-libvips-*/lib/**/*"],
  },
  // NOTE (2026-08-01, perf/home-lcp-headroom): experimental.inlineCss was
  // measured here and REJECTED. It removes the stylesheet request, but the
  // document grew 26KB → 64KB transfer (the RSC flight payload embeds the CSS
  // text a second time for client-side navigation), and simulated mobile FCP
  // regressed 905ms → 1004ms while LCP barely moved. Don't re-try it without
  // re-measuring.
  // The default `x-powered-by: Next.js` leaks the framework on every response
  // for zero benefit — drop it.
  poweredByHeader: false,
  // E13: a stale service worker is the worst PWA failure mode — a bad /sw.js
  // cached by the browser can outlive several deploys and keep serving old
  // pages with no way for a visitor to escape. Headers are matched BEFORE the
  // filesystem, including files under public/, so this reliably overrides
  // public/'s default `Cache-Control: public, max-age=0`.
  //
  // Works under output:"standalone" — headers resolve at BUILD time into
  // routes-manifest.json and the runtime router applies them ahead of the
  // static serve. Consequence: changing this needs a rebuild + redeploy, never
  // a Render restart (same class as the E09 "restart != env inject" lesson).
  // Short links. /trails is PRINTED on a QR code: never remove or retarget it
  // without a replacement. permanent: false (307) on purpose, so browsers do
  // not cache the target and it can still be changed. The map switcher reads
  // ?view= (src/app/(site)/map/switcher.tsx).
  async redirects() {
    return [{ source: "/trails", destination: "/map?view=trails", permanent: false }];
  },
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache, no-store, max-age=0" }],
      },
      // Site-wide security headers (prod served none of these as of
      // 2026-07-31, curl-verified). Both rules match /sw.js; the keys are
      // disjoint so the sets combine rather than override.
      {
        source: "/(.*)",
        headers: [
          // Deliberately NO `preload` and NO `includeSubDomains`: the apex
          // explorekingstonwa.com stays on WordPress/NameHero, and the other
          // subdomains are not ours to commit to HTTPS. 180 days.
          {
            key: "Strict-Transport-Security",
            value: "max-age=15552000",
          },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // geolocation MUST stay `self`: the side-switcher, near-me sort, and
          // hunt check-ins all call navigator.geolocation.
          // payment stays off everywhere. It was briefly delegated to Zeffy's
          // registration frame on /race for Apple Pay and Google Pay, but Zeffy
          // shows neither on embedded forms (support.zeffy.com, "Supported
          // Payment methods"), so it was reverted on 2026-09-22 (ADR-0008
          // amendment 1). If that changes, the delegation needs `self` too:
          // a page can only pass on a permission it holds.
          {
            key: "Permissions-Policy",
            value: "geolocation=(self), camera=(), microphone=(), payment=()",
          },
          // ENFORCED as of the post-launch hardening pass (2026-08-19). The
          // directive set ran as Content-Security-Policy-Report-Only from
          // launch (2026-08-06) until then, unchanged, with no violations
          // observed in use — the flip changes the header key, and adds three
          // additive-only directives (object-src/base-uri/form-action; the
          // repo renders no <object>/<embed>/<base> and every <form> posts to
          // its own origin).
          //
          // script-src keeps 'unsafe-inline' DELIBERATELY: this app is
          // heavily ISR/static-prerendered, so a per-request nonce is
          // impossible without forcing dynamic rendering everywhere, and
          // hashes cannot cover Next's streamed inline RSC payload scripts
          // (they differ per page and per build). Dropping it is only
          // feasible if the rendering model changes.
          // Why each carve-out exists:
          //   - script-src 'unsafe-inline': RSC/Next bootstrap inline scripts
          //     and the JSON-LD component render inline <script> tags.
          //   - style-src 'unsafe-inline': MapLibre injects style elements.
          //   - worker-src blob:: MapLibre spawns its workers from blob: URLs.
          //   - img-src data: blob: https://images.wsdot.wa.gov: map sprites/
          //     canvases plus the WSDOT webcams hotlinked by
          //     src/lib/data/webcams.ts.
          //   - *.arcgisonline.com (img-src AND connect-src): the /parking
          //     satellite base layer — the single third-party tile source in
          //     the app (ADR-0006 amendment 1, see SATELLITE_TILE_URL in
          //     src/lib/map/basemap.ts). BOTH directives are required because
          //     MapLibre fetches raster tiles with fetch() and then paints
          //     them through an <img>/ImageBitmap. Vector pmtiles and glyphs
          //     remain same-origin from /api/map/tiles/* and /fonts/*.
          //   - frame-src 'self' https://www.zeffy.com: the 5K registration
          //     form is Zeffy's, embedded on /race (ADR-0008 amendment 1). One
          //     exact origin; the frame is only created when a visitor presses
          //     Register, so no Zeffy code loads on a plain page view. Frames
          //     Zeffy opens inside its own page (Stripe, Google) answer to
          //     Zeffy's CSP, not this one. 'self' is restated because
          //     declaring frame-src replaces the default-src fallback, and
          //     Admin → Site content frames the site's own pages as a preview.
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline'",
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: blob: https://images.wsdot.wa.gov https://services.arcgisonline.com",
              "connect-src 'self' https://services.arcgisonline.com",
              "worker-src 'self' blob:",
              "frame-src 'self' https://www.zeffy.com",
              "frame-ancestors 'self'",
              "object-src 'none'",
              "base-uri 'self'",
              "form-action 'self'",
            ].join("; "),
          },
        ],
      },
    ];
  },
};

export default nextConfig;
