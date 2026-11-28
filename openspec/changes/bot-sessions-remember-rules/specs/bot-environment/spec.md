## ADDED Requirements

### Requirement: Native memory location

A bot agent contribution SHALL be able to declare a native memory location: a directory, relative to the bot's home, from which the agent loads a `MEMORY.md` index into every fresh session on its own. For Claude Code, whose sessions run in `/home/bot`, it SHALL be `.claude/projects/-home-bot/memory`. The location SHALL be validated with the contribution. It SHALL NOT be empty, absolute, or contain `.` or `..` segments, and it SHALL NOT lie inside `memories` or `.terminay`.

Each time Terminay prepares an execution of a bot whose agent declares a native memory location, it SHALL make that location resolve to the bot's `memories` directory, as `bot` in the bot's container, before the agent is handed its task:

- when the location is already a symbolic link to `/home/bot/memories`, nothing SHALL change;
- when it does not exist, Terminay SHALL create its parent directories and a symbolic link there to `/home/bot/memories`;
- when it is an empty directory, Terminay SHALL replace it with that link;
- when it is a directory that holds only regular files, Terminay SHALL move each of them into `memories`, except that a file whose name `memories` already uses SHALL be moved in under a new name, the original name with a numeric suffix added. Each move SHALL be one atomic operation that fails, rather than replaces, when the destination exists, such as `renameat2` with `RENAME_NOREPLACE`, or a hard link followed by an unlink. On that failure Terminay SHALL try the next suffix. Terminay SHALL then replace the emptied directory with the link. It SHALL never overwrite a file;
- when it is a directory that holds anything other than regular files, such as a subdirectory or a link, Terminay SHALL move nothing and SHALL leave the directory and everything in it in place;
- when it is anything else, such as a file or a link to another place, Terminay SHALL leave it unchanged.

Terminay SHALL NOT follow a symbolic link while it does this. For one bot, the link step SHALL run for at most one execution preparation at a time. When the link cannot be put in place, Terminay SHALL log why and SHALL treat that execution's launch as one that does not load native memory, so the context block carries the index instead (see terminay-bots, Memories).

A launch SHALL be counted as loading native memory only when the agent declares a native memory location, the link is in place, and the driver's launch for that execution leaves the agent's native memory on. A Claude Code launch with an API key, which runs with `--bare`, leaves it off.

Terminay SHALL NOT detect at run time whether the agent actually reads the linked location. That the pinned CLI version loads the index through the link SHALL be established for each pinned version by a canary test, which a release of a new pinned version SHALL pass.

The Memories tab and Files SHALL keep reading `memories` itself. Files SHALL keep refusing to follow the link.

#### Scenario: First start of an existing bot

- **WHEN** a Claude Code bot with 35 memory files and an empty `.claude/projects/-home-bot/memory` directory starts an execution
- **THEN** that directory is replaced by a symbolic link to `/home/bot/memories`, and the session's agent loads `MEMORY.md` from it

#### Scenario: Agent memory already there

- **WHEN** `.claude/projects/-home-bot/memory` holds `MEMORY.md` and `notes.md`, and `memories` already holds a `MEMORY.md`
- **THEN** `notes.md` is moved into `memories`, the agent's `MEMORY.md` is moved in as `MEMORY-1.md`, the existing `memories/MEMORY.md` is unchanged, and the folder becomes the link

#### Scenario: Destination created during the move

- **WHEN** Terminay moves `notes.md` from the native folder while the bot's agent creates `memories/notes.md` at the same moment
- **THEN** neither file is overwritten: one keeps the name `notes.md`, and the other is moved in under a numeric suffix

#### Scenario: Two executions prepared together

- **WHEN** two executions of the same bot are prepared at the same moment while the native folder still holds files
- **THEN** the link step runs for one preparation and then the other, each file is moved exactly once, and the location ends as one link

#### Scenario: Something unexpected at the location

- **WHEN** `.claude/projects/-home-bot/memory` is a symbolic link to `/tmp/elsewhere`
- **THEN** it is left unchanged, the reason is logged, and that execution's context block carries the memory index

#### Scenario: Native folder holds a subdirectory

- **WHEN** `.claude/projects/-home-bot/memory` holds `notes.md` and a subdirectory `nested`
- **THEN** neither is moved, the directory is left in place, the reason is logged, and that execution's context block carries the memory index

#### Scenario: API key launch

- **WHEN** a Claude Code bot signed in with an API key starts an execution
- **THEN** the link is still put in place, and the context block carries the memory index because the launch runs with native memory off
