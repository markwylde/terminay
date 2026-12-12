## 1. Reproduce

- [x] 1.1 Add `a long session history lists while a running session changes between response pieces` to `packages/server-core/test/bot-protocol.test.mjs`: 12 sessions with 250 KiB of runner output and 200 KiB of context, and a running session that changes after every response piece. Verified: with the legacy handler answering full records (the old behaviour, restored in the built file for the check) it fails with `conflict: bot response changed; fetch it again`, the error in the report; with the fix it passes.

## 2. Protocol

- [x] 2.1 Add `BotSessionSummary`, `BotSessionPage`, `BOT_SESSION_PAGE_LIMIT`, `BOT_OPERATIONS.sessionPage` (`bots.sessions.page`) and `FEATURE_CAPABILITIES.botSessionPages` (`bots.sessions.page.v1`, optional for clients); advertise it with bots in `composition.ts` and gate the operation in `capabilities.ts`. Verified by typecheck and `bot-protocol.test.mjs` (every bot operation maps to an advertised capability).

## 3. Session index and store

- [x] 3.1 Add `sessionIndex.ts` (schema, marks, upsert, FTS5 trigram rows, filtered and searched reads, runtime-order reads, retention selection, rebuild and corrupt set-aside) as design decisions 1–2 describe. Verified by 3.4.
- [x] 3.2 Rework `BotSessionStore`: resident entries, lazy `get`, `record`/`find`, `active`, `unfinished`, `records`, `each`, `exists`, `byOrder`, `page`, retention through the index, `removeBot`; `list()` removed. Verified by 3.4 and `bot-session-store.test.mjs` (tests that write session files directly now drop the index, as an older version would leave it).
- [x] 3.3 Move every `list()` caller (service startup, deletion and shutdown, failure follow-ups, check-ins, runtime peers, failures and `sessions_list`, inspect `bots_sessions_list`, triggers, remember, composition, protocol) to the bounded reads of design decision 5. Verified by `tsc` and all 72 `test/bot-*.test.mjs` files: 1018 pass, 0 fail.
- [x] 3.4 Add `packages/server-core/test/bot-session-index.test.mjs`: page order and cursors across groups, summaries and the byte bound, filters with `hideRemember`/`include`, search (oldest session, case, 1–2 characters, other bots, uncommitted updates), restart holding only unfinished sessions, the same-run recovery flag, marks replayed after a simulated crash, rebuild, corrupt index set aside, removal, lookups by origin reference, malformed cursor. Verified: 13 pass.

## 4. Client and UI

- [x] 4.1 `BotsClient.sessionPage()`; `src/workspace/bots/sessionPages.ts` falls back to `bots.sessions` as one page when the server lacks the capability; recent sessions read through it. Verified by client-core tests (364 pass) and the bots UI suite.
- [x] 4.2 Paged Sessions list: sentinel-driven next page, bounded live re-read of the loaded head, summary types in the UI, runner output and the recovery note from the full session. Verified by the new `A long Sessions list loads older pages as it scrolls` test in `scripts/bots-ui.test.mjs`, the full bots UI suite, and `botsModel.test.ts`.

## 5. Check

- [x] 5.1 `npx biome lint` on the changed files (no new findings), root `npx tsc --noEmit`, `npm run typecheck:workspaces`, `npm run check:boundaries`, and the server-core and client-core Node suites pass. Verified by exit status.
- [x] 5.2 `openspec validate bot-sessions-paged-index --type change` and `openspec validate --specs` pass. Verified by their output.
- [x] 5.3 The operations runbook says what `index.sqlite` is and how to rebuild it. Verified by reading `docs/operations/standalone-server.md`.
- [ ] 5.4 Pull-request CI statuses on Gitea all `success` or `skipped`. Verified by reading them back.
