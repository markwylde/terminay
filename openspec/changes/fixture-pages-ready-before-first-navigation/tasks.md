## 1. Reproduce

- [x] 1.1 Add an E2E spec that starts a fresh fixture under simulated CI load (busy threads on every core, six-times Chromium CPU throttling) and makes a first `page.goto` to `shared-workspace-route-surface.html`, `shared-panel-contract-states.html` and `shared-route-editor-surface.html` under the project's 5-second navigation budget. Verified: on unchanged code `timeout 1500 npm run test:e2e -- e2e/shared-web-shell-fixture-readiness.spec.ts` fails two pages on all three attempts with `page.goto: Timeout 5000ms exceeded`.

## 2. Fix

- [x] 2.1 In `e2e/support/shared-web-shell-fixture.ts`, replace the entry `warmupRequest` calls with `warmSharedWebShellPages`: walk each named page's module scripts (any attribute order) and static and dynamic imports over HTTP, scanning only JavaScript responses, skipping a 404 for a text-matched import, failing on a missing named page or any 5xx, bounded by an abort signal; close the server if it throws. Verified: `timeout 130 node --test --test-force-exit --test-timeout=120000 --experimental-strip-types scripts/shared-web-shell-fixture-warm.test.mjs` passes (import following, 500, 404, non-JavaScript, abort).
- [x] 2.2 Take `{ port, pages }` options in `startSharedWebShellFixture`, defaulting `pages` to the shared web shell page; reserve the 120-second bound on the current hook or test before the walk and settle to the time used after; record compiled modules through a `transform` plugin as `compiledModules()`. Verified: `npx biome lint` reports nothing for the changed files, and `tsc` over the fixture and readiness spec reports no error in them.
- [x] 2.3 Name the pages each fixture-starting spec opens, and pass `{ pages: [] }` from `prebundleSharedWebShellDependencies`. Verified: every fixture spec passes in `npm run test:e2e` (`server-desktop-real` skips without a pairing server, as on `main`).
- [x] 2.4 Make the kept readiness spec a single `@heavy` test that, for each page, starts a fresh fixture, throttles the browser six times, and requires the first navigation to fit the navigation budget and add nothing to `compiledModules()`; drop the busy threads so it cannot starve other workers. Verified: it passes with the fix, and fails all three attempts on unchanged code plus the compile record (859 modules compiled during the first load).
- [x] 2.5 Add `scripts/shared-web-shell-fixture-warm.test.mjs` to the `--experimental-strip-types` group of `npm run smoke`. Verified: `grep -c shared-web-shell-fixture-warm package.json` prints 1.

## 3. Check

- [x] 3.1 Run `timeout 2400 npm run test:e2e -- --repeat-each=5 e2e/shared-web-shell-fixture-readiness.spec.ts e2e/shared-workspace-route-surface.spec.ts e2e/shared-panel-contract-states.spec.ts e2e/shared-route-editor-surface.spec.ts`, then every other fixture spec once. Verified: every run passes.
- [x] 3.2 Run `timeout 300 node --test --test-force-exit --test-timeout=120000 --experimental-strip-types scripts/prebundle-e2e-vite-deps.test.mjs scripts/e2e-container-contract.test.mjs scripts/e2e-shard-test-list.test.mjs scripts/e2e-real-shard-list.test.mjs`. Verified: all pass.
- [x] 3.3 Run `npm run lint`, `openspec validate fixture-pages-ready-before-first-navigation` and `openspec validate --all`. Verified: lint and the change validate exit 0; `--all` reports failures only in other, pre-existing changes.
