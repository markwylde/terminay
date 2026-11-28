# ADR-0151: A bot's memory index loads through the agent's native memory location, linked to the bot's memories

Status: proposed
Date: 2026-11-28

## Context

A bot's memories are Markdown files in `/home/bot/memories`, and the Memories tab shows them. Claude Code bots run with `--setting-sources ""`, so no settings and no `CLAUDE.md` load. Claude Code's own auto-memory still loads `MEMORY.md` from `~/.claude/projects/-home-bot/memory/`, and nothing fills that folder. Only pinned memories reached a session, and nobody pins. In a replay of a failed conversation, sessions that started with the rule in their context followed it 3 of 3 times. Sessions without it followed it 0 of 5 times. A canary loaded under Terminay's real launch only when it was in the native folder, or when that folder was a symlink to `/home/bot/memories` (`./evidence/bot-session-memory-and-rule-recording.md`).

## Decision

1. **Every bot has a memory index,** `memories/MEMORY.md`, with one line per memory. Before each execution, Terminay creates the index if it is missing and appends a line for any memory file it does not mention. It only appends. It never rewrites, reorders or prunes a line. The index is bot memory, which the user, the bot and Terminay all edit. It is not an agent instruction file, and Terminay still writes none of those.
2. **An agent contribution declares where the agent loads memory natively** (`nativeMemory.directory`, relative to the home). Before each execution, the host makes that location a symbolic link to the bot's `memories` directory. The link is written as `bot`, inside the bot's container, by the fixed `terminay-init` program, without following links. Existing files are moved in with an atomic no-overwrite operation and never overwritten, and one bot's preparations run the link step one at a time. Anything unexpected at the location is left alone.
3. **The outcome holds for every agent.** When a launch does not load native memory, Terminay puts the bounded index (200 lines, 25 KB) into the session's first message at hand-over. That covers an agent with no declared location, a link that could not be placed, and Claude Code with an API key, which runs `--bare`. Terminay's driver code, not the extension, decides whether a launch loads native memory.

## Rejected alternatives

- **Settings-based `autoMemoryDirectory`, or a `CLAUDE.md` import.** Neither loads under `--setting-sources ""`, and the import would be an instruction file.
- **Always injecting the index into the context block.** The agent's own memory writes would then go to a folder the Memories tab never shows, and Claude would load the index twice.
- **A link baked into the image.** The home is a persistent volume that the image does not own.

## Consequences

- Claude Code's native memory and the Memories tab become one directory. What the agent writes there is visible and editable.
- The native folder name depends on the session cwd being `/home/bot`, and on how Claude Code derives that name. Terminay does not detect at run time whether the agent reads the link. If a future version derived the name differently, the link would stay valid and no fallback would trigger. Compatibility is therefore established for each pinned CLI version by a canary test, which a new pinned version must pass before it ships.
- The index is bounded only by the agent's load limit. Lines past 200 or 25 KB stop reaching sessions, and the Memories tab warns about it. Pruning is left to a later decision.
- Each new agent driver must state whether its launch loads native memory, or it gets the fallback.
