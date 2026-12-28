## Context

`addPullRequestFacts` in `extensions/gitea/src/forge.ts` serves both the list and
the detail view. It reads `/pulls/{number}`, then the head commit's combined
status, inside one `try`.

## Goals / Non-Goals

**Goals:** a failed status read costs only the checks summary.

**Non-Goals:** what happens when the `/pulls/{number}` read itself fails; how a 401 or a
cancelled call during the facts reads is handled;
telling the user that checks could not be read; retrying; the worktree insight
source; the GitHub source.

## Decisions

- Catch the status request on its own and leave `checks` unset. The summary is
  already optional in the forge item model, so no model or UI change is needed.
- Every status failure is treated alike (HTTP error, timeout, unreadable
  body). A refused token is reported by the search or issue read that precedes
  it. The extension's HTTPS boundary to the origin is unchanged.
- The status request gets a 5-second timeout. The host cancels a forge call at
  15 seconds (`FORGE_CALL_TIMEOUT_MS`), equal to the general request timeout, so
  without this a hanging status request fails the whole call before the catch
  runs.
- All status reads of one call also share a 10-second deadline from the start
  of the call. Reads run 6 at a time, so the per-request timeout alone would let
  13 or more hanging ones outlast the call. A healthy read after the deadline
  loses its checks, which is better than losing the list.

## Risks / Trade-offs

- A pull request whose status cannot be read looks like one with no checks. The
  server keeps pages and details for up to 60 seconds, so this lasts until then
  or a Refresh.
- A call whose search and `/pulls` reads are themselves slow can still run out
  its 15 seconds.
- A healthy status read slower than 5 seconds loses its checks summary.
