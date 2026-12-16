## Context

`BotStore.revision` counts every commit to `bots.json`. `callTriggerTool` (`runtimeTriggers.ts`) and `outcome_report` (`runtime.ts`) compare the caller's `revision` with it. The scheduler commits when a trigger is evaluated (`markEvaluated`), and firings commit as their status changes. In the observed failure at 12:49 the number went from 2516 to 2521 between a list and a create. The #55 check fired and finished in that window, and no trigger event was recorded.

`BotExecutionRuntime.call` refuses unknown arguments with a fixed string. Claude Code can defer MCP tool schemas behind ToolSearch. The CLI bots run (2.1.332) also reads `_meta["anthropic/alwaysLoad"] === true` on a listed tool and then does not defer it; this was read from the binary, not from documentation, so implementation includes a live check recorded in `openspec/adr/evidence/`.

`ProjectHandleCodec` keys handles with a random value per run. Its comment makes "a handle from a previous run resolves to nothing" deliberate.

## Goals / Non-Goals

**Goals:** a bot's trigger write conflicts only when that trigger really changed; repeated requests still make no duplicate trigger or execution; a wrong call can be corrected from its refusal; fewer wrong calls.

**Non-Goals:** changing the Configure panel's commands or their server-wide `expectedRevision`; recording argument refusals in chat; making project handles stable across restarts; the `read_terminal` and `wait_for_idle` timeouts; coercing wrong argument shapes.

## Decisions

### 1. The store owns a per-trigger revision

`BotTrigger.revision` is a non-negative integer. `putTrigger` sets it: 0 for a new trigger; otherwise the previous value, plus 1 when the definition (name, enabled, prompt, condition, recovery, startupRetries, onNeedsHuman, gate, generation) or the blocker's presence, reason or action differs. `evaluatedThrough`, `missedCount`, `missedLatest` and the blocker's notice state do not count. Callers cannot set it.

Alternative: bump explicitly at each call site. Rejected: one missed site allows silent overwrites. Alternative: hash the definition. Rejected: a change and its reversal would accept a stale write.

A write that names an expected trigger revision always advances it, even when nothing differs, so a repeated update or disable is stale too. User writes advance it only on a difference.

Run, reset and retry change no definition. They take an `admit` callback and call it once, synchronously, after their own refusals (disabled bot, unconfirmed reset, source already running) and before any effect. The trigger tools pass `touchTrigger`, one store call that checks and advances the revision. A refused call therefore changes nothing. Once admitted, the revision stays advanced even if the launch then fails, because the work may have started; the caller re-reads before trying again.

### 2. Two separate expectations

`putTrigger` and `removeTrigger` keep the server-wide `expectedRevision` for user commands and gain `expectedTriggerRevision`, checked in the same synchronous step as the write. `triggers_update` awaits `prepare`, so checking only at entry is not enough. `remove` and `enable` check before they cancel pending work or stop a source.

`outcome_report` awaits redaction between its check and its effects. It rechecks the revision after the last await, before the outcome is stored, and then stores it and blocks or unblocks in the same synchronous stretch. Its idempotency receipt is still looked up first, so a replay returns the first result whatever the revision is now.

### 3. Create is guarded by name, not by revision

A create has no prior state to observe. The shared revision caused the reported errors and also refused the second of two unrelated creates in one turn. It did stop a retried create making a duplicate, so that guard becomes a name check: the tool refuses a trimmed name another of the bot's triggers has, with a conflict giving its ID (the lowest ID if the user made several). The check runs in `save`, synchronous with the write. It applies only to the bot's tool; users may name triggers as they like.

The guard holds while a trigger with that name exists. A create repeated after that trigger was renamed or deleted makes a new one. That is accepted: the realistic repeat is immediate, and a durable receipt would need a key.

Alternative: a required idempotency `key`. Rejected: a missing key is the most common refusal seen, and a fresh execution would choose a fresh key.

### 4. Refusals describe the contract

One validation error lists all unexpected and missing arguments, then the accepted and required ones. Agent-supplied names are JSON-quoted, cut to 64 characters, and at most 8 are listed. The same helper covers `draft`, and `condition` in create, update, preview and test, against the variant its `kind` names; an unknown or missing `kind` lists the kinds. It runs before any source executes. Security boundary: the execution capability and the inspect permission are checked first, so a refusal reveals nothing beyond the tool schemas already listed to every execution.

### 5. Every listed trigger tool is routed

`triggers_test`, `triggers_memory`, `triggers_reset` and `triggers_retry` are listed and implemented in `callTriggerTool`, but `BotExecutionRuntime.call` has no case for them, so a call returns nothing. They are routed, and reset and retry are recorded in chat like other trigger actions (their wording already exists). Boundary: they keep the execution capability's bot scope, and a test still runs in the bot's own container. A test result or memory page over the tool response limit is cut and says so, or continues at a later offset, because a refusal would come after the test had run. The call's abort signal stops the test.

### 6. Everyday tools are marked always-load

`tools/list` adds `_meta: {"anthropic/alwaysLoad": true}` to the ten tools the spec names. Clients that do not know the key ignore it. Marking every tool would cost context in each execution. It is added in `runtimeBridge.ts`, leaving `BOT_RUNTIME_TOOLS` provider-neutral.

### 7. Project handles stay per-run; the refusal explains

Security boundary: MCP reach. Handles stay opaque and run-scoped. Every unresolved handle gets the same text, so it discloses nothing about any project.

## Risks / Trade-offs

- [A legitimate second trigger with the same name is refused] → the error gives the existing ID; choose another name.
- [Update can rename onto another trigger's name] → allowed; it cannot create a duplicate.
- [Downgrade drops `revision`] → it reads as 0 again after upgrade; execution capabilities do not outlive the restart.
- [Always-loaded schemas cost context] → ten tools only.
- [The CLI stops honouring the mark] → calls still work, and refusals now explain themselves.

## Migration Plan

None: a stored trigger without a revision reads as 0 and gains one on its next write.

## Open Questions

None.
