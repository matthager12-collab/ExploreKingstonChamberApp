# Self-hosted fonts

Loaded with `next/font/local` (src/app/layout.tsx, src/app/(site)/(home)/page.tsx)
instead of `next/font/google`, so `next build` never downloads from Google
Fonts. A build that fetched them failed intermittently in CI with
"Can't resolve '@vercel/turbopack-next/internal/font/google/font'".

Latin subsets as served by Google Fonts on 2026-11-29:

- `inter-latin-wght.woff2`: Inter, variable weight 400 to 700. SIL Open Font License 1.1 (https://openfontlicense.org).
- `outfit-latin-wght.woff2`: Outfit, variable weight 400 to 700. SIL Open Font License 1.1.
- `satisfy-latin-400.woff2`: Satisfy, 400. Apache License 2.0.
