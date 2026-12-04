## 1. Reproduce

- [x] 1.1 Add `packages/server-core/test/session-holder-watch-unavailable.test.mjs`, which replaces `fs.watch` to throw EMFILE/ENOSPC or to fail after opening, and covers each scenario in the delta spec, including abort. Records it writes use a pid that cannot be live, so clean-up never signals another process. Verified: on unchanged code it fails with the watch error.

## 2. Fix

- [x] 2.1 In `launchSessionHolder`, catch a throwing `watch()` and close a watcher that emits `error`, without failing the launch. Verified: the EMFILE/ENOSPC and failed-after-open tests pass.
- [x] 2.2 While there is no watch, look for the record file every 250 ms until the launch settles, clearing the timer in `cleanup`. Verified: the no-descriptor test and the descriptor test whose first read misses the record pass, and the exit and abort tests fail the launch with the exit status and caller's reason.
- [x] 2.3 Rewrite the `launchSessionHolder` doc comment: drop "a watch, not a poll" and "when the watch fails"; say the descriptor and watch are the signals and a poll stands in while there is no watch. Drop "the watch failing" from the doc comment of `session-holder-launch.test.mjs`. Verified: by reading the diff.

- [x] 2.4 Narrow the guard in `scripts/local-desktop-diagnostics-session-holder.test.mjs`, which forbade any `setInterval` in the session holder sources so close records are never polled, to allow only the launch's record poll. Verified: the guard passes and still fails on any other interval.

## 3. Check

- [ ] 3.1 Run the `packages/server-core` suites (bounded `node --test`) in CI. Verified: the server-core job passes, including `session-holder-launch.test.mjs` and `session-holder-watch-unavailable.test.mjs`.
- [x] 3.2 Run `npm run lint` at the root and `npm run typecheck` in `packages/server-core`. Verified: both exit 0.
- [x] 3.3 Run `openspec validate holder-start-survives-unavailable-watch` and `openspec validate --all`. Verified: this change is valid and `--all` reports no error in it.
- [ ] 3.4 After the pull request is open, read back its Gitea commit statuses with `pr-wait-ci.sh`. Verified: every status is `success` or `skipped`.
