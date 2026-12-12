## Context

`BotSessionStore` (`packages/server-core/src/botService/sessions.ts`) keeps one
directory per session: `session.json`, the canonical record (durably replaced,
with a previous copy), and `segment-N.json` transcript segments, each written
before the record counts it. At construction it reads every record and every
segment into a `Map`. `list(botId, filter)` walks the whole map, stringifies
each transcript to search it, sorts, and deep-copies every match. About twenty
callers use `list()` and then filter in JavaScript, most of them for the few
sessions that are active.

`bots.sessions` returns that list whole. Bot query responses are cut into
1 MiB pieces versioned by a SHA-256 of the full value; a later piece with a
different version is refused with `conflict`. Full records carry runner output
(≤256 KiB), the context snapshot (≤256 KiB) and the runtime inbox, so a few
sessions exceed one piece and any running session makes the read fail.

Boundaries this design touches:

- **Client/server compatibility (ADR-0047).** A Desktop bundle talks to older
  and newer servers. The new query is a new operation behind a new capability;
  the old operation stays.
- **Bot authority.** Every bot query re-checks bot authority and filters by the
  requested bot; the index never answers across bots.
- **Durable state (ADR-0088, ADR-0173).** `session.json` and the segments stay
  the canonical state, with their existing write order and corruption
  handling. The index is derived from them and can always be rebuilt.

## Goals / Non-Goals

**Goals:**

- A Sessions list, recent sessions and search that work for any number of
  sessions, with per-request cost bounded by the page, not by history.
- Server startup, retention and internal checks that touch only active or
  unfinished sessions, not the history.
- No change to what a session records, to retention bounds or to the
  transcript files.

**Non-Goals:**

- Reading one very large running transcript (`bots.session`) without the
  piece-version conflict. That is a separate defect.
- Changing the runtime MCP tools' output shape.

## Decisions

### 1. A derived SQLite index beside the session directories

`<sessions root>/index.sqlite`, opened with `node:sqlite` (ADR-0002) in WAL
mode with `synchronous=FULL`. Tables:

- `sessions(seq INTEGER PRIMARY KEY, id TEXT UNIQUE, bot_id, started_at,
  ended_at, state, origin_kind, trigger_id, watched_id, can_load,
  runtime_order, unfinished, notice, summary)` with indexes
  `(bot_id)`, `(bot_id, state)`, `(bot_id, origin_kind)`, `(bot_id,
  trigger_id)`, `(bot_id, state, ended_at)`, `(bot_id, runtime_order, id)`,
  `(unfinished)` and `(bot_id, notice, ended_at)`. `seq` is assigned at
  creation, so it is creation order; SQLite indexes end in the row id, so every
  per-bot index also serves "newest first" scans.
- `transcripts` — FTS5, `tokenize='trigram'`, columns `bot` and `body`. One
  row per committed segment, row id `seq << 20 | segment`, body the segment's
  updates as transcript search has always seen them (without `receivedAt`).
- `marks(id PRIMARY KEY)` — sessions whose files may be ahead of their row.
- `meta(key, value)` — schema version and "built".

`summary` is the session summary JSON (decision 4). `unfinished` is 1 when the
session is queued, running, needs-you or suspended, has a pending firing, a
permission, a queued message, or a remember step that is not done or dropped:
the sessions startup recovery and remember resume must see. `notice` is
`server-stopped` or `background-stopped` for the ended sessions whose chat
notice startup re-posts.

*Why not make SQLite canonical:* the record and transcript files carry the
recovery contract the spec describes (crash ends at the last commit; an
uncounted segment is set aside, never deleted), and tests and recovery notices
depend on them. A derived index keeps that contract and can be rebuilt from the
files if it is lost or damaged.

*Alternatives rejected:* a JSON or append-log index (needs ordered range scans
and full-text search we would have to write); keeping the in-memory map with
paging on top (fixes the response size but not startup, memory or search).

### 2. Keeping the index exact across crashes

Before the first write that can put a session's files ahead of its row, the
store inserts its id into `marks` in its own committed transaction. After the
files are written, one transaction upserts the row, adds the new segment's
FTS row, and removes the mark when the session is finished and clean. A
session that stays unfinished keeps its mark, so a running session's commits
cost one transaction each.

At startup every marked session is re-read from its files and its row and FTS
rows replaced. Marks are only ever held by unfinished or just-changed
sessions, so this is bounded by activity, not history.

If `index.sqlite` is missing, has another schema version, was never marked
built, or SQLite reports it corrupt, it is set aside (`preserveCorruptFile`
when it existed) and rebuilt by one scan of the session directories, sessions
inserted in start order so `seq` follows start time. This is the one-time
cost of adopting the index on an existing server, and the recovery path.

### 3. Resident sessions and lazy reads

The in-memory map holds only resident entries: every unfinished session (all
are loaded at startup through the `unfinished` index), every session created
or changed in this process while it is unfinished or has uncommitted work, and
a small cache (32) of recently read ended sessions. `get(id)` reads an ended
session's record and segments from disk on a miss, with the same validation as
before and `recoveryMayHaveLostUpdates: true`, as a record loaded at startup
always had. `record(id)` returns the record without reading the transcript
(from the resident entry, or from `session.json`). Existence checks go through
the index.

### 4. Paged list query

`bots.sessions.page` payload: `botId`, optional `origin`, `state`, `search`,
`triggerId`, `hideRemember` (with `include`, one session id that is listed
even though it is a remember session), `limit` (1–200, default 50) and
`cursor`. Result: `{ sessions: BotSessionSummary[], cursor: string | null }`.

Order is the spec's: active sessions (queued, running, needs-you) newest first,
then every other session newest first. The active group comes from resident
entries (all active sessions are resident), searched in memory including
uncommitted updates; the rest come from the index by `seq` descending. The
cursor is opaque base64url JSON naming the group and the last key
(`startedAt`/id in the active group, `seq` after it), so pages never repeat or
skip a row that did not move.

A page stops at `limit` rows or 512 KiB of JSON, whichever comes first, and
always holds at least one row, so a page is one response piece.

`BotSessionSummary` is a `BotSessionRecord` without `runnerOutput`, `runtime`
and `permissions`, with `snapshot` cut to `agentId`, `modelId` and
`approvalMode`. Everything the list, recent sessions, Needs you and bot cards
show is in it; the detail view takes runner output and the snapshot from the
full record it already reads with the transcript.

Search: 3 or more characters is an FTS phrase query on the trigram index,
scoped with a `bot` column match, read in row id order (newest first) in
batches and joined to the other filters; shorter text uses `LIKE` on the same
table, which SQLite answers by a scan that stops when the page is full. Matching
is case-insensitive substring matching over the stored update JSON, as before.
A running session's uncommitted updates are searched in memory.

`bots.sessions` (old bundles) answers from the same query with the newest 200
matches as records whose runner output and context are empty, so the answer
stays small and a running session cannot change it between pieces. An old
bundle shows "No output" for runner output.

### 5. Every whole-history caller becomes a bounded query

`list()` is removed. Its callers use:

- `active(botId)` — resident queued/running/needs-you/suspended records: check-ins,
  runtime peers, failure follow-ups' active check, bot stop/delete/shutdown.
- `unfinished()` — startup recovery (replaces patching every session) and
  check-in reconcile.
- `query(botId, filter, order, limit)` — runtime `sessions_list` (by runtime
  order, keyset), recent failures (by end time), failure follow-ups' last-hour
  starts, remember resume, startup notices (`notice` index), `canLoad`.
- `each(botId, filter, ascending)` — batched iteration for the one-time chat
  import and bot removal.
- retention selects the rows to remove with SQL (`seq` order, offset past the
  newest 200/50, older than the cutoff, not unfinished) in batches.

### 6. The Sessions tab pages and re-reads only what it holds

The list loads the first page and, when a sentinel at the bottom of the rows
comes within a viewport of view, the next page, one request at a time, like
`useOlderHistory`. The live re-read (at most once a second) re-reads
`max(loaded rows, one page)` rows up to 200 from the start and replaces that
head; rows below it stay as loaded. The count in the search field shows the
loaded rows with a `+` while more remain. Recent sessions are the first page
with `hideRemember` (more pages only while the last row is still active).

Against a server without the capability, the client reads `bots.sessions` and
treats it as one page with no cursor, which is what that server can do.

## Risks / Trade-offs

- [Adopting the index scans every session directory once] → It runs once per
  server, on the first start of this version, like any state migration; it
  logs its progress.
- [The trigram index adds disk, about 3× the transcript text] → Transcripts
  stay bounded at 8 MiB each and retention still applies; the index rows go
  with the session.
- [A session that ends below the re-read head keeps its old row until the user
  scrolls past or the filter changes] → Active sessions are always at the top,
  and the head covers 200 rows.
- [A search combined with a rare filter can scan many matches] → It still
  never reads transcripts from disk and stops at a full page.
- [A damaged record or transcript of an ended session is found when that
  session is read, not at startup] → Its read fails with the same
  `state_unreadable` error and recovery handling as before; other sessions and
  the server are unaffected, where before the whole store refused to start.
- [Search of 1–2 characters scans the index] → It stops at a full page, and a
  short string matches early.

## Migration Plan

On first start the index is built from the existing directories (decision 2).
Nothing else on disk changes, so an older server version ignores
`index.sqlite` and reads the directories as before. An older version does not
update the index, so running one and then this version again would leave the
index stale; that case is handled by deleting `index.sqlite`, which forces a
rebuild, and the operations runbook says so.

## Open Questions

None.
