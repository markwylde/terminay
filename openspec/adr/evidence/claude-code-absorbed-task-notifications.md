# Claude Code task notifications: which ones start a turn

Measured 2026-12-07 with Claude Code 2.1.312 (the bot runtime pin) and
repeated for the first three probes with 2.1.337. Model Haiku, launched as bots
launch it (`-p --input-format stream-json --output-format stream-json
--verbose --no-session-persistence`, `CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0`),
with standard input held open for a minute after the prompt. Both versions gave
the same event order.

"Main" below means `parent_tool_use_id` is null. "Sub" means it names the
subagent's `Agent` tool use.

| Probe | Event order (abridged) | Turns (`system init`) |
| --- | --- | --- |
| 1. Background `sleep 3`, then foreground `sleep 8`, reply `ok` | main tool_result (bg started) → main tool_use (fg sleep) → **bg `task_notification completed`** → fg `task_started` → **fg `task_notification completed`** → main tool_result (fg) → main assistant text → result | 1 |
| 2. Background `sleep 15`, reply `ok` at once | result → `task_notification completed` → `init` → result `finished` | 2 |
| 3. Background `sleep 2`, then a 600-word reply, no more tools | main tool_result (bg started) → main assistant thinking → **`task_notification completed`** → main assistant text → result → `init` → result `finished` | 2 |
| 4. Foreground subagent runs foreground `sleep 3` | sub tool_use → sub `task_started` → **sub-Bash `task_notification`** → sub tool_result → **subagent (`local_agent`) `task_notification`** → main tool_result (Agent) → main assistant text → result | 1 |
| 5. Background `sleep 4`, then a foreground subagent runs `sleep 10` | main tool_result (bg started) → sub tool_use → **bg `task_notification`** → sub-Bash `task_notification` → sub tool_result → subagent `task_notification` → main tool_result (Agent) → main assistant text → result `ok … finished` | 1 (the agent reported the background task in that same turn) |

## Conclusions

- Every Bash call and every subagent, foreground or background, reports
  `task_started` and a `task_notification`. A foreground command's
  notification comes just before its own tool result.
- A notification followed in the same turn by a main-agent tool result, and then
  by the main agent's next model response, is delivered with that model call.
  No turn of its own follows. A subagent's tool result alone does not carry it
  (probe 5 only shows the main tool result doing so).
- A notification after the turn's last main-agent tool result, whether during
  the final model call or after the result, starts a turn of its own.

## Not measured

- A notification that lands between a tool result being emitted and the next
  model request being built. Counting it as queued keeps the earlier behaviour:
  the done check settles it after five minutes.
- A notification that arrives during a model call that then calls another
  tool. Terminay treats it as carried by that tool's result, the same way as
  one that arrives while a tool runs (probes 1 and 5).
- A turn that ends after a main-agent tool result with no further model call
  (interrupt, error, turn limit). Terminay keeps such a notification counted.
