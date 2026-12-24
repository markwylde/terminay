## 1. Shared format (terminay)

- [x] 1.1 `packages/protocol/src/serverSummary.ts`: shape, limits, name cleaning and checker, exported from the package, with `packages/protocol/test/fixtures/server-summary-vectors.json` of accepted and refused summaries (protocol tests, `@covers server-summaries: A client checks a summary before using it`)

## 2. Server (terminay)

- [x] 2.1 `packages/server-core/src/serverSummary`: counts from activity, workflows, bots and workspace, leaving out what ordinary clients do not see (unit tests per scenario of "Summary contents" and "What a summary counts")
- [x] 2.2 Host figures: CPU from two readings or one under 60 s old, a memory reader that starts no `netstat` or `ioreg`, `statfs` disk space, one shared read per 5 s, single-flight with a 2 s limit, nulls on failure (unit tests with a fake reader and clock, including a hung volume and an hour idle)
- [x] 2.3 `/api/summary` in the hosted peer host: ticket spent and peer marked before any await, versions, summary peers in their own registry with its limits, refusal of everything else, closing on idle, revocation and stop (peer host tests, including a workspace open on the same device, the two requests racing, the handshake bound and pinned ports)
- [x] 2.4 Wire it for the standalone server, one registry across hosted and direct hosts, and for the embedded server through rotation, identity reset and stop (composition tests in `apps/terminay-server` and `electron`)
- [x] 2.5 Update the tests that cover the modified requirements (`apps/terminay-web/test/framed-connection-host.test.mjs`, `scripts/authenticated-webrtc-adversarial-harness.test.mjs`) where their wording changed (both suites pass)
- [x] 2.6 Sync the specs and tag a test for every `server-summaries` requirement (`node scripts/spec-coverage.mjs` with no new gap, `openspec validate --all`)

## 3. Relay (terminay.com)

- [x] 3.1 Admit device clients on the App Server host from the App Server origin only, and refuse pairing, host and foreign-origin use there (`specs/signaling.test.mjs`)

## 4. Web app (terminay.com)

- [x] 4.1 `summary.js`: the checker, against a copy of the shared vectors in `specs/support` (`specs/serverSummary.test.mjs`; the two files are identical)
- [x] 4.2 `summaryConnection.js`: join, verify, prove, ask, close; a signed removal, a changed host key and `Not found` are told apart from silence, and a server that closes after answering is respected (tests with a fake peer and relay)
- [x] 4.3 `summarySchedule.js`: 4 at a time, visible first, 8 s, back-off, hidden, framed, live status off, and the per-origin lock (tests with a fake clock)
- [x] 4.4 `serverList.js`: order, colour, icon and live status stored apart from bookmarks; forget removes them (store tests, including a malformed record and unchanged bookmarks)
- [x] 4.5 Header: account and notifications menus, every existing sign-in, sync, failure and notification behaviour kept (existing account and push browser tests, updated)
- [x] 4.6 List and rows: rings, busy, figures, critters, unread badge, every row state in the design table (browser tests)
- [x] 4.7 Reorder: one-second hold, scroll wins before that, Alt+arrows, announced to screen readers (browser tests with touch and mouse)
- [x] 4.8 Details: open, open in new tab, name, colour, icon, notifications, live status, sync state, server id, forget (browser tests)
- [x] 4.9 Guided setup and first visit; pairing links opened from outside still land on Save and connect (browser tests)
- [x] 4.10 Light and dark, phone and desktop, keyboard and screen reader names, no text clipped at 320 px (browser tests and screenshots)
- [x] 4.11 New files in the build list, app manifest and service worker; `@markwylde/chara` vendored with its licence (build and manifest tests)
- [x] 4.12 Appearance choice, dark by default (browser test on a light and a dark system)
- [x] 4.13 The manager's policy is unchanged: `connect-src 'self'` and Trusted Types with no string markup, critters included (browser test that fails on any policy violation)
- [x] 4.14 `specs/remote.md`, README and the docs pages that describe the manager (docs build and `specs/remote-docs.test.mjs` pass, and no page still says **Add new connection**)

## 5. End to end

- [x] 5.1 A real server and a real browser: the list shows Online and figures without downloading a bundle, then Open works (`specs/e2e` against this branch of terminay; `server-summary-peers.test.mjs` shows that a summary announces no device)
- [x] 5.2 Terminay's own suites after a build: package, server and script tests with `--test-force-exit --test-timeout=120000`, and `npm run test:e2e` in Docker for the remote access specs, to show that nothing else moved
- [x] 5.3 Screenshots of the key states on phone and desktop, dark and light, taken by the terminay.com browser tests
