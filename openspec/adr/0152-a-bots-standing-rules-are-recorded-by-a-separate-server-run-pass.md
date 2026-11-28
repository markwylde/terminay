# ADR-0152: A bot's standing rules are recorded by a separate server-run pass, and the server writes and shows each one

Status: proposed, supersedes ADR-0134 in part
Date: 2026-11-28
Supersedes: ADR-0134 (decision 3, "words come from the server, never from the agent", for Remembered entries only)

## Context

Rules a user gives a bot in chat are lost between its fresh sessions unless something records them. Telling the working session to write rules down recorded nothing in 0 of 6 runs. A separate extraction pass that saw only the new message, the 4 messages before it and the index recorded a standing rule correctly in 3 of 3 runs on a soft message and on a firm one. It produced no false positive on a one-off request, and Haiku did as well in single runs. End to end, the recorded rule changed the next session's behaviour in 2 of 3 runs. The miss came from a line that named "a recurring check" rather than a bot trigger (`./evidence/bot-session-memory-and-rule-recording.md`).

ADR-0134 lets only Terminay's own words into an action entry. Showing the user what was remembered requires quoting the recorded line, which a model wrote.

## Decision

1. **After each user-authored chat message, the server runs one remember execution.** It is separate from the reply and does not do the user's task. It runs on the bot's own agent and sign-in, with the agent's declared background model (Claude Code: `haiku`). It has no MCP servers, no tools, no shell or desktop, and no context block or briefing. It runs only on a driver whose pinned CLI can turn every tool off (Claude Code, `--tools ""`). For any other driver, including Codex, remembering is unavailable. It runs in a slot of its own, one at a time per bot, never in a work, coordination or check-in slot. It is bounded to 2 minutes and 16 KiB. Trigger firings, bot posts, edits and retries start none. A per-bot **Remember rules** setting, on by default, turns it off.
2. **The pass returns a line, and the server writes it.** The answer is `NONE` or one self-contained line, `- When <situation>: <what to do>.`, that names the concrete tool or mechanism. The server validates the line, redacts it, and appends it to `MEMORY.md` under the bot's index lock, unless the index already held that exact line. Recording proceeds as marked, appended, entry recorded, with each step persisted on the remember session. A restart therefore completes it exactly once, and a Clear chat during completion keeps the rule but records no entry. Anything else records nothing. The pass never writes a file.
3. **Every recorded rule is visible.** The server records a `remember` action entry, "Remembered: <line>", linked to the bot's memory index. This is the one action entry whose description quotes model text, and it supersedes ADR-0134 decision 3 for this entry only. Its link target is still resolved by the server, never from the text. Nothing is shown when nothing is recorded.
4. **The pass stays in the background.** Its failure never fails or delays the user's message. The exception is process cleanup, which it shares with every execution: an unconfirmed cleanup counts toward the bot's cleanup-failure block. It raises no notification, wakes no failure investigation, gets no check-in, and is not a recent failure or a sibling in any briefing. Its sessions are hidden from the Sessions tab's default list, can be inspected under a Remember filter, and are retained under their own bound.

## Rejected alternatives

- **Recording through the working session**, by an instruction or a `rules_record` tool. It depends on a session that may be stopped, replaced or busy, and on every agent cooperating.
- **Letting the pass edit `MEMORY.md`.** Concurrent passes and sessions could clobber the file, and a pass holding tools could do more than append.
- **Recording silently.** A wrong rule would steer every later session with no sign of where it came from.

## Consequences

- One extra small execution per user message, on the bot's own quota.
- A wrong rule applies until the user removes it. The Remembered entry and the Memories tab are the correction path. Automatic reversal and pruning are not part of this decision.
- Only the user's new message can be the source of a rule. Earlier messages, including bot posts that may carry web content, are context only. This limits persistent prompt injection through the index, but does not prevent it.
