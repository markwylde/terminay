## Context

`SessionSourceSupervisor.reconcileNow` starts a source through `ExtensionHost.startSessionSource`, which waits at most 30 s. On failure it retires the source and waits for an unrelated reconcile. The built-in source awaits one library instance whose `ready` waits for every provider, and whose `stop()` waits for a start in flight. Measured on the affected host: Claude Code 0.5–1.4 s, Codex 7–14 s, Antigravity 231 s.

The reducer treats `commandExecuting`, or `foregroundBusy` before any explicit marker, as working. An idle agent CLI satisfies both, so only a bound agent entry corrects it.

The timeout itself is inferred from the code and the measured start time; the server log was not readable.

## Goals / Non-Goals

**Goals:** recover without user action; isolate harnesses; say "unknown" rather than guess; show the truth in Extensions; deterministic tests.

**Non-Goals:** explaining or preventing the server restart; inferring agent state from a process name; restarting an extension child, which would end its chats; changing `foregroundBusy`, which protects destructive closes.

## Decisions

**1. The host owns retry, within ADR-0028.** Per wanted source the supervisor keeps `starting | live | reconnecting`, an attempt count and one timer. A failed start is cancelled in the child and its publications fenced; "stopped" never means teardown finished, so a hung harness cannot block the next attempt. Delays are 1 s doubling to 60 s, for at most 20 retries. ADR-0028 allows a retry bounded by attempt count without approval; an endless one would need the owner's recorded approval, so the budget is re-armed by events instead (live, setting or harness change, host start). Failed harnesses have their own counter, reset only when all enabled harnesses are live. Each attempt has a token. Clock and timers are injected. Boundary: server core to extension child. Alternative: a longer deadline — rejected, since any fixed limit fails again under load.

**2. Starting returns promptly.** The extension's `start` reports its pending harnesses and resolves once they are launched, so the 30 s deadline measures responsiveness.

**3. One library instance per harness.** Each harness owns an instance, a generation and its tracked sessions, and publishes when its own `ready` fires: first an empty reset when the source starts, then upserts. Removing a harness stops only its instance. A harness has at most one instance in flight: a restart waits for the previous `stop()`, so retries cannot pile up load, and waiting never blocks another harness. Alternative: publishing catch-up facts as they arrive from one instance — rejected, since half-read state would be published and stop would still block on the slowest.

**4. Readiness is an explicit, optional publisher call.** `publisher.readiness({ pending, failed })` replaces the previous report, is queued behind earlier publications, and carries declared ids only. For failed harnesses the host re-sends the enabled set, and the source relaunches any enabled harness that is not running, which keeps timers out of the extension (ADR-0025). Boundary: extension child to host; bounded ids, no paths or text.

**5. Unknown is a projection of weak evidence.** The supervisor tells `TerminalActivityService` whether observation is settled, only after the bridge has bound what was published. The stored session is unchanged; the snapshot projects `status: idle`, `uncertain: true`, and `acknowledged: true` unless there is attention, so an older client shows idle rather than a green finish. Last output is timed separately from the raw tier, constant work per event (ADR-0044). Event fan-out ignores working to uncertain, and uncertain to provider idle; uncertain to non-provider idle means the evidence ended and fires as usual. Inactivity waits read output and agent state, not `status`. Untracked terminals are gated at the inventory as before (ADR-0065). Boundary: server core to clients. Alternative: matching `claude` by process name — rejected by the activity spec.

**6. Truthful presentation.** The server adds each source's `status`, `pending` and `failed` to the extension summary and emits the existing extensions-changed event on transitions. The list shows Reconnecting or Starting with the warning tone.

**7. Upstream fix.** In the Antigravity provider, start-up directory entries are absorbed into the first discovery, queued discoveries coalesce, holders are read once per discovery, and `stop` ends a scan in flight.

## Risks / Trade-offs

- [A quiet build reads unknown while a source is unsettled] → Bounded by settling; output or progress restores working at once.
- [A harness that never recovers keeps quiet commands unknown] → Shown in Extensions by name; switching that harness off settles it. Reading as working would restore the guess this change removes.
- [A library `stop()` that never resolves leaves a harness pending] → Visible in Extensions; other harnesses are unaffected.
- [Five instances cost more than one] → Watches are per provider already; native worker threads exist only for harnesses with live processes.

## In-force ADRs reviewed

ADR-0011, 0021, 0025, 0026, 0028, 0041, 0044, 0051, 0058, 0061, 0065, 0104. See `adr.md`.

## Migration Plan

Archive after `add-antigravity-agent-support`, whose tasks are complete: this change's `builtin-agents-extension` MODIFIED blocks are written on top of its text.

Additive. Rolling back restores the previous extension slot; an older extension without `readiness` still works.

## Open Questions

None.
