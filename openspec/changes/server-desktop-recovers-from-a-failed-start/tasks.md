## 1. Retry a failed start

- [x] 1.1 `ServerDesktopService.enable` stops a live holder whose phase is `failed` before it refreshes. Verified by `server-desktop-service.test.mjs` "asking to turn on a desktop that failed to start stops that holder and starts a fresh one" and "turning on a desktop that is running leaves its holder alone".
- [x] 1.2 **Try again** for a failed start calls turn on (`server.desktop.enable`), and **Check again** keeps asking for the status. Verified by `npm run typecheck` and the `serverDesktopModel` tests.

## 2. Name the cause and survive a host with no watches left

- [x] 2.1 `pathAppears` polls when `fs.watch` throws. Verified by `server-desktop-holder.test.mjs` "a path is still seen to appear when the host has no directory watch left".
- [x] 2.2 The failed-start reason separates an exit, a timeout and a failed wait. Verified by reproducing an exhausted inotify table on the developer machine before the fix, and by the holder unit tests.

## 3. Cookie follows the display number

- [x] 3.1 `prepareCookie` writes the kept cookie for the current display number, atomically and at mode 0600. Verified by the real-display test "a cookie written for another display number is rewritten for the display in use, keeping the cookie" on Debian bookworm and trixie, and by the `readXauthorityCookie` unit test.

## 4. Holder never recreates its data directory

- [x] 4.1 Holder `begin` uses a non-recursive `mkdir`. Verified by `server-desktop-holder.test.mjs` "a holder whose data directory is gone fails to start and recreates nothing".

## 5. Tests leave no desktop behind

- [x] 5.1 Standalone server tests that do not exercise the desktop write the off record before starting, through `test/fixtures/without-server-desktop.mjs`. Verified by running the standalone suite and finding no `Xtigervnc` or holder process afterwards.

## 6. Verify

- [x] 6.1 `openspec validate server-desktop-recovers-from-a-failed-start --strict` passes, and `openspec validate --all` reports the same failures as `main` and no new ones.
- [ ] 6.2 Pull-request CI statuses are all `success` or `skipped`.
