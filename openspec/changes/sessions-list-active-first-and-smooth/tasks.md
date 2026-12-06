## 1. Reproduce

- [x] 1.1 Add a React profiler to `scripts/bots-ui-harness.tsx` (`window.__commits`) and make the fake `sessions` read return fresh copies, as a wire read would. Verified by the harness building.
- [x] 1.2 Add `Sessions lists active sessions above ended ones, each newest first` to `scripts/bots-ui.test.mjs` at phone size, including a running session that completes. Verified by it failing on unchanged code.
- [x] 1.3 Add `a streaming session does not refetch and re-render the whole Sessions list on each update`: 200 ended sessions, one streaming at 8 updates/s for 3 s while the list scrolls under 6× CPU throttling. Assert ≤6 list reads, ≤5 tab-count re-reads, under 80% of a full render per commit (rows skip; the bot tab's own chrome still re-renders on every bot change) and at most 10% of frames over 50ms. Verified by it failing on unchanged code (24 reads, ~100%).
- [x] 1.4 Make test 1.3 push the completion straight after the burst, inside the throttle window, so the trailing read is what shows it. Verified by the test passing only when a trailing read exists.
- [x] 1.5 Let the harness's fake `sessions` read filter by state and trigger, and hold a read for a given filter until released (`window.__holdSessions`). Verified by tests 1.6 and 1.7 using it.
- [x] 1.6 Add a test where an outcome filter changes during streaming while an earlier read is held: the new filter's answer shows, and releasing the old read, as a success or as a refusal, does not replace it. Verified by it passing with the new read scheduling (unchanged code passes too: its per-effect guard covered this, which the new scheduling must keep).
- [x] 1.7 Add a test at desktop size: with nothing chosen, the first listed running session is shown, and it stays shown when it completes and moves down. Filtering by a trigger whose older session is running selects that running session. Verified by it failing on unchanged code.

## 2. Order active sessions first

- [x] 2.1 Add `activeFirst` to `src/workspace/bots/botsModel.ts` (a non-mutating, non-filtering sort) and use it in `recentSessions` after `foregroundSessions`. Verified by new `botsModel.test.ts` cases and the existing rail cases passing.
- [x] 2.2 Sort the Sessions panel list with `activeFirst`. Verified by test 1.2 passing.
- [x] 2.3 Keep the default-shown session selected while it is listed, and clear it with the trigger filter. Verified by test 1.7 passing.

## 3. Keep the list smooth while sessions stream

- [x] 3.1 Replace the panel's read effect with an immediate filter read and a throttled live read (leading, then one trailing read at most a second after the last began), with a sequence number so only the newest read sets the list or error. Verified by tests 1.3, 1.4 and 1.6.
- [x] 3.2 Render rows through a memoised `SessionRow` with primitive props built in a `useMemo`, and a stable open handler. Verified by test 1.3's render-share assertion.
- [x] 3.3 Pass `SessionDetail` the projection's record for the selected session when it has one. Verified by the existing Sessions tests (Stop, transcript) passing.
- [x] 3.4 Throttle `useTabCounts` in `BotTab.tsx` to one re-read a second with `useThrottledValue`, and keep the held counts when unchanged. Verified by test 1.3 counting at most five count re-reads, not 25, during the burst.
- [x] 3.5 Never start a live read while one is unanswered: mark it dirty and read once after the answer. Verified by `a slow read is never overlapped by live reads`.
- [x] 3.7 Hold the tab-count throttle still in Chat mode, clear its timers on cleanup and on a leading pass, and skip the live read a filter read already covers. Verified by the bots UI suite.
- [x] 3.8 Add `the session being read follows the bot while a list read is still out`, and order the active-recency fixtures with needs-you newer than running. Verified by both passing.
- [x] 3.6 Pick the later of the projection's and the list's copy for the detail (`newerCopy` in `botsModel.ts`). Verified by its `botsModel.test.ts` case.

## 4. Verify

- [x] 4.1 Build the workspace packages, then run `npm run test:bots-ui` and `botsModel.test.ts` (bounded `node --test --experimental-strip-types`). Verified by all passing.
- [x] 4.2 Run `npm run lint`, `npm run check:ui`, `npx tsc --noEmit -p .` for the renderer, and `npm run typecheck:workspaces`. Verified by all passing.
- [x] 4.3 Run `openspec validate --specs --no-interactive` and `openspec validate sessions-list-active-first-and-smooth --type change --no-interactive`, as CI does. Verified by no errors.
- [x] 4.4 Capture phone-size screenshots of the Sessions list before and after for the pull request. Verified by images rendered inline in the PR.
