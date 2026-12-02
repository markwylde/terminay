## Context

`BotRecovery` renders `EngineSummary` in compact form above a bot's Chat and
Configure panels and passes `hideReady` when there is no problem. But
`EngineSummary` hides only when `hideReady && status?.available`, so an unread
status shows the card even with `hideReady`. `BotRecovery`'s own `problem` test is `!engine.status?.available || image missing || image failed`.
`useBotEngine` reports `status: undefined` until its first `bots.engine.status`
read returns (and again after a connection change), so `problem` is true while
loading and the card shows with only **Check again**.

The server is not at fault: `bots.engine.status` waits for its availability
probe before answering, so the first answer already carries the real state.

## Goals / Non-Goals

**Goals:** the bot views show the engine card only for a known problem.

**Non-Goals:** changing the Bots dashboard engine section (a permanent section
with placeholders, not a warning); changing what the server reports or when it
checks; adding a loading indicator for the engine.

## Decisions

### Unknown is not a problem

The card's visibility becomes a pure function, `engineNeedsAttention(status,
error)`, in `botsModel.ts`: true when a status read or action failed (`error`),
or when a status is known and says the engine is unavailable or the image is
missing or failed. An unread status with no error is false. Keeping it pure
makes the rule unit-testable without React.

`EngineSummary` takes the decision from its owner: `hideReady` becomes
`hidden`, a plain flag, and `BotRecovery` passes `!engineNeedsAttention(...)`.
`BotRecovery` is its only user of the flag.

The rule also counts `busy`: when the user presses **Check again** on a shown
card, `run()` clears the error and the status may still be unread, so without
`busy` the card would vanish while the check runs and come back if it fails.

`useBotEngine` clears its error when its client changes, so a failure on an
earlier connection does not show the card for a new one whose status is unread.

The phone Bots page's Container engine row read "No engine · Checking…" before
any answer; "No engine" is the same false claim. It reads "Checking…" until the
status arrives.

A failed status read still shows the card: the user then has a real fact (the
read failed, with its reason) and **Check again** is the right action.

Rejected: delaying the card by a timer (still shows a false warning on slow
links, and hides a real one for no reason); showing a "Checking…" placeholder
(the issue asks for nothing until something is true).

### Testing the loading window

The e2e engine fixture answers instantly, so an assertion would almost never
land while the status is unread. The fixture reads an optional `info-delay`
file (milliseconds, capped) before answering `/info`, which the server's
status probe awaits. The test sets it, reloads, opens the bot's Chat, and
asserts the card and **Check again** are absent during the delay.

### Boundaries

No boundary is crossed. The change is renderer presentation of state the
server already publishes under bot authority.
