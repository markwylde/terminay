## Why

If Terminay starts before the VPN is up, a project on self-hosted Gitea or
GitHub Enterprise Server gets no Git tab, pull requests or issues, and they do
not appear when the VPN comes up. They stay missing until the extension restarts
or an account changes (#1070).

The cause is that both forge extensions answer `claim` with `null` for "this
remote is not my forge" and also for "I could not reach the forge to find
out". The forge service caches every claim with an unbounded lifetime, so the
first unreachable answer becomes permanent. The extensions' probes already
retry an unreachable origin after ten minutes, but nothing asks them again.

## What Changes

- A forge source's `claim` has three outcomes: a repository, nothing (the
  remote is not on this source's forge), or a failure (the source cannot tell,
  for example because the forge could not be reached).
- The Gitea and GitHub sources fail the claim when their probe could not reach
  the origin. They still return nothing for a remote that is definitely not
  theirs.
- The forge service never caches a failed claim. It keeps a claim that answered
  nothing for at most the 60-second forge cache window, not for the server's
  lifetime.
- When a claim for an open project's remote fails, the service retries it on
  its own a bounded number of times: after 1, 2, 4, 8, 10 and 10 minutes. This
  is a retry after a failure, which ADR-0028 allows, not a poll. When a retried
  claim answers with a repository, the service drops the source's cached
  accounts and emits a `projects` change, so clients re-read the project's
  claims, and the Git tab and forge lists appear without a restart. Retries
  stop when the claim answers, the remote's project closes, the source goes
  away, or the service is disposed.
- The Gitea and GitHub probes wait 45 seconds, not ten minutes, before asking
  an origin they could not reach again. That is under the host's first
  one-minute retry, so the retry probes instead of being answered from the
  probe's memory.
- **Add account…** says the origin could not be reached when no claim answered
  with it and at least one failed, instead of saying it is not that forge.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `forge-sources`: the claim contract gains a failure outcome. New
  requirements say the host keeps an empty claim only for the cache window,
  never keeps a failed one, and retries a failed claim with bounded backoff.
  **Add account…** reports an unreachable origin as such.
- `built-in-extensions`: the Gitea and GitHub sources' claims fail, rather than
  claim nothing, when the forge could not be reached, and they ask an
  unreachable origin again after 45 seconds.

## Impact

- `packages/server-core/src/forge/service.ts`: claim cache lifetime, bounded
  claim retries with change notification, and `addAccount`'s error.
- `extensions/gitea/src/forge.ts`, `extensions/github/src/forge.ts`: `claim`
  throws on an unknown probe verdict. Their `probe.ts` failure memory drops from
  ten minutes to 45 seconds.
- `packages/extension-api`: the documentation of `claim` gains the failure
  outcome. The type does not change, because a rejected promise is already
  allowed.
- Tests in `packages/server-core/test/forge-service.test.mjs` and both
  extensions' `test/forge.test.mjs`.
- No protocol, UI or persisted-data changes.
