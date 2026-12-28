## Context

The server-core workflow template repository owns the cached state and serializes commands. Queries can start outside the command queue. Two initial reads can start with an empty cache, and the older result can arrive after the other read has initialized the cache and a command has committed a newer revision. This can occur on a new server or after a restart with saved templates.

## Goals / Non-Goals

**Goals.** Keep the server's authoritative template state consistent across overlapping initial reads and saves.

**Non-Goals.** Command ID handling is tracked in #1733.

## Decisions

The server repository owns cache initialization and revision checks. The backend owns durable persistence. After a backend read resolves, initialize the cache only if it is still empty and return a clone of current state. The check and initialization run together without another asynchronous step. The command queue publishes the next revision after the durable commit.

Macro and settings repositories share an in-flight load across callers because their loads can write back normalized state. Template loading performs no normalization write-back. Rechecking the template cache allows the command's read to finish independently while an earlier query read is pending.

## Risks / Trade-offs

- Concurrent cold reads may repeat backend I/O. The file backend performs recovery synchronously, and only the first successful initialization populates the repository cache. Revisit load coalescing if recovery becomes asynchronous or repository loading gains write-back.
- A rejected read propagates the backend error to that caller. A later read can retry while the cache is empty. If another read or save has already populated the cache, the rejected read leaves that state intact.
