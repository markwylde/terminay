# ADR-0217: A forge claim fails when the source cannot tell, and the host asks again

Status: accepted
Date: 2026-12-16
Supersedes: none

## Context

ADR-0106 makes forge sources pull-based, and ADR-0028 forbids polls but
allows a retry after a failure that is bounded by attempt count. The host asks a source whether it
claims a remote, and the answer was a repository or nothing. The Gitea and
GitHub sources answered nothing both when a remote was not on their forge and
when they could not reach the forge to find out. The host kept every claim for
the server's lifetime. A forge that was unreachable at startup, for example
behind a VPN not yet up, therefore lost its project's forge views until a
restart (#1070).

## Decision

1. A forge source's `claim` has three outcomes: a repository, nothing (the
   remote is not on this source's forge), or a failure (the source cannot tell).
   A source that cannot reach its forge fails the claim.
2. The host never keeps a failed claim and keeps "nothing" for at most the
   60-second forge cache window. It may keep a repository claim until the
   source's state is dropped.
3. The host, not each extension, retries a failed claim for an open project's
   remote. The delays are 1, 2, 4, 8, 10 and 10 minutes, at most six asks. A
   client's next request for claims starts a new series. This is a retry after
   a failure, bounded by attempt count, as ADR-0028 §3 allows. It is not a
   refresh of forge results, so ADR-0106 §4 is unaffected. Retries are owned by
   the project whose remote they concern, and end with it (ADR-0028 §6).
4. When a retried claim answers with a repository, the host drops the source's
   cached accounts and emits a `projects` forge change, so clients read the
   project's claims again.

## Consequences

- An extension does not have to schedule its own claim retries. It only has to
  fail when it does not know.
- A source that fails every claim costs at most six calls per remote, then one
  per client request for claims.
- The `claim` type in `@terminay/extension-api` does not change. Only its
  documented meaning does.
