# ADR-0200: Bot sessions are listed and searched through a derived SQLite index

Status: accepted
Date: 2026-12-12

## Context

Bot sessions are stored as one directory per session: a durably replaced
`session.json` record and numbered transcript segments, written so that a crash
ends a transcript at its last commit and an uncounted segment is set aside.
The store loaded every record and transcript into memory at startup and
answered every list, filter and search, and many internal checks, by walking
all of them. `bots.sessions` returned the whole matching history as one value.
Retention keeps every session of the last 30 days, so history has no bound the
product can promise, and a bot with a few dozen sessions could no longer show
its Sessions tab: the value outgrew one response piece and a running session
changed it between pieces.

Options considered:

- **Page the in-memory list.** Fixes the response size, but startup, memory and
  search still grow with history.
- **Move session records into SQLite as canonical state.** One store, but it
  replaces the file-level crash and corruption contract the spec states, and
  the recovery notices and tests built on it.
- **A derived SQLite index over the files.** Keeps the files canonical and adds
  ordered, filtered and full-text access whose cost follows the result.

## Decision

The session files stay canonical. Each server keeps `index.sqlite` in its bot
sessions directory, through `node:sqlite` (ADR-0002): one row per session with
the columns lists, filters, retention and recovery need, a session summary, and
an FTS5 trigram table of the committed transcript segments.

- The index is derived. A session whose files may be ahead of its row is marked
  in the index, in a committed transaction, before its files are written; marked
  sessions are re-indexed from their files at startup. A missing, foreign or
  corrupt index is set aside and rebuilt from the directories.
- Only unfinished sessions, sessions with uncommitted work, and a small cache of
  ended ones are held in memory. Ended sessions are read from disk on demand.
- Nothing lists a bot's whole history. Lists are keyset-paged, newest active
  first, and a page fits one bot response piece. Internal checks query the
  index or the resident active set.
- A client reads a bot's sessions with `bots.sessions.page`, behind
  `bots.sessions.page.v1`; `bots.sessions` stays, capped, for bundles without it.

## Consequences

- Listing, filtering, searching and server startup cost what the page or the
  unfinished sessions cost, at any history size.
- The first start on an existing server scans the directories once to build
  the index. Running an older server version against the same directory
  leaves the index stale until it is deleted.
- Transcript search becomes case-insensitive substring search through a trigram
  index; it costs disk, about three times the indexed text.
- New code that needs sessions must ask the index or the active set; there is
  no whole-history list to fall back on.
