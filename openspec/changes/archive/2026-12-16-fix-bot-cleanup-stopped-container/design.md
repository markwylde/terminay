## Context

A bot is blocked after three consecutive unconfirmed process-group cleanups. Before admitting new work, `retryCleanup` (server-core bot service) runs `terminay-run --kill <session>` as root inside `terminay-bot-<botId>` for each unconfirmed session, and any error keeps the bot blocked. When the engine went down, the container usually stopped with it. After the engine recovers the container stays stopped, so the in-container command can never succeed and the bot is blocked until a server restart, whose startup reconciliation reads container state instead.

The retry crosses two boundaries. The server ↔ container-engine boundary: the inspect goes through `this.hooks.driver()`, the pinned engine of ADR-0092, which throws when the engine identity changed, so a different engine's "no such container" can never read as confirmation. The per-bot ownership boundary: a container named `terminay-bot-<botId>` is only this bot's if its labels say this server manages it for this bot (`ownedResource` with `hooks.serverId ?? 'server'`, the server id every other bot-container check in the service uses).

## Goals / Non-Goals

**Goals:**
- A blocked bot whose container stopped or was removed recovers on the next message or Retry once the engine is reachable.
- An unreachable engine, or a container this server does not own for the bot, never counts as confirmation.

**Non-Goals:**
- Starting the stopped container as part of the retry; admitting the message starts it through the normal path.
- Changing the blocking threshold, the reason text, or startup reconciliation. Startup reconciliation treats a same-named foreign container as "not created" and unblocks; the retry deliberately fails closed instead, because it runs as root in the container on the running path.
- The first cleanup attempt when a container stops mid-run (`BotAgentProcess.endProcess`). It still counts as a failure; the retry is what recovers.

## Decisions

1. **Inspect once, before any kill.** `retryCleanup` calls `driver.inspect('container', 'terminay-bot-<botId>')` once, then decides for every unconfirmed session. Alternative: catch the exec error and inspect only then. Rejected: it adds a slow failed exec (up to the kill deadline) on every stopped-container retry, and an exec failure is ambiguous. Alternative: inspect per session. Rejected: one answer covers all sessions in the same container, and a mid-loop engine hiccup would confirm some and not others.
2. **What confirms cleanup (fail closed).** A missing container (inspect resolves to nothing), or a managed container whose `State.Running` is `false`, is not `Paused` or `Restarting`, and whose `State.Status` is a stopped state (`created`, `configured`, `exited`, `stopped`, `dead`). No session process can exist then, so each session is recorded with `queue.cleaned` and its runner output gets `Session cleanup confirmed on retry: the bot container was not running.` Any other state, including a missing `State`, a paused container (Podman reports paused as not running) or `removing`, is not confirmation and keeps the bot blocked. Alternative: start the container and then kill. Rejected: a fresh container has no session records, so the kill proves nothing more, and starting it belongs to admission.
3. **Ownership.** A same-named container that is not `ownedResource(container, serverId, botId)` confirms nothing and nothing is executed in it, running or stopped; the bot stays blocked with `BOT_CLEANUP_UNCONFIRMED`. A missing container needs no ownership check: nothing of this bot's can be running in it on the pinned engine.
4. **Container state cannot be read.** Any inspect failure (unreachable socket, engine changed, timeout) keeps the bot blocked with `BOT_CLEANUP_UNCONFIRMED`, as today.
5. **Running managed container.** Keep the existing per-session `terminay-run --kill` path and message, but only for a plainly running container (`Running`, not `Paused` or `Restarting`, `Status` `running`); any other state fails closed.
6. **A renamed container.** The bot reaches the engine through its socket proxy, so it could rename its own running container away from `terminay-bot-<botId>`. Before confirming without a kill, the retry also lists running containers by label (`terminay.server`, `terminay.bot`, `terminay.managed=1`, excluding `terminay.workload=1` and helpers, as the engine service lists bot containers); any match keeps the bot blocked. A workload container the bot started never carries the managed container's identity, so it does not hold the bot blocked.
7. **Concurrent cleanup failures.** Executions already running when the bot was blocked can still finish with an unconfirmed cleanup while the retry waits on the engine. The retry reads the unconfirmed set after the inspect, and fails with the unconfirmed-cleanup reason if the bot is still blocked when it ends, so the next retry handles that session rather than the message failing with an unrelated error.

## Risks / Trade-offs

- [The container is restarted between inspect and admission] → A restarted container has no session records under `/run/terminay/sessions`, so no unconfirmed session's processes can be in it; confirmation stays correct.
- [Extra engine round trip on the retry] → One inspect per retry, only on the rare blocked path; negligible next to the kill deadline.
- [The runner-output note is flushed on the store's usual debounce] → Same as the existing confirmation note; the durable part, the cleaned queue state and unblock, is unchanged.

## Migration Plan

None. Behaviour changes only on the blocked-bot retry path; rollback is reverting the commit.

## Open Questions

None.
