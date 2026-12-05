## Why

A terminal that falls behind can show "terminal attachment open failed:
response exceeded protocol limits", and pressing Retry does nothing; only a
window reload brings it back (#879). A display re-attaches by resuming from
the position it last rendered, and the server put every retained byte since
then (up to 1 MiB) inside the attach reply. A command reply travels in the
frame header, which the protocol caps at 64 KiB, so a display more than a few
dozen KiB behind gets a reply the connection refuses to send. Retry asks for
the same position, so it fails the same way every time. A reload asks for a
fresh presentation, whose replay is already bounded, which is why it works.

## What Changes

- The server refuses a resume whose missed output is larger than the bounded
  initial replay (the same 32 KiB bound a fresh presentation uses) with
  `presentation_unavailable`, instead of building a reply the protocol cannot
  carry.
- The panel already answers that refusal with a fresh presentation from the
  live head through bounded recovery, so the terminal comes back on its own,
  with no client change.
- A display only a little behind still resumes with its exact missed output.
- A regression test reproduces the failing resume and Retry over a real
  protocol connection.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `terminal-stream-congestion-and-recovery`: post-reconnect restoration also
  treats a resume whose missed output exceeds the bounded initial replay as a
  refused resume.

## Impact

- `packages/server-core/src/terminalService/protocol.ts` (attach).
- New test `packages/server-core/test/terminal-resume-behind-reply-limit.test.mjs`.
- No protocol, wire or client change.
