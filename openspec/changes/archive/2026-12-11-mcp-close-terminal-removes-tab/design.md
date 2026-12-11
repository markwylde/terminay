## Context

`close_terminal` resolves the target in the caller's scope, checks write authorization, and ends the session. The workspace keeps the terminal panel. The renderer then shows that panel as an ended terminal: a read-only replay of its last output under "This session has ended and can't be resumed" (`src/components/endedTerminalReplay.ts`).

There are two implementations of `closeTerminal`:

- `apps/terminay-server/src/mcp/host.ts`, in `createMcpTerminalAdapter`. This is the MCP host that every server composes (ADR-0108), Desktop and standalone, so it is the one users hit.
- `apps/terminay-server/src/mcp/terminalAdapter.ts`, in `createServerTerminalControlAdapter`. Unit tests use it, and it reaches the workspace through an async `WorkspaceRepository`.

Both must keep the same contract.

Removing a panel is a server-owned workspace command, `panel.close`. The protocol path for it, which a client uses, ends the panel's session before applying it. The host path, `workspaceOperations.applyHostCommand`, applies the command and publishes the change to every layer (ADR-0059), but does not end sessions. The automation executor already uses `applyHostCommand` to drop a run's panel after the run exits, unless `keepTerminalAfterRun` is set, and it passes no `expectedRevision`.

`TerminalService.kill` returns without error for a session that has already ended or is gone. Otherwise it sends the signal and returns without waiting for the process to exit. A panel closed while its process is still exiting is already handled: the session is released once it exits (`closedWhileRunning` in `packages/server-core/src/composition.ts`).

`close_tab` is a different tool. It is a view operation relayed to the agent's client (ADR-0070), and it applies the client's close protection, such as the prompt for a busy terminal.

## Goals / Non-Goals

**Goals:**
- `close_terminal` removes the tab by default, and keeps it when the caller passes `keep_tab: true`.
- It works for headless bots, with no client reachable and no close protection.
- Scope checks, authorization and the MCP permission policy are unchanged.

**Non-Goals:**
- Changing `close_tab`, a person closing a tab by hand, or how an ended tab looks.
- Closing ended tabs whose session the server no longer lists, for example one evicted by the ended-session bound or restored after a restart. Those stay `terminal_not_found`, as they are today.
- A setting that lets the user override the agent's choice.

## Decisions

1. **Remove the panel on the server, not through the agent's client.** Whether a panel exists is server workspace state, not device view state. `rename_terminal` already changes panels this way. *Alternative:* relay through `close_tab`. Rejected because it fails for headless bots with `renderer_unavailable` and shows a busy-terminal prompt that an agent cannot answer. ADR-0070 covers view state only. ADR-0103 is respected: removing the tab is this tool's stated purpose, not an implicit change to anyone's view.
2. **End the session with `kill`, then apply `panel.close` through `applyHostCommand`.** `kill` keeps the existing authorization check (the project/terminal-session boundary), and the panel is removed only once it succeeds. *Alternative:* send the protocol `panel.close` as the MCP principal. Rejected because that path wraps the kill in `Promise.allSettled`, swallowing kill failures, and does nothing for a terminal without a panel.
3. **Each close applies with a fresh server-generated command id, and no `expectedRevision`.** `WorkspaceStore.apply` caches outcomes by command id. A request id cannot be used: clients choose their own, and may reuse one, for example a fixed `mcp-1` on every call. A reused id would replay an earlier close's cached outcome and leave the tab. Without an `expectedRevision`, a close is never refused for a stale revision. A retried close finds the panel already gone and succeeds (decision 4). This is how the automation executor does it.
4. **A panel that is already gone counts as success, with `tab_kept: false`.** The panel is looked up just before applying. A rejection because the panel no longer exists (on the async `WorkspaceRepository` path, a client can close it between `load` and `apply`) is treated as removed. Any other rejection, or a commit that throws, fails the call with `internal`, saying the terminal ended but its tab could not be removed. The session is not restarted. *Alternative:* report success with `tab_kept: true`. Rejected because the agent asked for removal and should know it did not happen.
5. **Cancellation is checked before `kill` only.** Once the session has been ended, removing the panel is part of the same operation and runs without re-checking the signal. This keeps a terminal that closes itself working: ending its own session aborts its request. The spec's rule against starting a later mutation after an abort is satisfied, because `panel.close` is no separate mutation the caller can cancel on its own.
6. **The parameter is `keep_tab`, default `false`, carried internally as `keepTab`.** It uses snake_case like other MCP inputs and camelCase inside, like `shellProfile`. The user chose removal as the default. *Alternatives:* keep the old default, or require the flag. Requiring it would break every existing caller.
7. **The result is `{ terminal, closed: true, tab_kept }`.** `tab_kept` is true only when a panel for the terminal still shows after the call. With `keep_tab: true` and no panel, it is false.
8. **The MCP approval prompt states the choice, and a malformed `keep_tab` is refused with `bad_request` before any prompt.** The summary becomes "close <terminal> and remove its tab" or "close <terminal>, keeping its tab", so Ask Permission binds what is shown (mcp-permissions). Bot action wording (ADR-0134) is unchanged: "close <terminal>" stays true in both cases.

Boundary crossed: MCP caller → server workspace authority. The caller still names only a terminal handle in its scope. The panel is found from the server's own state by session id and project, and never from caller input.

## Risks / Trade-offs

- [An agent relied on the tab staying open] → The tool description states the default and `keep_tab`, and the proposal notes the change as breaking.
- [A user is watching a terminal when a bot closes it, and loses the output] → The description tells agents to pass `keep_tab: true` when someone may want to read the output.
- [The process is still exiting when the panel closes] → This is the same as a person closing a busy tab. The existing `closedWhileRunning` handling releases the session once it exits.
- [Without `keep_tab`, the terminal leaves `list_terminals` and its retained output is released once its process exits; until then it may still be listed] → This is intended, the same as when a person closes a busy tab, and the spec says so. The call does not wait for the exit. Use `keep_tab: true` to keep it readable.

## Migration Plan

Ship together. Nothing persisted changes. To roll back, revert the change.

## Open Questions

None.
