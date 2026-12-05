# ADR-0178: Waiting on an agent has no deadline; it is watched by reminders and steering

Status: accepted, supersedes ADR-0149
Date: 2026-12-05
Supersedes: ADR-0149

## Context

ADR-0140 and ADR-0149 removed every time limit on bot turns and waits. Liveness and completion are judged by agents themselves, through check-ins every 15 minutes and done checks after 5 minutes of background wait. Time limits had repeatedly ended legitimate work. Only the agent knows whether it is still waiting for something.

Bot @mentions (change `bot-mentions-hand-over`) add a new kind of wait: a mentioned bot waits for the host's execution to end before it runs. The obvious design is a hand-over deadline. The owner ruled that out in favour of the same pattern, and asked that it be the rule for every wait on an agent, not just bot turns.

ADR-0041's liveness deadlines are a different case and are kept: heartbeats, transport probes and process cleanup measure a machine, a socket or a process, not an agent's judgement.

## Decision

1. **Nothing that waits on an agent's work has a deadline.** No timer ends a bot turn, a waiting session, or anything queued behind an agent, such as a mention hand-over. Terminay launches agents with their own background-work limits off.
2. **Waits are watched by reminders and steering.** For every 15 minutes an execution runs, the server starts one check-in execution of the same bot, from one timer per watched execution. A check-in is told what is waiting on the execution, and is given the tool that releases that wait without ending the work (for a hand-over, `mention_hand_over`).
3. Check-ins run in one dedicated per-bot slot, do not receive check-ins, do not wake failure follow-up, and do not overlap per watched execution. They hold no authority beyond an ordinary execution, never answer a user's permission decision, and cannot stop or replace a watched execution that is waiting on the user.
4. An execution whose agent reports that it stopped background work at a time limit is failed, never completed.
5. Whether a finished session may end is judged by that session. After 5 continuous minutes in background-wait, any execution, check-ins included, is asked on its own input whether it is done. Only its answer, a one-time line in its reply, makes Terminay stop its background work and complete it. It is asked again after each further 5 minutes. Time spent shutting down after that answer is bounded.
6. The timers in points 2 and 5 are polls approved by the owner under ADR-0028 (change `bot-sessions-have-no-time-limit`, and ticket 680), because a stalled or held process emits no event.
7. What holds a waiting session open is recorded on the session and kept.
8. Liveness deadlines on machines, sockets and processes (ADR-0041) are outside this rule.

## Consequences

- A wedged agent that answers nothing still holds its slot, and anything waiting on it, until a check-in, the user, or bot stop ends or releases it.
- Every new wait on an agent must give its check-in a way to release the wait. Adding a deadline instead needs a new ADR.
- Long sessions spend model usage on check-ins and done checks.
- Background work that wakes its agent more often than every 5 minutes is not asked about.
- Any new agent runtime must disable or report its own background limits, and one that can wait on background work must support the done check.
