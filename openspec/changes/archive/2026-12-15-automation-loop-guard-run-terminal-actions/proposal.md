## Why

A run-command or prompt-agent automation fires on events from a terminal whose
settings show a "Cooldown (seconds)" field, but the cooldown is silently
ignored: only subject-terminal actions (write text, run macro) consult the
loop guard. An agent that flips to `waiting` several times in a minute can
therefore launch a run terminal and re-run the command each time, which is the
runaway the field exists to prevent.

## What Changes

- Apply the loop-guard cooldown to run-command and prompt-agent automations
  when their run's subject is a terminal, exactly as subject-terminal actions
  already do, so repeat triggers for the same terminal inside the cooldown are
  suppressed and counted on the run log.
- The guard is armed at the top of `startCommand`, which now records the run
  before its first await, so a burst of events for one terminal cannot all start
  runs and a suppression that arrives in the same tick is counted on the run
  that armed the guard. A start already known not to run (a concurrency,
  schedule-overlap, disposed, or full-space skip in `fire()`) never reaches
  `startCommand` and arms nothing.
- Any start for a terminal subject arms the cooldown, a manual or MCP run
  included, matching subject-terminal actions. Suppression stays limited to
  triggers: a manual run is never itself suppressed.
- The configured cooldown is authoritative for these actions: unlike
  subject-terminal actions, `0` means "no cooldown" (the guard is disabled) and
  there is no raised minimum.
- **Behaviour change**: run-command and prompt-agent automations whose trigger
  is a terminal event were never throttled, and the default cooldown is 60
  seconds, so every such existing automation starts enforcing a 60-second
  cooldown per subject terminal once this ships.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `automations`: the Loop guard requirement currently says "after an automation
  acts on a subject terminal"; it is widened to cover every automation whose
  subject is a terminal, whatever its action, and to state that a run arms the
  cooldown while only triggers are suppressed.

## Impact

- `packages/server-core/src/automationService/executor.ts` — the run-terminal
  path arms the guard for a terminal subject and records the run before its
  first await, mirroring `startSubjectAction`.
- `packages/server-core/src/automationService/runLog.ts` — `record()` keeps the
  higher `suppressedEvents` when it replaces an existing run, as it already
  does for `openedSessions`, so a stale write cannot drop a count.
- `packages/server-core/test/automation-executor.test.mjs` — new tests covering
  run-command and prompt-agent suppression for one subject terminal, a burst,
  a manual run arming the cooldown, a zero cooldown, the cooldown expiring, and
  a skipped start arming nothing.
- No protocol, persistence, MCP, or UI change; the cooldown field already
  exists and its meaning is unchanged for subject-terminal actions.
