## Context

A forge source's `claim(remote)` tells the host which repository a project's
remote maps to. `ForgeService.claimOf` caches every answer per
`(sourceId, remote URL)` with `Number.POSITIVE_INFINITY` as its lifetime. Only
`dropSource` clears that cache, when contributions change, a source stops, or an
account is added or removed. A rejected claim is already removed from the cache
by `cached()`.

The Gitea and GitHub sources call their probes (`isGitea` and `isGitHub`).
These answer `true`, `false`, or `undefined` when the origin could not be
reached. The probes remember `undefined` for ten minutes, then ask again.
`claim` maps both `false` and `undefined` to `null`. As a result, an unreachable
forge at startup gives a `null` that the host keeps forever. The probe's own
retry is never reached, because nothing asks again.

Clients read claims in `useForgeClaims`. They read them again only on
`forge.changed` or when the open project set changes. A cache that merely
expires would therefore not show anything until something else happened.

Boundaries: the change stays inside the host forge service (Terminay Server)
and the extension side of the forge-source contract. The extension host
boundary does not move: a claim is still validated by `validateForgeClaim`, and
an extension can still only answer or fail. No new data crosses to clients.
`forge.changed` already carries `projects` changes.

## Goals / Non-Goals

**Goals:**
- Let a source tell the host "not mine" apart from "could not tell".
- Make the host retry "could not tell" on its own and tell clients when the
  answer arrives.
- Stop keeping "not mine" for the server's lifetime.

**Non-Goals:**
- Changing the probes' timeouts.
- Retrying account discovery or queries. They already fail visibly and are
  asked again on refresh.
- A protocol or UI change.

## Decisions

1. **Failure is the "unknown" verdict.** `claim` rejects when the probe returns
   `undefined`. A `ForgeRepository | null` return already has two meanings, and
   a rejected promise is the outcome the host already treats as uncached.
   *Alternative:* a third return value such as `{ unknown: true }`. Rejected:
   it changes the `@terminay/extension-api` type and `validateForgeClaim`, and
   a third-party source that throws on a network error already means the same
   thing.

2. **A `null` claim lives for `FORGE_CACHE_MS` (60 s).** A repository claim
   keeps the unbounded lifetime. A positive answer does not go stale on its own,
   because the extension's probe verdict is also kept for the process lifetime,
   and `dropSource` still clears it. This also covers sources that still return
   `null` when they could not reach the forge.
   *Alternative:* one TTL for every claim. Rejected: claims are read on every
   project-scoped list, and repeating positive claims every minute adds IPC to
   the extension host for no gain.

3. **The service retries failed claims, bounded (ADR-0028 §3).** When
   `projectClaims` sees a claim fail, it arms one unref'd timer per
   `(sourceId, remote URL)`, unless one is already armed or the service has been
   disposed. The delays are 1, 2, 4, 8, 10 and 10 minutes, six asks over about
   35 minutes. After that, nothing is scheduled until a client asks for claims
   again, and a failure then starts a fresh series. This is a retry after a
   failure, bounded by attempt count, which ADR-0028 §3 allows without owner
   approval. It is not a poll: it re-checks nothing that has answered, and it
   never runs for a claim that succeeded or answered nothing.
   Before each ask, the retry drops itself if the source is gone or no open
   project has the remote. `onContextsChanged` also prunes retries for remotes
   no project has any more, so nothing outlives its owner (ADR-0028 §6).
   `dropSource` and `dispose` clear them as well.
   When a retried claim answers with a repository, the service drops the
   source's `accountCache`, because the extension learns sign-in origins
   through `claim` and may have listed none while the forge was down. It then
   emits `{ reason: 'projects', projectId }` for every open project with that
   remote. While a retry waits, `projectClaims` skips that remote instead of
   asking inline. Otherwise every client request after the probe's
   one-minute memory would wait up to the probe's 10-second timeout, per source,
   on a host that never answers (an SSH alias, a firewalled host). Only the
   retry asks, off the request path.
   *Alternative:* retry indefinitely at ten minutes. Rejected: it is a poll
   under ADR-0028 and would keep probing a plain SSH host forever.
   *Alternative:* expire failed claims and rely on clients asking. Rejected:
   clients only ask on `forge.changed`, so the Git tab would not appear until
   something unrelated happened.
   *Alternative:* retry from the extension and push an `invalidate` event.
   Rejected: `invalidate` bumps the source's generation and drops its pages,
   details and accounts, which is heavier than needed. It also has each
   extension own scheduling that the host can do once.

4. **The probes forget a failure after 45 seconds, not ten minutes.** The
   host's first retry comes one minute after a failure. With a ten-minute probe
   memory, the first four retries would be answered from memory. The probe
   memory is set below a minute, not equal to it, because the host's timer and
   the extension's clock are in different processes and could disagree by a
   millisecond. Probes are
   also called by the worktree insight refresh, which runs every 10–45
   seconds. With this change, an unreachable origin is asked at most once every
   45 seconds, each attempt bounded by the existing 10-second timeout. That
   shared probe can also answer a host retry from memory, when an insight
   refresh probed just before it. The retry is then lost, and the next one
   follows two minutes later.

5. **`addAccount` tells "unreachable" from "not this forge".** It is the other
   caller of `claimForgeRemote`. When no claim answers with the origin and at
   least one claim failed, it throws `unavailable` ("could not reach <host>")
   instead of `invalid` ("is not a … server").

6. **The clock and timers can be injected.** `ForgeServiceOptions` already takes
   `now`. Retries use `setTimeout`, so tests drive them with `node:test`'s
   `mock.timers`.

## Risks / Trade-offs

- [A plain SSH remote with no HTTPS server makes both built-in probes fail] →
  Each probe asks six times over about 35 minutes, then only when a client asks
  again, with at most one probe a minute per origin.
- [A claim the host rejects in validation (wrong host) is retried like an
  unreachable one] → It is bounded to six asks and cannot be told apart without
  typing host errors. That is not worth doing for a misbehaving extension.
- [A forge reached after the six asks] → Its project's forge views appear the
  next time a client asks for claims: a project or window change, Refresh, or
  any forge change.
- [A claim emitted while the client is mid-read] → `projects` changes are
  idempotent. The client reads claims again.

## Migration Plan

None. There is no persisted state. The installed built-in extensions and the
server ship together.

## Open Questions

None.
