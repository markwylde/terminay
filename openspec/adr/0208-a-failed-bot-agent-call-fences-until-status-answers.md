# ADR-0208: A failed bot-agent call fences the agent until status answers again

Status: accepted
Date: 2026-12-15
Supersedes: none

## Context

The host wraps each extension bot agent's `models`, `status` and `launch` calls
in a deadline and validation. A call that threw, returned an invalid result or
missed its deadline marked the agent unavailable for the rest of the
extension's activation. On 2026-12-14 the built-in agents' extension child
missed one call. The Terminay bot then failed every execution for 19 hours,
although its runtime's `status` always answers ready (issue #1249).

## Decision

1. A failed bot-agent call fences the agent: `models` and `launch` return
   unavailable without calling the runtime, and cached models are dropped.
2. `status` always calls the runtime, fenced or not. A valid answer, ready or
   not signed in, lifts the fence.
3. A call that fails after a later `status` answered does not fence the
   agent. The models cache holds answers only, never a failure.
4. No failure is permanent for an activation, and elapsed time never lifts a
   fence. Only an answer from the runtime does.

## Consequences

- An agent recovers at the next status check, which the bot service makes
  before every execution, with no restart.
- A runtime that keeps hanging costs each status check its full deadline,
  instead of failing at once.
- Models are asked for again after a fence lifts, so their cache holds only
  answers given since the runtime last recovered.
