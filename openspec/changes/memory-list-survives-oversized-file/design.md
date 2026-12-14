## Context

`BotMemories` (`packages/server-core/src/botService/memories.ts`) reaches a bot's `memories` directory only through the confined Files helper (`BotMemoryFiles`), which never exposes a host path. Two of its paths read memories:

- `list()` calls `files.readText(path, 1 MiB)` for every ordinary memory to take its title and run the search. `readText` rejects a larger file, and nothing catches it, so the whole listing rejects. The index read (`readHead`) is not guarded either.
- `context()` calls `list()` to find the pinned memories, then `read()` each. `BotService.dispatchExecution` awaits `context()` while preparing a session snapshot. A rejection there fails every execution: a chat message surfaces it as "The execution could not start. Check sign-in and the container engine".

The helper already offers `readHead(path, maxBytes)`, which never reads past `maxBytes` and cuts on a character boundary. Index reconciliation already uses it with a 64 KiB head and a per-file catch.

## Goals / Non-Goals

**Goals:**
- A memory of any size, or one that cannot be read, never hides the others in the listing.
- Building the context block reads only pinned memories, each bounded by the remaining 16 KiB budget, and never fails because of one memory.

**Non-Goals:**
- Opening or saving a memory over 1 MiB in the Memories tab: that keeps its existing 1 MiB limit and error.
- Failures of the helper as a whole (it cannot be acquired, or the directory cannot be listed): those still fail the listing and the execution, as before.
- Changing how a memory's title is derived (first `#` heading, else file name).

## Decisions

1. **Bounded heads in `list()`.** Without a search (empty after trimming), read a 64 KiB head (`MEMORY_HEAD_BYTES`, as reconciliation does) for the title. With a search, read a 1 MiB head, so a memory up to the size the tab opens is searched whole, as before, and a larger one is searched in its first 1 MiB. Matching is a case-insensitive substring of title and text, on the trimmed search, so a blank search lists everything. Alternative considered: skip files whose stat size is over 1 MiB; rejected because the user then cannot see or delete the file from the tab.
2. **Per-file catch in `list()`.** A failed memory read logs `bot memory not read for the listing` with the bot and path, and the memory is listed titled by its file name and matched against that title alone, the same fallback reconciliation uses. A failed index read logs and leaves `index` null, so the tab shows the ordinary memories. Alternative: drop an unreadable memory; rejected because a hidden file cannot be found or deleted from the tab.
3. **`context()` reads pinned paths directly.** It lists the directory (stat only, no file reads, and without `list()`'s 10,000-entry cap, so unpinned file spam never blocks an execution), keeps `file` entries whose validated path is pinned and is not `MEMORY.md`, sorts newest first with the existing tie-break, and for each reads `readHead(path, remaining − heading − 1)`, the budget left after its heading and trailing line break. When that is not positive it stops, so `readHead` is never called with a zero or negative size. The heading is appended only after the read succeeds, and the entry is still clamped with `truncate` so the block never passes 16 KiB. A pin with no file is dropped silently, as before; an agent deleting a pinned file is routine and logging it on every execution would be noise. A failed read is logged and skipped. Alternative: keep calling `list()` with the new guards; rejected because it still reads a head of every memory on every execution.

Boundary: all reads stay inside the confined Files helper; nothing changes in what the server can reach on the host or in the container.

## Risks / Trade-offs

- [A title heading after the first 64 KiB is no longer found] → the memory is titled by its file name; such files are rare and still listed.
- [Search no longer finds text past 1 MiB in an oversized memory] → before this change the listing failed outright.
- [A search reads up to 1 MiB of each memory per debounced keystroke] → the same cost as before for memories up to 1 MiB; a larger memory now costs 1 MiB instead of failing. Listing without a search drops from whole files to 64 KiB heads.

## Migration Plan

None: server-side read behaviour only, no stored data changes.

## Open Questions

None.
