## Context

`terminal.resume` and `terminal.attach` return their initial replay inside the
command result. Command results are encoded into the frame header
(`maxHeaderBytes` 64 KiB by default), and `encodeFrame` throws when the header
is larger; the connection turns that into the non-retryable
`response exceeded protocol limits`. A fresh presentation is already bounded:
it uses a checkpoint, or is refused with `presentation_unavailable` when the
transcript from zero exceeds `MAX_INITIAL_REPLAY_BYTES` (32 KiB). A resume was
bounded only by the replay window (1 MiB), so its reply could exceed the
header limit.

## Goals / Non-Goals

**Goals:**

- A resume never builds a reply larger than the bounded initial replay.
- A display that fell further behind recovers without a reload.

**Non-Goals:**

- Streaming the missed output after the reply instead of refusing. A fresh
  presentation from a checkpoint already gives a correct screen, and replaying
  a large backlog through the lane would re-congest it.
- Changing protocol limits.

## Decisions

- **Refuse with `presentation_unavailable`.** The refusal path, its client
  handling (`presentationRefusalSkip` then fresh presentation through bounded
  recovery) and its diagnostics already exist for positions behind the replay
  window. Reusing them needs no client change, and older clients already
  understand the event. Alternative considered: return a skip to the live
  head inside the reply; rejected because it would give the display a gap
  instead of a canonical screen.
- **Use the same bound as a fresh presentation** (`maxInitialReplayBytes`, at
  most 32 KiB, lowered by the client's request). Base64 of 32 KiB plus
  envelope fields stays well under the 64 KiB header.

## Risks / Trade-offs

- A display between 32 KiB and the old limit behind now repaints from a
  checkpoint instead of replaying exactly. → The result is the same screen;
  it costs one checkpoint fetch, which the panel already does for congestion.
