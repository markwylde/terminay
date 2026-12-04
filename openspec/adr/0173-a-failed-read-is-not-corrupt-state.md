# ADR-0173: A failed read is not corrupt state

Status: accepted, supersedes ADR-0088 in part
Date: 2026-12-04
Supersedes: ADR-0088 (decision 2's "a file that cannot be read" as a cause of corruption)

## Context

ADR-0088 decision 2 says a state file "that cannot be read, parsed or validated" is renamed aside as corrupt, and then recovered according to its kind. The reader implemented "cannot be read" literally: every read error other than not-found became empty content, and empty content is corrupt.

A read can fail for reasons that say nothing about the bytes on disk: too many open files (`EMFILE`, `ENFILE`), an I/O error on a flaky disk or network mount (`EIO`), a permission change (`EACCES`, `EPERM`). On a host at its descriptor limit, one failed read of `remote-devices.v1.json` moved the list aside and revoked every paired device. The same failure on a canonical store discarded the current save for `.previous`, and on a holder record dropped a live terminal (Gitea #746).

## Decision

1. **Only content read in full can be corrupt.** Blank bytes, a failed parse and a failed validation are corrupt. A read that fails is not.
2. **A read error other than not-found is reported, not recovered.** The reader throws a typed read error whose cause is the original system error, for the target and for its `.previous` copy, before it renames anything. No file is moved aside, no `.previous` is restored or read in its place, no secret store is reset, no rebuild is reported and no notice is queued. This applies to every kind of state.
3. **The caller decides, but never writes over what it could not read.** A load that throws fails visibly, with the system error reachable so storage-failure reporting (ADR-0150) can name it. A caller may skip the store or run without it, but it never saves that store during the same run as though it were empty, and a host never offers to start it fresh. Retrying after the condition clears reads the files exactly as they were.

Everything else in ADR-0088 stands: durable replace, the three kinds and their recovery of corrupt content, and the verified runtime copy.

## Consequences

- A transient read error at startup now fails that load instead of silently starting with reset or rolled-back state. A relaunch fixes it.
- A persistent permission or disk fault stops the affected store from loading until a person fixes it, rather than hiding the fault by resetting the store.
- A secret store that cannot be read admits no device, because its load throws, and revokes no device, because nothing is moved aside.
- Readers of state files outside the shared helper follow the same rule. Each catching caller of the helper is reviewed against decision 3.
