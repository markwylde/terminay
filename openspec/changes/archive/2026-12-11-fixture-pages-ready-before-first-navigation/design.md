## Context

Browser-shell specs start a Vite dev server per spec file in `beforeAll` (`startSharedWebShellFixture`) and navigate to fixture pages under `e2e/fixtures/`, or to `/remote.html` and `/server.html`. Global setup already commits Vite's dependency optimizer (requirement "Warm browser-fixture dependency cache"), so third-party code is pre-bundled. Source modules are not: a dev server compiles each one on its first request and keeps the result in memory for that server's lifetime only. The previous readiness step, `warmupRequest` on `/src/remote/main.tsx` and `/src/web/serverEntry.ts`, did not cover the fixture pages' own entries and did not wait for imports.

Evidence, all through `npm run test:e2e` in the E2E container:
- With unchanged code, every core busy and the browser throttled six times, the first load of `shared-workspace-route-surface.html` and `shared-route-editor-surface.html` exceeded 5 seconds on all three attempts; `shared-panel-contract-states.html` took 5.2 seconds. With the pages compiled first, the same loads took 1.1 to 1.9 seconds.
- With unchanged code (plus only the compile record), the first load of `shared-workspace-route-surface.html` compiled 859 modules. With the fix it compiles none.

The change stays inside the E2E harness and crosses no product security boundary: the fixture server binds to `127.0.0.1` as before, and the walk only requests same-origin URLs from it. It does touch the CI budget boundary of ADR-0036 (five-minute run, eighteen test-level shards): the compile moves from a test's first navigation into its starting hook, so shard time is about unchanged, and the new readiness test carries `@heavy` so the shard planner weights it.

## Goals / Non-Goals

**Goals:**
- A fixture is ready before its first navigation: no navigation pays for compiling the page.
- A compile problem fails the starting hook with a clear error, inside a bound.

**Non-Goals:**
- Raising `navigationTimeout`, `actionTimeout` or the retry count.
- Replacing the dev server with a production build of the fixtures.
- Sharing one fixture server across spec files.

## Decisions

1. **Walk the page graph over HTTP before returning.** For each named page, the fixture fetches the HTML, takes every `<script type="module" src>` (attributes in any order), then fetches every same-origin specifier after `from`, `import` or `import(` (one leading comment of up to 200 characters allowed, so matching stays linear on multi-megabyte dependency chunks) in each JavaScript response, until no new URL appears. A pool keeps up to eight requests in flight for the whole walk, not only while the queue is non-empty, and the first failure aborts the rest. Requests go through the same server pipeline the browser uses, so the browser's first navigation reads only compiled modules from memory. Alternatives: `server.warmupRequest` on the entries — it does not await imports and never follows dynamic ones; Vite's module graph — it only knows imports after their importer is compiled, so it needs the same walk; `vite build` of the fixtures served from memory — several specs rely on dev-server behaviour (`/remote.html`, `/server.html`, React development builds), and a production build of the web shell adds minutes to every shard.
2. **Textual matching, tolerant only where it is safe.** Import detection is a regular expression over compiled output, so it can match text that is not an import. A matched import the server answers 404 is skipped: the browser never asks for it. A named page or an entry script that is not served, or any 5xx compile error, fails the walk. Responses that are not JavaScript (images, raw CSS) are fetched but not scanned.
3. **An outdated optimized dependency is walked again.** Vite answers 504 for a module whose dependency it is still optimizing, then reloads that module's importers. The walk retries from the pages up to three times, half a second apart, so the new dependency URLs are compiled; already compiled modules are served from memory, so a retry is cheap. A dependency that never settles fails the start. The global setup does not walk pages: Vite's dependency scan already covers every HTML entry in the repository, including the fixture pages and their dynamic imports.
4. **Callers name their pages.** Each spec passes the pages it opens; the default is the shared web shell page, which `fixture.url` names; global setup passes none. Alternative: always walk every page under `e2e/fixtures/` plus the remote and server entries. Rejected: about 1,200 modules per spec file, mostly unused, in every shard. A page a spec opens but does not name is compiled on demand as before.
5. **Reserve the bound, then settle.** Before the walk, the fixture adds the walk's 120-second bound to the current hook's or test's timeout (`test.info().setTimeout`), and afterwards, whether the walk succeeded or failed, sets the timeout to the original plus the time actually used. A fixture with no pages changes no timeout. The walk itself is aborted at the bound, closing the server. Outside a test (global setup) there is no deadline to move. In a `beforeAll` hook, `test.info().timeout` reads the project default, so a hook that raised its own timeout before starting a fixture would be reset to the default plus the walk; no current caller does, and starting the fixture first keeps it correct.
6. **Prove readiness by counting compiles.** The fixture registers a Vite plugin whose `transform` hook records each compiled module id, exposed as `compiledModules()`. The readiness spec requires the record to be non-empty after the walk, the page's application to mount without a page error, the first navigation to each affected page to add nothing to the record, and to finish within the navigation budget under six-times Chromium CPU throttling. This is deterministic on any machine. Loading every core with busy threads reproduced the CI timeout, but it would starve sibling workers and other shards on a shared runner, so the kept test throttles only its own page.

## Risks / Trade-offs

- [A spec opens a page it did not name] → That page is compiled on demand as before; the option's documentation tells callers to name every page.
- [A missed import, for example a worker URL built at runtime] → It is compiled on demand as before; the readiness spec fails if one of the affected pages hits this.
- [The reserved bound lengthens a genuinely hung hook] → A hung walk is aborted at 120 seconds with an error, well inside the shard's eight-minute global timeout.

## Migration Plan

None. Test-harness change only; rollback is reverting the commit.

## Open Questions

None.
