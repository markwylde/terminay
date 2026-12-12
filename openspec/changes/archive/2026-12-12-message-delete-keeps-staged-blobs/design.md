## Context

`BotMessageStore` stores attachment files under `<bot>/attachments/<id>`, where the id is the first 24 hex characters of a hash of the bytes, so two uploads of the same bytes share one file. Staged uploads live in memory (`staging`) until a post consumes their token or they expire. `pruneAttachments` keeps any file referenced by a remaining row or a live staged entry. Deleting a message (`edit(..., null)`) instead removes each of the deleted rows' files that no remaining row references, and ignores staging, so a staged upload of the same bytes loses its file (#1056).

Expiry is lazy: `live(botId)` drops expired entries and deletes the bot's staging map once it is empty, and every existing caller pairs it with `pruneAttachments`. `post` only prunes when `staging.has(botId)`.

## Goals / Non-Goals

**Goals:** a delete never removes a file that a remaining row or a valid staged upload holds, and never disturbs lazy expiry.

**Non-Goals:** changing how staging expires, how the storage bound is counted, or how `clear` discards everything.

## Decisions

- **Consult staging in the delete path, read-only.** The delete collects the deleted rows' attachment ids; if there are none it does nothing more. Otherwise it builds one set of ids in use from the remaining rows and from the staged entries whose `expiresAt` is still in the future, read straight from `staging` without mutating it, and removes only the deleted ids outside that set. Calling `live(botId)` here instead would drop expired entries without sweeping their files, and could empty the staging map so the next post skips its prune, leaving an expired file on disk and counted toward storage.
- **Not `pruneAttachments`.** It would also be correct, but it lists the whole attachment directory on every delete and calls `live()`, which mutates staging the same way; the targeted check removes only what the delete released.
- **Build the set once.** The previous loop recomputed the remaining rows per attachment.

## Boundaries

No security or architectural boundary is crossed: the change is inside the server's per-bot message store and touches only files in that bot's own attachment directory.

## Risks / Trade-offs

- [A file held only by an expired staged entry, shared with a deleted message] → it is removed by the delete, since the read-only check treats the expired entry as gone; its token is already refused.
- [An unrelated expired staged entry] → left in `staging` untouched, so the next upload, post, prune or load discards it and its file as the spec requires; covered by a regression test.
