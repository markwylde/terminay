## Context

A continuous source (SSE, file watch) runs as a long-lived worker launched by `BotTriggers.launch(t)`. The worker closes over the trigger object `t` it was launched with and passes it to `acceptObservation`, which calls `BotSourceStore.commit(t, …)`. `commit` copies `t.name`, `t.prompt` and `t.gate` into each pending event, and the pending event is what dispatch later uses to run the gate and build the session's first message.

`save()` keeps the trigger's generation when the condition is unchanged (ignoring the anchor) and only then skips `stopSource`. Generation fencing (ADR-0096, status proposed, and the code's `current()` check) already guarantees that a worker whose generation no longer matches is stale and is aborted. So an edit that touches only the name, prompt or gate leaves the old worker running with the old snapshot, and every event it reports uses the old definition. `health()` has the same shape: it reports a condition failure follow-up with the launch-time `t.name`.

## Goals / Non-Goals

**Goals:**
- The next event after an edit uses the saved name, prompt and gate.
- A definition-only edit does not interrupt a continuous source.
- A condition failure follow-up names the trigger as it is saved.

**Non-Goals:**
- Changing which edits change the generation, or how conditions are compared.
- Changing firings already recorded: they keep the prompt and gate they were recorded with.
- Schedule catch-up recovery (`check()` and `acceptTime()`), which also captures the trigger across awaits. It is a separate path with its own contract and is left for its own change.
- Restarting a polled check's pending retry on a definition-only edit.

## Decisions

**Resolve the saved trigger when an event is recorded, rather than restarting the worker.** `acceptObservation` looks up the stored trigger of the same bot by id after its existing stale check, and records the firing from it. The stale check already requires that trigger to exist with the worker's generation, so the stored condition equals the worker's condition: observation evaluation and checkpoint keys are unaffected, only the definition fields copied into the event change. The lookup and the commit happen in the same synchronous step after the last await, so no edit can land between them.

Alternative considered: restart the worker when name, prompt or gate change. Rejected: it drops an SSE connection (events sent while reconnecting may be lost when the source cannot replay), re-establishes a file-watch baseline, and adds container work for a change that does not affect observation.

**Name the trigger by its saved name in health follow-ups.** `health()` already re-reads the stored trigger for its generation check; it uses that record's name when it reports a condition failure.

Boundary: the bot boundary. The lookup is scoped to `t.botId` so a worker can only ever read its own bot's trigger; generation fencing still decides whether the worker may record anything at all.

## Risks / Trade-offs

- [The gate field is specified by the unarchived add-bot-trigger-gate change] → The new requirement refers to the gate as the trigger's existing field; when that change is archived the two read together. Nothing here changes gate semantics.
- [The trigger is deleted or its generation changes mid-observation] → Unchanged: the existing stale check throws before commit.
