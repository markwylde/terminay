## 1. Reproduce issue #786

- [x] 1.1 Add `test/fixtures/leftover-processes.mjs` (live processes whose command line, working directory or environment names a root, via `/proc`), `test/fixtures/force-exited-standalone.mjs` and `test/standalone-force-exit-cleanup.test.mjs`. Verified by 1.2.
- [x] 1.2 With the fixture written the way `standalone-server-desktop.test.mjs` starts its server today (inline `spawn`, cleanup in `finally`), run `node --test --test-force-exit --test-timeout=120000 test/standalone-force-exit-cleanup.test.mjs` from `apps/terminay-server` with the host's `TERMINAY_*` variables unset. Verified: it fails, listing the surviving `dist/cli.js start`, `holderEntry.js`, `Xtigervnc`, the XFCE session and the extension hosts. Output recorded for the PR's Reproduction section.

## 2. Helper

- [x] 2.1 Rework `test/fixtures/standalone-server.mjs`:
  - exports `spawnStandaloneServer`, `readiness`, `startStandaloneServer` and `standaloneStartArgs`;
  - the test passes full arguments; `passphrase: null` means no descriptor 3; `t` is optional;
  - `stop()` keeps the root, with a configurable grace period and an `entry` override;
  - the process-end hook covers `exit`, `SIGINT`, `SIGTERM` and `SIGHUP`;
  - removal makes the root writable first and retries;
  - Windows falls back to the server process itself.

  Verified by 2.2 and 2.3.
- [x] 2.2 Add `test/standalone-server-helper.test.mjs`, run against a stand-in server script in `test/fixtures/`. It covers:
  - SIGTERM ignored: the whole group is killed after the grace period;
  - exit before readiness: the rejection names stderr, and the root is removed after the test;
  - `stop()` then a second start on the same root keeps its files;
  - a read-only directory under the root is removed after the test;
  - inherited `TERMINAY_*` variables are absent, the test's own `env` wins, and `TERMINAY_SESSION_HOLDER=0` is the default.

  Verified: it passes.
- [x] 2.3 Extend `standalone-force-exit-cleanup.test.mjs` to three cases: timeout, `process.exit()` before cleanup (the fixture exits instead of hanging when told to), and SIGTERM to the runner. The fixture waits for a display server only when one is installed, and the leftover scan also reads `/proc/<pid>/environ`. Verified: all three pass. With the helper's process-end hook disabled, the `process.exit()` and SIGTERM cases fail.

## 3. Migrate the standalone tests

- [x] 3.1 Move the long-running servers in these eight files to the helper, keeping each test's assertions and `withoutServerDesktop` calls: `standalone-server-desktop` (still disables its desktop first), `standalone-pixel`, `standalone-settings-migration`, `standalone-storage-failure`, `standalone-restored-project-files` (restart on one root), `standalone-mcp` (`startServer`), `standalone-pairing-handoff` (the foreground test) and `hosted-pairing-approval-flow` (the `--expose hosted` test, without a passphrase). Verified by `grep -n "dist/cli.js" apps/terminay-server/test/*.test.mjs` showing only short-lived invocations that exit by themselves, and by 4.1.

## 4. Review fixes

- [x] 4.0 Fold in the code reviews:
  - a reaper for SIGKILL of the test process or its group, plus a fourth regression case that fails without it;
  - no group signal after a server has exited (group ids can be reused);
  - root removal retries as before, and stops a root's servers before removing it;
  - `readiness` rejects on `close`, with a limit and the server's stderr;
  - early root removal (`removeRootAfter`) in tests whose setup precedes the server;
  - the regression test's own cleanup and `fileURLToPath`;
  - an atomic state file;
  - zombie-aware checks;
  - the env restore in the helper test;
  - after-hook order in `hosted-pairing-approval-flow`;
  - the three short-lived CLI tests through the helper.

  Verified by 5.1.

## 5. Verify

- [x] 5.1 Build first with `npx turbo run build --filter=@terminay/server...` and `npm run build:postcompile --workspace @terminay/server`. Then, from `apps/terminay-server`, with the host's `TERMINAY_*` unset, run `node --test --test-force-exit --test-timeout=120000 test/*.test.mjs`. Check `hosted-pairing-approval-flow`'s `--expose hosted` test runs rather than skips, or run it with the WebRTC runtime staged. Afterwards, list processes under `/tmp/terminay-*` test roots and confirm none are left. Verified by passing output and an empty listing.
- [x] 5.2 Run `npm run lint`, `openspec validate standalone-tests-leave-nothing-running` and `openspec validate --all`. Verified by clean output. The change is archived after merge in its own pull request, at which point `openspec validate --all --archived` is run.
