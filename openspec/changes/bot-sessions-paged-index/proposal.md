## Why

A bot with a long history cannot show its Sessions tab. The list stays on
"Loading sessions" under the error "bot response changed; fetch it again", and
the bot's recent sessions, Needs you list and latest-session card stop
refreshing for the same reason.

The server answers `bots.sessions` with every session of the bot in one JSON
value: full records, each carrying up to 256 KiB of runner output, its context
snapshot and its runtime inbox. Twenty sessions are already more than the
1 MiB a single bot response carries, so the client reads it in pieces and sends
the first piece's version with each later one. A running session changes the
value between pieces, the versions differ, and every read fails.

Behind that, the session store does not scale with history. At startup it
reads every session's metadata and whole transcript into memory, startup
recovery rewrites every session, and each list, filter and search, and many
internal checks (check-ins, failure follow-ups, runtime peers, trigger
firings), walk and clone every session the bot ever kept. Retention keeps
everything from the last 30 days, so history grows with use, without a bound
the product can promise.

## What Changes

- The Sessions tab reads its list in pages of slim rows, newest active first,
  and loads more as the user scrolls. A page is never more than one response
  piece, so a session that changes during a read cannot fail it.
- A new `bots.sessions.page` query, gated by the `bots.sessions.page.v1`
  capability, returns a page and an opaque cursor. Rows are session summaries:
  everything the list, the recent sessions and the Needs you list show, without
  runner output, the context snapshot or the runtime state. The selected
  session's detail reads the full record as it already reads the transcript.
- The server keeps a SQLite index of its bot sessions beside the session
  directories. Lists, filters, trigger filters, search, retention, startup
  recovery and every internal lookup use the index, so their cost depends on
  the page or the matching rows, never on the size of the history.
- Text search uses a trigram full-text index of the stored transcript, so a
  search for text in an old session costs about as much as one in a new one.
- Only sessions that are still active or unfinished stay in memory with their
  transcripts. An ended session is read from disk when it is asked for.
- The live re-read that keeps the list current re-reads the rows already
  loaded, up to a bound, instead of the whole history.
- `bots.sessions` stays for bundles that do not know the paged query, and
  returns at most the newest 200 matching sessions, without runner output and
  context.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots`: the Sessions tab and the session store work at any history
  size, with paged reads and an indexed search.

## Impact

- `packages/protocol/src/bots.ts`, `compatibility.ts` — summary type, page
  query, capability.
- `packages/server-core/src/botService/sessions.ts` — the index, resident set,
  lazy reads and new queries; new `sessionIndex.ts`.
- `packages/server-core/src/botService/{service,runtime,triggers,remember,checkIns,failureFollowUps,botProtocol,messages}.ts`
  — every caller of the old whole-history `list()`.
- `packages/server-core/src/{capabilities,composition}.ts` — capability.
- `packages/client-core/src/bots.ts` — `sessionPage()` with a fallback for
  servers without the capability.
- `src/workspace/bots/` — paged Sessions list, recent sessions from one page,
  summary types.
- New ADR: bot sessions are listed through a derived SQLite index.
