Groups 1.1–1.3 are seen to fail on the unchanged code. One case, disposal cancelling a retry, also passes there.

## 1. Reproduce as failing tests

- [x] 1.1 Supervisor: start fails then succeeds is retried; stop precedes retry; backoff caps at 60 s and stops after 20; events re-arm it; a teardown that never ends does not block; disable, crash and quarantine cancel; late result is fenced; failed-pending-failed keeps backing off. Verified by fake-clock tests in `session-source-supervisor.test.mjs` failing first.
- [x] 1.2 Extension: a hung harness does not block another; failed harness relaunches alone; restart during a hung start makes no second instance. Verified by `source.test.mjs` failing first.
- [x] 1.3 Reducer: idle agent CLI while unsettled is unknown; output, progress, settle, acknowledgement, close, echo, claimed-session and trigger cases. Verified by `activity-unsettled.test.mjs` failing first.

## 2. Extension API

- [x] 2.1 Add optional `publisher.readiness` with bounded validation and harness support; version 3.8.0, with the public harness, README author reference and compatibility fixtures updated, and the author example left as a source that never calls it. Verified by extension-api tests for bounds, replacement and order, including an author that never calls it.

## 3. Host

- [x] 3.1 Carry readiness frames from child to host to supervisor. Verified by a real-child test that a hung harness leaves the source live and rejects undeclared ids.
- [x] 3.2 Supervisor state, retry, fencing, failed-harness relaunch. Verified by 1.1 passing, and a real-child test whose first start exceeds the deadline and later recovers without a new child pid.
- [x] 3.3 A crashed, restarting or quarantined host of an enabled extension is unsettled; a disabled one, or agent status off, is settled. Verified by supervisor tests for each.

## 4. Built-in agents

- [x] 4.1 One instance per harness, prompt start, independent stop. Verified by 1.2 and the existing suite passing.
- [x] 4.2 Pin the new API version in the official extensions that use it. Verified by the packed and packaged-runtime tests.

## 5. Activity

- [x] 5.1 Unsettled projection in the reducer and service, wired in every composition. Verified by 1.3 and a test that restart, adopt, then settle produces no finished event.
- [x] 5.2 Client projection, MCP `unknown`, triggers and waits. Verified by client-core, MCP and event-fanout tests, and an inactivity wait held before, during and after unknown.

## 6. Presentation

- [x] 6.1 Source state in the extension summary with change events. Verified by management and client-core tests.
- [x] 6.2 Reconnecting, Starting and pending rows; neutral unknown indicator on every fallback surface, honouring tracking and indicator settings. Verified by UI unit tests and an E2E spec with screenshots through `npm run test:e2e` (Docker).

## 7. Upstream and finish

- [x] 7.1 Fix the Antigravity scan in an `all-your-agents` worktree, test first (holder scans bounded for N conversations; stop ends a scan). Verified by its suite. Publishing the release and then bumping the pin are the user's; neither blocks this change.
- [x] 7.2 Run the new timing-sensitive tests 50 times, normally and under CPU load, each run under `timeout` after building workspace dependencies. Verified by zero failures.
- [x] 7.3 `openspec validate --all`, lint, typecheck and affected suites. Verified by this change validating, no new validation failures against `origin/main`, and the rest clean.
