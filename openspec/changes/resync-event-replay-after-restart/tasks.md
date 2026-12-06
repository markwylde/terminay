## 1. Reproduce

- [x] 1.1 Add a `connection-lifecycle` case where a fresh journal is at revision 0 and a client subscribes from revision 5, asserting an `event_resync` at revision 0 arrives — verified by running it on the unchanged journal and seeing it fail with `a cursor ahead of the restarted journal must resync the client` (`undefined !== 'event_resync'`), the reason the issue describes

## 2. Implement

- [x] 2.1 `OrderedEventJournal.replay` treats a starting revision ahead of the journal's current revision as a resync, keeping the retained-window and in-window replay branches unchanged — verified by the restart-resync case and the existing replay cases in `packages/server-core/test/connection-lifecycle.test.mjs` and `packages/server-core/test/server.test.mjs`
- [x] 2.2 The resync path accepts a feature snapshot at a revision below the client's stale revision only when the client is ahead, and still rejects one below a behind client's revision — verified by a journal-level case in `packages/server-core/test/connection-lifecycle.test.mjs`; production creates the journal without a snapshot provider (`composition.ts`), so this branch is test-only today
- [x] 2.3 `activateEventSubscription` sends the journal's current revision and cursor as the resync watermark when the client's revision was ahead and no feature snapshot is supplied, keeps the client's own revision for a behind client, and uses the snapshot's revision and cursor when a provider supplies one — verified by the restart-resync case (`revision: 0`), a behind-window case (unchanged watermark), and the existing resync-capability case (`revision: 2`)
- [x] 2.4 A subscription that resynced an ahead client still delivers a later live event — verified by a `connection-lifecycle` case that appends after the resync and reads the event frame

## 3. Verify

- [x] 3.1 The reproduction case passes after the fix in the same run — verified by `node --test --test-force-exit --test-timeout=120000 test/connection-lifecycle.test.mjs` in `packages/server-core` after `npx turbo run build --filter=@terminay/server-core...`
- [x] 3.2 The full `@terminay/server-core` suite passes — verified by `npm --workspace @terminay/server-core test`
- [x] 3.3 `openspec validate resync-event-replay-after-restart --type change` passes and `openspec validate --all` reports no new failures — verified by running both

## 4. Ship

- [ ] 4.1 Commit, push the branch to `origin` (Gitea) and open a pull request that closes #768 and records the before/after reproduction — verified by `tea pr create` and by reading the PR back
- [ ] 4.2 Every Gitea commit status on the pull request head SHA is `success` or `skipped` — verified with `~/work/terminay-bin/pr-wait-ci.sh`

## 5. Archive

- [ ] 5.1 After the pull request is merged, sync the delta into the main spec and archive the change in its own pull request on `issue-768-archive-resync-event-replay-after-restart` (opened with `tea`; the agent never merges it, markwylde does) — verified by `openspec validate --all --archived`
