## 1. Reproduce

- [x] 1.1 Add `apps/terminay-server/test/websocket-ping-flood.test.mjs` with both scenarios (flooding peer that stops reading is dropped; reading peer pinging in sub-cap batches stays connected), using the public `WebSocket#pause()`. Verified by the file existing and running under `node --test`.
- [x] 1.2 Run it against ws 8.22.2 and record the output. Verified by the flood test failing with the connection still open after 200,000 pings, and the reading-peer test passing.

## 2. Upgrade

- [x] 2.1 Bump `ws` to `^8.23.1` in the root `package.json` and `apps/terminay-server/package.json`, and update `package-lock.json`. Verified by `npm ls ws --all` showing a single deduped `ws@8.23.1`, and no nested `node_modules/**/ws` entry in the lockfile.
- [x] 2.2 Add `apps/terminay-server/src/webSocketPongLimit.ts` and spread `WEBSOCKET_PONG_LIMIT` into the relay and local UI `WebSocketServer`s and the hosted pairing host's socket. Verified by `npm run typecheck --workspace @terminay/server` passing and `grep -rn maxPendingAutoPongs` finding only that module, and no `autoPong: false` anywhere in `apps/`, `electron/`, `src/` or `packages/`.
- [x] 2.3 Confirm the advisory is gone. Verified by `npm audit --json` having no `ws` entry.

## 3. Verify

- [x] 3.1 Rerun the regression test on 8.23.1. Verified by both tests passing, including a second client on the same relay staying connected and answered while the flooding peer is dropped.
- [x] 3.2 Run `npm run test --workspace @terminay/server` (bounded `node --test`), `npm run typecheck` and `npm run lint`. Verified by all three exiting 0.
- [ ] 3.3 Rely on CI for Desktop: the Electron build, E2E shards and packaged macOS startup smoke exercise the `electron/remote` clients on the new `ws`. Verified by every PR status reading `success` or `skipped`.
- [x] 3.4 Run `openspec validate --all`. Verified by it exiting 0.
