## Why

A bot forgets what the user told it. Each chat message starts a fresh agent session, which is intended, but a rule the user gave twenty minutes earlier ("for every workflow you start, add a trigger that checks it every 15 minutes") is gone by the next message: the bot skips it, or asks the user something the chat already answers. In a real conversation, and in a replay of it on `claude-sonnet-5-5`, today's setup created the required trigger 0 times out of 5.

There are three technical causes, all measured (`openspec/adr/evidence/bot-session-memory-and-rule-recording.md`):

1. **Memories never load.** Memories are Markdown files in `/home/bot/memories`, but Claude Code runs with `--setting-sources ""` and its native auto-memory reads only `~/.claude/projects/-home-bot/memory/`, which is empty. Only pinned memories are injected, and nobody pins. A fresh session saw a canary in `MEMORY.md` only when the file was in the native folder or that folder was a symlink to `/home/bot/memories`.
2. **The briefing hides what the user said.** It carries the last 4 top-level messages cut to 256 bytes. It has no message counts, although `bot-message-log` requires them, and it ends with "Fetch older context only when needed". The excerpt of the key message was cut before the word "trigger".
3. **Nothing records a rule.** Telling the working session to write rules down recorded nothing in 0 of 6 runs. A separate extraction pass recorded a standing rule correctly 3 of 3 times on a soft message and on a firm one, with no false positive on a one-off request.

Starting a fresh session per message stays. This change makes each fresh session start knowing the rules.

## What Changes

- **Memories load natively.** When a bot's execution is prepared, Terminay makes the agent's native memory location resolve to the bot's `memories` directory. For Claude Code this means `~/.claude/projects/-home-bot/memory` is a symlink to `/home/bot/memories`. An empty folder already there is replaced. Files already there are moved in without overwriting anything. An agent contribution declares this location. When an execution's launch does not load native memory (an agent that declares none, or Claude Code started with an API key, where `--bare` turns auto-memory off), Terminay puts the bounded index in the session's context block instead.
- **Every bot has a memory index.** `MEMORY.md` in the memories directory has one line per memory. Before each execution, Terminay creates it if it is missing and appends a line for any memory file it does not mention. It never rewrites or reorders existing lines, so existing bots get an index at their next start. The Memories tab shows the index above the ordinary memories. The index can be edited but not pinned or deleted, and the tab warns when the index passes the agent's native load limit (200 lines or 25 KB for Claude Code). The terminay-bots rule against writing agent instruction files is restated so that it is clear the index is bot memory.
- **Rules are recorded by a separate remember pass.** After each user-authored chat message, the server runs a small remember execution alongside the reply. It runs on the bot's own agent and sign-in, with a cheap model where the agent declares one, in a slot of its own, with every tool off. It is available only where the launch can turn every tool off, which in this change means Claude Code. For Codex, **Remember rules** shows as unavailable. It does not do the user's task. It returns at most one self-contained line that says when the rule applies and what to do, naming the concrete tool or mechanism. The server appends that line to `MEMORY.md`, one append at a time per bot, and records a **Remembered: …** action entry in Chat that links to the Memories tab. A failure is silent and never delays the reply. The one exception is process cleanup: a remember pass's unconfirmed cleanup counts toward the bot's existing cleanup-failure block. Recording is persisted step by step, so a crash completes it exactly once. A new per-bot Profile setting, **Remember rules**, turns the pass off. It is on by default. Remember executions are kept out of the Sessions tab's default list but can be shown with a Remember origin filter.
- **The briefing carries more of what the user said.** It shows up to 8 recent top-level messages. A user message gets an excerpt of up to 1 KiB and a bot post up to 256 bytes. The briefing gives message counts (total, last hour, last day), the server time, and how many messages are shown out of how many. Its budget rises from 8 KiB to 12 KiB, with a revised drop order. The closing guidance becomes: before acting or asking the user anything, check whether the chat already covers it, because asking something the chat already answers is a failure.
- **The environment note tells the truth about memory.** It says the index is already loaded, that a memory file should be read when its index line is relevant, and that durable notes belong in `/home/bot/memories`.
- **Out of scope:** pruning or merging old rules, reversing a rule automatically, coalescing rapid messages into one pass, and changes to steering.

## Capabilities

### New Capabilities

None. Memory, briefing and execution admission are already covered by existing capabilities.

### Modified Capabilities

- `terminay-bots`: Bot profile gains **Remember rules**. Bounded concurrent execution admission gains the remember slot, which has no shell or desktop. Stopping a turn and closing an agent allows the remember pass's time bound. Sessions gains the remember origin, hidden by default. Memories gains the index, native loading and the instruction-file reconciliation. New requirements cover the memory index, the remember pass, and what the session is told about memory.
- `bot-message-log`: Bounded context, Briefings trim in a fixed order, and Briefings report recent failures and Shared resources and admission change for the larger briefing, the counts, the new closing guidance, the exclusion of remember failures, and the remember pass having no shell or desktop. Terminay actions in the message log, Action entry content, Action link targets and Action links change for the Remembered entry and its Open memories link. A new requirement covers the Remembered entry.
- `bot-cli-runtime`: a new requirement covers how a remember execution is launched: no MCP servers, every tool off (and unavailable on drivers that cannot do that), a background model checked in two stages, and bounded time and output.
- `bot-environment`: a new requirement covers the native memory link, placed when an execution is prepared.
- `bot-failure-follow-up`: A bot is woken by its own failures excludes remember executions, as it already excludes check-ins.
- `bot-check-ins`: A running session gets a check-in every 15 minutes excludes remember executions.

## Impact

- `packages/extension-api/src/bots.ts`: `BotAgentContribution` gains an optional `nativeMemory` (home-relative directory) and `backgroundModel`, validated with the other contribution fields. `extensions/builtin-agents/package.json` declares them for Claude Code.
- `docker/terminay-bot/bin/terminay-init`: a `--memory-link` mode, run as `bot` with the same directory-descriptor discipline as `--config`.
- `packages/server-core/src/botService/`: `environment.ts` (`prepareSession`), `memories.ts` (index reconciliation, append, context fallback, environment note), `runtime.ts` (briefing), `messages.ts` (counts, excerpts), `queue.ts` (remember slot), a new `remember.ts` (prompt, parsing, dispatch), `service.ts` (dispatch after a user post, action entry), `native.ts` (remember launch arguments), `sessions.ts` (remember origin and retention), `failureFollowUps.ts` and `checkIns.ts` (exclusions).
- `packages/protocol`: a `remember` session origin, a `memory` action target, the `rememberRules` profile field, and an `index` flag and over-limit facts on the memory listing.
- `src/workspace/bots/`: Memories panel (index row, warning), Sessions panel (Remember filter), Profile (switch), action rows (Open memories).
- One extra small execution per user message, on the bot's own sign-in.
