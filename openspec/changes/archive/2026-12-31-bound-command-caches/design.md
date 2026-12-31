## Context

Both repositories serialize mutations and remember direct command IDs after a commit or a revision conflict. Success replies include the exact committed feature snapshot of macros or settings. Neither reply includes the canonical workspace snapshot. The settings repository also exposes a lookup the shell profile catalogue uses before validating a repeated mutation. Macro, settings, and shell profile protocol handlers already leave deduplication to the connection dispatcher.

## Goals / Non-Goals

- Bound each repository independently in bytes and number of entries.
- Preserve exact success and conflict replay within those bounds, including the settings lookup.
- Keep the repository's in-memory retry history independent of the connection-scoped protocol ledger and durable storage.

## Decisions

- Use a shared in-memory FIFO with at most 512 entries and 1 MiB of retained data per repository. Count serialized outcome bytes and UTF-8 command ID bytes. Reads leave insertion order unchanged.
- Retain one serialized reply and its ID. Decode a fresh copy for each replay. The repository keeps no separate object graph for the historical state. Node's V8 serialization preserves the structured-clone values returned by the existing repository APIs. Its format stays in memory.
- If a reply and its ID alone exceed the byte budget, return the normal reply and leave existing entries alone. Eviction and skipped admission both allow a later submission to follow ordinary revision checks.
- Check for a replay inside the existing serialized mutation queues before applying a command. The settings lookup is also available to the shell profile catalogue as a read-only peek that decodes a fresh copy without changing eviction order. A remembered success does not commit again or notify settings listeners. Backend errors still propagate and can be retried.

## Risks / Trade-offs

Serializing replies costs work on direct commands with IDs. The packaged protocol already uses the dispatcher, so its mutations skip this cost. A large direct write can fall outside the retention window immediately. Its original response is still returned.
