## Context

`BotTriggers.launch` keeps a per-trigger attempt count, cleared when an
observation is accepted, when sources resume and on a manual retry. The
`connected` status returns before the accept path. File watches are unaffected:
their first snapshot is accepted as an observation.

## Goals / Non-Goals

**Goals:** a quiet stream reconnects for as long as it keeps connecting.

**Non-Goals:** the retry count after disable, enable or edit; failure episodes
and the health `gap` text. All are unchanged.

## Decisions

- **Judge stability when the run ends.** The run records when it reported
  `connected`. On failure, if 10 seconds or more have passed, the failing run is
  counted as the first of a new budget. No timer to cancel, and the service clock is already
  injectable.
- **Not on `connected` alone.** A server that accepts the stream and closes it at
  once would then be reconnected every second for ever, each time starting a
  process in the bot's container.
- **10 seconds.** Longer than the whole cost of a flapping connection and shorter
  than the idle timeouts of proxies (typically 30 seconds or more).

- **Not a poll (ADR-0028).** Each reconnect follows an observed close and
  re-establishes a subscription; consecutive failures stay bounded by count.
- **Boundary.** The retry budget stays server-owned. The source worker in the
  bot's container (ADR-0096) and its protocol are unchanged.

## Risks / Trade-offs

- The measured time includes the worker's cleanup after the stream closes. With
  an engine so slow that cleanup takes 10 seconds, a flapping stream is retried
  for ever, but no more often than once per cleanup.
- A wall clock step or host sleep can misjudge one run.

- A proxy that closes idle streams in under 10 seconds still exhausts the
  retries → the trigger is shown failed, which fits a stream that cannot stay
  open.
