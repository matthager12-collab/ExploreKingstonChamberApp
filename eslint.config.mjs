import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  // LINT-BASELINE (E02): pre-existing errors in frozen files, downgraded not fixed.
  // These ten client components error on unmodified `main` under exactly five rules.
  // Fixing them would change runtime behavior (deploy posture forbids it this epic),
  // so we downgrade the five rules to "warn" for ONLY these files — the occurrences
  // still print as warnings, and every other file + all other rules stay at error.
  // Policy: entries may only ever be REMOVED (when a later epic that owns a file
  // actually fixes it, delete that file from the list), never ADDED without an
  // explicit ask-first. See docs/TESTING.md.
  //
  // E22 REPOINTED seven of these into the (site) route group. That is not an
  // addition — it is the same ten files at their new paths after a pure `git mv`
  // (R100, zero content changed). It has to happen in the same commit as the
  // move: the moment a path here stops matching, that file's pre-existing
  // occurrences go back to being ERRORS and `npm run lint` fails the build. The
  // failure is a nasty one to read, because it points at frozen files and reads
  // as "E22 broke the map editor" when nothing in them changed at all.
  //
  // REPOINTED AGAIN, same reason: /admin moved out of (site) into its own
  // (admin) route group so it stops rendering the public tourist navigation
  // above its own nav. Pure `git mv`, zero content changed — and this list had
  // to move in the same commit, exactly as the E22 note above warns. It did
  // not, and the 32 "errors" that appeared pointed at frozen map editors
  // nobody had touched. The comment predicted its own failure precisely.
  //
  // The ferry-nav-feedback fix repointed the home page again after its pure
  // R100 `git mv` into (site)/(home) — the scoped segment that carries the
  // instant-nav loading boundary without wrapping /es (see
  // tests/unit/hidden-page-404-guard.test.ts). Same file, same one
  // pre-existing occurrence, new path.
  {
    files: [
      "src/app/(admin)/admin/accounts/manager.tsx",
      "src/app/(admin)/admin/map/editor.tsx",
      "src/app/(admin)/admin/maps/editor.tsx",
      "src/app/(site)/ferry/(board)/ferry-board.tsx",
      "src/app/(site)/(home)/page.tsx",
      "src/app/(site)/portal/nonprofit/\\[id\\]/editor.tsx",
      "src/app/(site)/webcams/webcam-grid.tsx",
      "src/components/feature-map.tsx",
      "src/components/hunt-player.tsx",
      "src/components/visitor-survey.tsx",
    ],
    rules: {
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/refs": "warn",
      "react-hooks/immutability": "warn",
      "react-hooks/purity": "warn",
      "react/no-unescaped-entities": "warn",
    },
  },
  // E05: the Postgres client is data-layer-only. Everything else goes through
  // the data layer (src/lib/db/records.ts, PR 2) or a store module above it.
  // `patterns` catches relative/deep specifiers a paths-only rule would miss;
  // the dependency-cruiser rule `db-client-only-via-db-layer` is the
  // resolver-aware backstop for anything importy that eslint can't see.
  {
    files: ["src/**/*.{ts,tsx}", "scripts/**/*.{ts,mjs}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@/lib/db/client",
              message:
                "Only src/lib/db/** may import the DB client — go through the data layer.",
            },
          ],
          patterns: [
            {
              group: ["**/lib/db/client", "**/lib/db/client/**"],
              message:
                "Only src/lib/db/** may import the DB client — go through the data layer.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/lib/db/**/*.ts"],
    rules: {
      "no-restricted-imports": "off",
    },
  },
]);

export default eslintConfig;
