## Context

`BotMemoriesPanel` creates a memory with `client.writeMemory(bot.id, memoryFileName(title), contents)`. `BotMemories.write` lists the directory only to learn whether to reconcile the index afterwards, then calls `writeText`, which streams the text to a temp file and renames it over the target (`write-begin`/`write-commit` in the confined `terminay-files` helper). Nothing distinguishes a create from a save.

`BotMemoryFiles.createText` is an exclusive create (`O_CREAT | O_EXCL | O_NOFOLLOW` in the helper), but it accepts only empty data or whole lines up to 64 KiB (`files.ts` and `terminay-files` `op_create`), because it was built for the memory index. It cannot carry an arbitrary memory. The helper's `rename` checks the target and then renames, so it is not exclusive either.

Boundaries crossed:
- **Client → server protocol** (`bots.memory.write`): one optional boolean field, validated like the command's other flags. Terminal-create authority is unchanged.
- **Server → confined file helper container**: no new helper operation. The create uses the helper's existing exclusive `create` (with empty data) and its existing atomic write, so the bot image and its fingerprint (ADR-0188) do not change.

## Goals / Non-Goals

**Goals:**
- A create can never replace a file that existed before it, including under a race with the bot's agent or another client.
- Memories of any size up to 1 MiB, with or without a final line break, can still be created.
- The user keeps their draft and is told on the Title field what to do.

**Non-Goals:**
- Automatically uniquifying the file name (`deploy-notes-2.md`). The title becomes the memory's heading; a silent suffix makes two memories with the same title. Refusing lets the user choose a meaningful title.
- Changing how the bot's agent writes memories (it writes files directly in its home).
- Changing the `terminay-files` helper.

## Decisions

- **Claim, then fill.** With `create`, `BotMemories.write` first calls `createText(name, '')`. `false` means the name is taken: throw `BotError('conflict', 'A memory named <name> already exists')` and do nothing else (no write, no index reconcile, no change event). `true` means the empty file is ours: write the text with `writeText` (atomic temp + rename). If that write fails, remove the empty claim (best effort) and rethrow. Alternatives: extend `op_create` to 1 MiB and any text (changes the bot image, needs image currency handling, and `op_create` is not temp+fsync atomic); temp file + `rename` (the helper's rename is check-then-act, not exclusive).
- **Residual window.** Between the claim and the fill the file exists empty. If the agent writes that same brand-new name in that instant, the fill replaces the agent's text. This is a file the create itself made a moment earlier, never a memory that existed before the create, so the requirement holds.
- **Create-only flag on the existing command, not a new op.** `bots.memory.write` takes an optional `create`; a non-boolean value is a `validation` error. A new `bots.memory.create` op would add surface for the same behaviour.
- **The index.** A create naming `MEMORY.md` is refused when it exists like any other name. A successful create reconciles the index as before (when the name is not `MEMORY.md`).
- **Tab checks first, server decides.** Before sending, the tab compares the target name with the loaded memory names, the index, and memories held by an Undo toast. A match fails at once without a request. This gives immediate feedback and keeps listed memories safe against a server that predates `create` (it would ignore the field). The server's exclusive create remains the authority for anything not yet listed.
- **Error on the Title field.** Per the "A bots form's button always answers" requirement and UI rule 43, a taken name is a field problem: the Title field shows "`<name>` already exists and was not changed. Choose another title.", gets focus, and the message clears when the title is edited. Other server refusals keep using the editor's banner. A `conflict` from the server is recognised by `ClientOperationError.code`.
- **No double create.** The editor ignores Create memory while a save is in flight, so a double press cannot report a conflict against the file it just created.
- **Client option.** `BotsClient.writeMemory(botId, path, contents, options)` takes `create?: boolean` alongside the `CommandOptions`; `create` is sent in the command data only when true.

## Risks / Trade-offs

- [New client against an older standalone server that ignores `create`] → The tab's pre-check still protects every memory it has listed; only a file written after the list loaded could be overwritten on such a server, which is today's behaviour.
- [Claim succeeds, fill fails] → The empty claim is removed best effort; if removal also fails, an empty memory file is left, which the user can delete. No existing data is lost.
- [Undo window] → A name held by an Undo toast is refused, which protects Undo: the file still exists until the toast closes.
