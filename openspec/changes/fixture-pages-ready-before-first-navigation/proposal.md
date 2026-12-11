## Why

Pull requests are blocked by E2E shards that fail for reasons unrelated to their change: a browser-shell spec's first navigation times out on every attempt, so contributors must re-run CI by hand (issue #1116; seen on `e2e/shared-workspace-route-surface.spec.ts`, `e2e/shared-panel-contract-states.spec.ts` and the shared route editor, each failing with `page.goto: Timeout 5000ms exceeded`).

The fixture (`e2e/support/shared-web-shell-fixture.ts`) is a Vite dev server. Its third-party dependency bundle is warm (global setup), but every fixture starts with an empty module compile cache, so a spec's first navigation compiles the page's source modules — over eight hundred for the shared workspace route page — inside Playwright's 5-second navigation budget. On a loaded runner that compile alone exceeds the budget. Each retry starts a fresh worker and a fresh fixture, so it is cold again and fails the same way.

## What Changes

- `startSharedWebShellFixture` returns only once every page its caller names is ready: it requests each page and walks its module scripts and their static and dynamic imports through the server, as a browser would, so every module is compiled and held in memory before the first navigation.
- The walk keeps eight requests in flight. It fails fast: a named page or entry script the server does not serve, a module the server fails to compile (HTTP 5xx), or a walk that exceeds its 120-second bound closes the server and fails the start. An outdated optimized dependency (Vite's 504 while it re-optimizes) is walked again, up to three times.
- Callers name those pages (`pages`); the default is the shared web shell page. `port` moves into the same options object.
- The starting hook or test reserves the walk's bound before the walk and keeps only the time it used afterwards, so a slow compile on a loaded runner neither fails the hook nor eats its own steps' budget. Navigation and action timeouts and retries are unchanged.
- Each fixture reports the modules it has compiled (`compiledModules()`), so a test can prove a navigation compiled nothing.
- New `e2e/shared-web-shell-fixture-readiness.spec.ts`: for each affected page, a fresh fixture, a CPU-throttled browser, and a first navigation that must fit the navigation budget and compile no module.
- New `scripts/shared-web-shell-fixture-warm.test.mjs` (in `npm run smoke`): the walk's import following and its failure modes against a stand-in server.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `pull-request-ci`: adds "Browser-shell fixture pages are ready before the first navigation".

## Impact

- `e2e/support/shared-web-shell-fixture.ts` (readiness walk, compile record, options object, hook time reservation).
- Every spec that starts the fixture names its pages: `direct-browser-bootstrap-failure`, `mobile-dictation`, `server-desktop-browser`, `server-desktop-real`, `settings-dictation-install`, `settings-remote-access`, `shared-auxiliary-routes`, `shared-panel-contract-states`, `shared-production-routes`, `shared-route-editor-surface`, `shared-workspace-route-surface`, `workspace-sidebar-resize`; the `shared-responsive-shell` and `task20-*` specs keep the default page.
- New `e2e/shared-web-shell-fixture-readiness.spec.ts` and `scripts/shared-web-shell-fixture-warm.test.mjs`; `package.json` `smoke` runs the latter.
- No product, API, preload or UI change. No new dependency. No CI workflow change.
