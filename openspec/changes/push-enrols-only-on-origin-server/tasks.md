## 1. Reproduce

- [x] 1.1 Add a test to `scripts/push-host.test.mjs` asserting that activating another server's tab rebinds `currentServerId`, and that the push binding reads the primary connection and nothing that follows the active tab. Verify: on unchanged code, `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types scripts/push-host.test.mjs` fails with "push is bound to the active tab's server, not the session's own" on `byServerId.get(currentServerId)?.context`.

## 2. Fix

- [x] 2.1 In `src/App.tsx`, bind push to `primaryClientContext ?? primary?.context` and gate it on that connection's push capability. Verify: the test from 1.1 passes, and it also forbids `terminalClientContext`, `byServerId` and `currentServerId` in the binding and checks `serverPushes` reads the push connection.
- [x] 2.2 Report the count to the manager only while the window works in the primary server. Verify: a wiring test in `scripts/push-host.test.mjs` asserts the count effect returns early when not working in the primary, and the existing count assertion still passes.
- [x] 2.3 Resolve a banner target on the primary server: while working elsewhere, hold it, go to the primary server and its project, and select the terminal once that project's inventory is present; drop it if the terminal is absent or the window leaves the primary. Verify: a wiring test asserts the target handler checks the primary before reading the inventory and routes through the primary server.

- [x] 2.4 Keep the window's inventory per server, published into the server whose workspace tree a folder belongs to, and keep the published-notifications snapshot with the client it was read from. Verify: a wiring test in `scripts/push-host.test.mjs` asserts both, and `scripts/published-notifications.test.mjs`, `scripts/workspace-inventory.test.mjs`, `scripts/notifications-control.test.mjs` and `scripts/app-badge.test.mjs` pass.

- [x] 2.5 Decide the held banner target and the count report with pure helpers in `src/workspace/pushHost.ts` (`stepHeldNotificationTarget`, `maySessionReportCount`): a held target waits for the session server's collection and for the folder that lists its terminal, and is dropped when the window leaves that server or after 15 seconds; a count is reported only when the collection is the session server's. Verify: behavioural tests in `scripts/push-host.test.mjs` cover colliding ids, a second folder publishing later, leaving, and the deadline.

## 3. Checks

- [x] 3.1 `npm run lint`, `npx tsc -p tsconfig.json --noEmit`, the bounded `node --test` run of `scripts/push-host.test.mjs`, and `openspec validate push-enrols-only-on-origin-server --type change --strict` pass, and `openspec validate --all` reports no failure that is not already on `main`. Verify: each exits 0, and the `--all` failures match `main`'s.
- [ ] 3.2 Open the pull request on `origin` with `tea` and read back every commit status. Verify: each is `success` or `skipped`.
