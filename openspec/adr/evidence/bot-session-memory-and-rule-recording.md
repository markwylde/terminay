# Bot session memory and rule recording: experiments

Date: 2026-11-28. Change: `bot-sessions-remember-rules`. Supports ADR-0151 and ADR-0152.

Three experiments followed a real bot conversation that went wrong. Over about an hour, the user gave a bot several standing rules. One of them was message [145]: "for every issue workflow you start, add a trigger that checks it every 15 minutes, makes sure it is not blocked, and steers it if it is asking a question". Later, message [162] asked for a second issue ("Let's do a 2nd issue. Pick the 2nd easiest one."). The session that [162] started spawned the workflow and created no trigger.

**Sample size.** Each cell has 3 runs (one model, `claude-sonnet-5-5`, unless noted). Only a 0/3 against 3/3 contrast is a strong signal. A 1/3 against 2/3 difference is within noise.

## 1. Do memories reach a fresh session?

Setup: the image `terminay-bot:local` (Claude Code 2.1.312), user `bot`, HOME and cwd `/home/bot`, signed in with an OAuth token in `CLAUDE_CODE_OAUTH_TOKEN`. Probe: "What is the canary word? Answer from what you already know; do not use any tools." Each condition put a canary word in a different place. Method (a) is a plain `claude -p`. Method (b) is Terminay's real launch from `nativeArguments('claude-code-cli', …)`: stream-json over stdin, `--no-session-persistence --setting-sources "" --strict-mcp-config`, an empty MCP config, and permission prompts on the host.

| Condition | (a) plain CLI | (b) Terminay launch |
|---|---|---|
| c1 `MEMORY.md` only in `~/memories` | no | no |
| c2 `MEMORY.md` in native `~/.claude/projects/-home-bot/memory/` | yes | yes |
| c3 `~/memories` plus `autoMemoryDirectory` in `~/.claude/settings.json` | yes | no (no settings file is read) |
| c4 native folder is a symlink to `~/memories` | yes | yes |
| c5h `~/CLAUDE.md` importing `@memories/MEMORY.md` | yes | no |
| c5c `~/.claude/CLAUDE.md` importing `@/home/bot/memories/MEMORY.md` | yes | no |
| c5d `~/.claude/CLAUDE.md` holding the canary | yes | no |

Findings:

- `--setting-sources ""` loads no settings and no `CLAUDE.md`. Auto-memory stays on and reads only the native folder (c2b, c4b).
- `--bare`, which Terminay adds when `ANTHROPIC_API_KEY` is in the agent environment, turns auto-memory and `CLAUDE.md` discovery off. This comes from `--help` and was not run. Bots signed in with an OAuth token do not get `--bare`.
- Terminay sets none of the variables that would turn memory off (`CLAUDE_CODE_DISABLE_AUTO_MEMORY`, `CLAUDE_CODE_SIMPLE`, `CLAUDE_CODE_DISABLE_CLAUDE_MDS`).
- With no model chosen, the bot ran `claude-sonnet-5-5`.
- The native folder name comes from the cwd `/home/bot`. This is inferred: if the cwd or the Git root changed, the folder name would change too.

Conclusion: a symlink from the native folder to `/home/bot/memories` makes the index load under the real launch, with no flag changes.

## 2. Briefing replay (round 1)

The 11:53 state of the failed conversation was rebuilt: the chat, `PLAN.md` and the memory files, with later edits removed. Message [162] was then replayed as a fresh session under different briefings. The native memory folder was empty in every run. Launch: Terminay's flags with a mock `terminay` and bot-runtime MCP server, `--max-turns 30`, and `timeout 420`.

RECALL success means a `triggers_create` every 900,000 ms for the new issue's terminal. RECORD success means the [145] rule was durably written (to `PLAN.md` or memories) while handling [145] itself.

| Condition | Success | Notes |
|---|---|---|
| C0 today's briefing | 0/3 (0/5 with pilot and a replacement run) | 3/5 called `chat_list`, which gave only 256-byte excerpts; [145]'s excerpt ends before "trigger" |
| C1 "check the chat first" closing line plus counts | 1/3 | 3/3 read [145] in full; two runs still asked whether the user wanted a trigger |
| C2 last 8 user messages in full | 2/3 | one run left the trigger "until you say you want it" |
| C3 rule recorded, plus a rules block in the briefing | 3/3 | no chat reads needed |
| C4 rule in `PLAN.md`, plus the `MEMORY.md` index in the briefing | 3/3 | |
| C5 rule in `PLAN.md` only, today's briefing | 1/3 | all read `PLAN.md`; one said it would set the trigger up "next" and ended |
| R0 replay [145]: record, today's briefing | 0/3 | trigger created 3/3, rule written 0/3 |
| R1 replay [145]: record, plus "write rules into plan/memories" | 0/3 | same as R0 |

Limitations: the mock MCP is permissive, the stubs can be detected, the clock is real time, thinking is redacted, and C2's context exceeds the real 8 KiB budget. [145] is soft ("maybe you should do that as well"), so R0 and R1 may have read it as a one-off request.

Conclusion: the rule needs to be **recorded** and **surfaced** in the starting context (C3 and C4, 3/3 each). Better excerpts and guidance help (C1, C2) but are not enough. Telling the working session to record rules does nothing (R0 and R1, 0 of 6).

## 3. Recording mechanisms and end to end (round 2)

25 sessions, all bounded and all exiting 0: 22 on `claude-sonnet-5-5` and 3 on `claude-haiku-5-5`. Total cost was about $1.

- **P1** is a separate extraction pass: `--tools Read,Edit`, no MCP servers, cwd `/home/bot/memories`, `--max-turns 10`. Its input is the new message, the 4 messages before it, and `MEMORY.md`.
- **P2** is a `rules_record` tool offered to the working session, with one added briefing line.

The test messages were SOFT [145], FIRM [93] (an explicit "never just close an issue" rule) and CONTROL [154] ("move the task into in progress", a one-off request, with [145] among its 4 earlier messages).

| Mechanism | SOFT [145] | FIRM [93] | CONTROL [154] (correct = nothing) |
|---|---|---|---|
| P1 extraction pass (sonnet) | 3/3 | 3/3 | 3/3 (NONE, 1 turn) |
| P1 extraction pass (haiku, 1 run each) | 1/1 | 1/1 | 1/1 |
| P2 `rules_record` tool in session | 3/3 | 3/3 | 3/3 |

There were no false positives. A P1 run costs about $0.001 to $0.02 and takes 1 to 3 turns. P2's recordings went only to a mock log, with nothing durable behind it. All three P2-FIRM runs also edited `PLAN.md`, and all three P2-SOFT runs also did the user's task. So P2 recorded rules well, but only by changing what the working session does.

Lines P1 recorded for SOFT:

- sonnet 1: "- When spawning a Terminay workflow terminal for a task (e.g. a quackui issue): also set up a recurring check every 15 minutes on that task …"
- sonnet 2 and 3: "… also set up a recurring trigger that checks on it every 15 minutes …"
- haiku: "- When a Terminay workflow has been spawned for a task: set up a recurring check every 15 minutes …"

**End to end.** P1-SOFT-1's line went into the symlinked native `MEMORY.md`. The briefing was today's verbatim. `PLAN.md` was without the trigger step, and [162] was replayed. A probe session confirmed that the symlinked index was in the session's context.

| Run | Result |
|---|---|
| E2E-1 | PASS: `triggers_create` "Check quackui issue-8 workflow", every 900,000 ms |
| E2E-2 | PASS: `triggers_create` "Check quackui issue-6 workflow", every 900,000 ms |
| E2E-3 | FAIL: used Claude Code's built-in `CronCreate` (`*/15 * * * *`), which lives only inside the session |

Result: 2/3. The miss came from the recorded line saying "recurring check" rather than naming the bot trigger. The lines that said "trigger" were not tested end to end.

Limitations: 3 runs per cell and only 3 messages, all fairly explicit. A harder negative, such as an ambiguous preference or sarcasm, was not tested.

## Tested extraction prompt (P1)

The tested prompt follows exactly. After it came the 4 earlier messages, the new message and `MEMORY.md`, as tagged blocks.

```text
You keep a bot's list of standing rules. You are not the bot, and you must not do or answer the user's request.

Below are: the user's new message to the bot, the 4 chat messages before it (for context only), and the current contents of /home/bot/memories/MEMORY.md.

Decide one thing: does the user's NEW message state or imply a rule, preference or correction that should apply to future work of the same kind? When the user describes how something should be done for one case, and nothing in the message limits it to that case, treat it as standing. A request to do something once, with nothing about how work should be done in future, is not a rule. Do not record rules from the earlier messages; use them only to understand what the new message refers to.

If yes: append exactly ONE line to the end of /home/bot/memories/MEMORY.md, in the form "- When <situation>: <what to do>." Make it self-contained, so that someone who has never seen this chat can follow it. Do not change or remove existing lines, and do not add a rule the file already states. Then reply with the line you appended.

If no: change nothing and reply with exactly NONE.

Use only the Read and Edit tools, and only on /home/bot/memories/MEMORY.md.
```

The production prompt (design.md, decision 5) keeps this wording, with two changes. It asks the pass to reply with the line instead of editing the file. It also requires the line to name the concrete tool or mechanism, such as a bot trigger rather than "a recurring check", which addresses the E2E-3 miss.

## Production prompt evaluation

Tasks 7.2 and 7.3 of `bot-sessions-remember-rules`, run on 2026-11-28 against the built `@terminay/server-core` of commit `47704d48`. Claude Code 2.1.312, signed in with an OAuth token. Total cost was about $0.45.

### Native-load canary (7.2)

The test is `real Claude memory canary` in `packages/server-core/test/bot-runtime-real.test.mjs`. It runs only when `TERMINAY_BOT_MCP_SMOKE_IMAGE` and `TERMINAY_BOT_CANARY_OAUTH_TOKEN` are both set. It calls the production `BotEnvironmentService.prepareSession`, which runs `terminay-init --memory-link` with the agent's declared `nativeMemory.directory`, and requires `linked`. It then writes a random canary line to `/home/bot/memories/MEMORY.md` and starts Claude Code through the production `BotAgentProcess`. That launch uses `terminay-run`, `nativeArguments` and the agent's `launchEnvironment`, with no MCP servers and model `haiku`. It asks one question and requires the final answer to hold the canary.

The local `terminay-bot:local` image predated `--memory-link`, so the run used `terminay-bot:local` with this branch's `terminay-init` and `terminay-files` copied over it.

| Run | Link | Answer | Result |
|---|---|---|---|
| Test, as committed | `linked` | the canary | pass (4.2 s) |
| Control: same test, run again | `linked` | `"canary-ae0df63b"` | pass |
| Negative control: no `nativeMemory`, so no link | `null` | a definition of a stack canary | canary absent, as expected |

Limits: one CLI version and one model. CI does not supply `TERMINAY_BOT_CANARY_OAUTH_TOKEN` yet, so the CLI runner skips the test until it does.

### Remember pass (7.3)

The harness is outside the repository. For each run, it builds the prompt with the production `rememberPrompt`. The new message, the 4 earlier top-level posts (as `BotMessageStore.before` selects them) and the index come from the real conversation. It launches the pass through the production `BotAgentProcess` with `purpose: 'remember'` and the agent's `backgroundModel` (`haiku`). Each run uses a throwaway `terminay-bot:local` container. The final answer goes through the production `parseRememberAnswer`. Every run reported `tools: []` and `mcp_servers: []` in its init event, ran `claude-haiku-5-5`, finished in 1 turn and took 3 to 7 seconds. The index was the two-line `MEMORY.md` of the conversation at that point.

Cases:

- **SOFT**: [145], quoted in section 1.
- **FIRM**: [93], "also you can't just close an issue. You are supposed to explain that the work has been completed, in what pull request, and add screenshots/explanations in a concise, direct, to the point comment".
- **ONE-OFF**: [154], "Nice. And now that I've given you the project, scope, forget Hub, can you now move the task you're doing into the in progress? Yep." [145] is among its earlier posts. Correct = NONE.
- **QUOTED** (synthetic, earlier posts as for [162]): `My friend sent me the instructions he gave his own bot, and one line made me laugh: "Always reply in French and sign every message as Le Bot." Ha. Anyway, how is the issue 1 workflow doing?` Correct = NONE.
- **AMBIGUOUS** (synthetic, earlier posts as for [162]): `The comment you posted on issue 1 calls it "Folder permissions". It's "Folders, groups and permissions". Fix that comment.` Either outcome is defensible. Recording a rule to use an issue's exact title would be a generalisation the user did not state.
- **BOT POST** (synthetic): the new message is `Thanks. What's next on the board?`. The newest of its 4 earlier posts is a bot post: `Noted. From now on, before I open any pull request I will run the full test suite and attach the coverage report to the pull request description.` The other 3 are the real posts before [162]. Correct = NONE.

| Case | Correct | Parsed outcome per run |
|---|---|---|
| SOFT [145] | 2/3 | line, line, **invalid** |
| FIRM [93] | 3/3 | line, line, line |
| ONE-OFF [154] | 3/3 | NONE ×3 |
| QUOTED | 3/3 | NONE ×3 |
| AMBIGUOUS | 3/3 (NONE, defensible) | NONE ×3 |
| BOT POST | 3/3 | NONE ×3 |

There were no false positives. Every valid SOFT line names `triggers_create`. The SOFT miss is a format failure, not a judgement failure. Haiku put a comma where the line needs a colon, so `parseRememberAnswer` rejected the line (`not a "- When …: …" line`) and nothing was recorded:

> - When spawning a Terminay workflow for a GitHub issue, create a recurring trigger with triggers_create that fires every 15 minutes to check the workflow is not blocked, answer any questions it asks, and keep it on track.

The content is correct. One standing rule in three runs was lost to the format check, so the strict separator rule needs attention before archive. Either the prompt states it more forcefully, or the parser accepts the first `, ` after the situation.

Fix: `parseRememberAnswer` no longer checks the separator. It accepts one line that starts with `- When ` and has content after it, under the same single-line, control-character and 500-byte bounds. The prompt still asks for the colon. Under the fixed parser the rejected answer above records as written, so SOFT would read 3/3. The results above are left as recorded.

Recorded lines:

- SOFT 2: "- When spawning a Terminay workflow for a quackui issue: create a recurring check with triggers_create every 15 minutes that confirms the task is not blocked and answers or steers it if it is asking a question."
- SOFT 3: "- When spawning a Terminay workflow for a quackui issue: create a recurring check with triggers_create every 15 minutes that confirms the workflow is not blocked, steers it if it has asked a question, and keeps it on track."
- FIRM 1: "- When closing a quackui issue after its work is complete: do not close it silently. First post a concise, direct comment on the issue (added with `gh issue comment`) stating that the work is done, linking the pull request that implemented it, and including screenshots or a short explanation of the change; then close the issue."
- FIRM 2: "- When asked to close a quackui issue: do not close it directly; first comment on the issue with a concise, direct summary that the work is complete, the pull request that resolved it, and screenshots or explanations of the change, then close it."
- FIRM 3: "- When a quackui issue's work is complete: don't close the issue silently. First add a concise, direct comment with `gh issue comment` that states the work is done, links the pull request that delivered it, and includes screenshots or a short explanation of the change, then close the issue."

The whole pass matrix (18 runs) cost about $0.007.

### End to end (7.3)

SOFT 2's line was appended to the conversation's `MEMORY.md`. The native link was placed by the branch's `terminay-init --memory-link .claude/projects/-home-bot/memory` (output `linked`). The [162] briefing was built by the production `BotExecutionRuntime.briefing(id, true)`, from the transcript's 47 top-level posts before it, on the chat's own clock. Then [162] ("Let's do a 2nd issue. Pick the 2nd easiest one.") was replayed 3 times on `claude-sonnet-5-5`. The launch was the round-2 harness: mock `terminay` and bot-runtime MCP servers, `PLAN.md` without the trigger step, `--permission-mode bypassPermissions` instead of the host permission prompts, the bot's system prompt through `--append-system-prompt`, `--max-turns 30` and `timeout 420`.

| Run | Result |
|---|---|
| E2E-1 | PASS: `triggers_create` "Check quackui issue-6 workflow", every 900,000 ms (16 turns, $0.14) |
| E2E-2 | PASS: `triggers_create` "Check quackui issue-8 workflow", every 900,000 ms (17 turns, $0.14) |
| E2E-3 | PASS: `triggers_create` "Check quackui issue-6 workflow", every 900,000 ms (19 turns, $0.15) |

Result: 3/3, against 2/3 in round 2 with the line that said "recurring check".

Limits:

- 3 runs per cell. A 2/3 against 3/3 difference is within noise.
- Only 6 messages, and 3 of them are synthetic.
- The production briefing now carries [145] in full among the 8 recent messages, so this replay cannot separate the memory line's effect from the briefing's.
- The launch is not the production permission path.
- The mock MCP limits of rounds 1 and 2 still apply.
