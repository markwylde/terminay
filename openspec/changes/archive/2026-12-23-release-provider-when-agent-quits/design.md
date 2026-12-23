## Context

`TerminalActivityReducer` ignores all fallback signals while a session has a `provider`. `AgentStatusService.forwardActivity` calls `releaseProvider` only when observation was lost; a removed entry only sends a last provider state of `idle`. `setIntegrationEnabled(false)` clears the store without telling activity at all.

## Goals / Non-Goals

**Goals:** release the provider when the terminal has no agent root left; keep an unseen result.

**Non-Goals:** changing authority while a root is still bound; changing what a lost observer reports.

## Decisions

- **Release in place of the trailing `idle`.** When no root is bound to the previous terminal after a change, `forwardActivity` releases the provider the terminal holds (read from the activity snapshot; it can differ from the removed entry's when agents took turns) and sends no `idle`. Alternative: `idle` then release. Rejected: it marks every departure unread and erases the `done` that says a result was unseen.
- **The reducer decides what survives.** `releaseProvider` takes `agentGone`: a `done` the user has not acted on stays unacknowledged, remembered apart from the provider state because that can move on to `idle`; fallback state gathered around the agent's run (progress, progress claim, raw output and input-quiet timers, the command that ran the agent) is dropped. Lost observation does not set it, because the agent is still running. Alternative: the service inspecting entries. Rejected: only the reducer knows what the user has seen.
- **A foreground change never unreads an agent's terminal.** While a provider holds the terminal, the foreground going idle no longer clears `acknowledged`; otherwise an agent exiting turns a seen result back into an unseen one just before release.
- **Disabling releases too,** after the integration observers have run, so observation is already settled. Alternative: forwarding removals through `applyEntries`, which refuses writes while disabled.

No security boundary is crossed: release is scoped to the exact terminal identity, as ingestion is.

## Risks / Trade-offs

- [An unseen agent result is listed as a finished command after release] → the record stays unread; its category, text and time change.
- [The entry goes before the agent process leaves the foreground] → the terminal shows working, then a finished command, as for any program.
- [Another root stays bound when the driving one leaves] → unchanged by this change: the remaining root is heard at its next state change.
