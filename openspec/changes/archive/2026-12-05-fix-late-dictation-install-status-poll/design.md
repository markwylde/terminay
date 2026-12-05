## Context

`installParakeet` in `src/components/SettingsWindow.tsx` starts a 500 ms `setInterval` that asks the server for `ai.dictation.runtime.status` and writes every answer into `parakeetStatus`. It then awaits `ai.dictation.runtime.install`, writes its answer, and clears the interval in `finally`. Clearing the interval stops new polls but not one already in flight: when that poll answers after the install, its older "installing" status replaces the final one. Nothing ties the interval to the component's lifetime either, so closing Settings mid-install leaves it polling until the install request returns.

This is renderer state only. The privileged runtime, the protocol and the server stay as they are.

## Goals / Non-Goals

**Goals:**
- Poll answers during setup keep updating progress.
- The install's own answer (ready or error) is the last status the page shows for that install.
- Polling stops when Settings unmounts or moves to another server, and nothing in flight for that server writes state afterwards.
- The first status load cannot overwrite an install's status.

**Non-Goals:**
- Changing the poll interval, the server's runtime-status contract, or how progress is drawn.
- Making the server's status authoritative over the install answer.

## Decisions

- **One status source at a time.** The page's first status load for a server and each install are both "sources", and a ref holds the newest one. A source writes status only while it is the newest, so an install replaces the first load's claim, a newer install replaces an older one, and leaving the server or closing Settings clears it. A source's poll answers are also dropped once its own request has answered (`settled`). Alternatives: a component-wide mounted ref (doesn't cover a server switch or the first load landing late); sequence numbers on every answer (more machinery for the same ordering).
- **Polls are chained, not on an interval.** Each poll is sent 500 ms after the previous one answered, so answers arrive in order and a slow server never collects a backlog. `setInterval` sent a poll every 500 ms regardless, so an older poll could answer after a newer one and move progress backwards.
- **An effect keyed on the server client ends the source.** Its cleanup clears the source ref and its pending poll, and resets the busy state and the shown status. Unmount and a server switch both run it, and the next server's first load then fills the status in.
- **Install stays unavailable while another install runs on the server.** If the shown state is "installing" and this page did not start it (for example after returning to the server), the button is off, so the page never sends a second install alongside the first.
- **Reproduce in an E2E fixture page, not an Electron run.** The on-device engine is macOS-only, so the real install cannot run in the Linux E2E container. A fixture page renders the real `SettingsWindow` with fake servers whose status and install answers the test releases in a chosen order. It runs through `npm run test:e2e`, in CI's E2E shards.

No security or architectural boundary is crossed: the change stays inside the renderer and uses the existing preload/client path.

## Risks / Trade-offs

- [A slow poll answering after the page closes or leaves the server still resolves] → its source is no longer current, so the answer is dropped and no further poll follows it.
- [Returning to a server mid-install shows its progress without updating it] → the page does not resume polling an install it did not start; the button stays off until Settings reopens and the server reports a settled state. Resuming that progress is out of scope.
- [The fixture's fake client drifts from the real client surface] → it implements only what Settings calls (`query`, `command`, `subscribe`, `onStateChange`, `snapshot`) and throws on any unexpected query or command; other drift shows up as the page failing to render, which fails every test.
- [The unmount test is a negative, timing-based check] → it waits three poll intervals; a regression polls at least three times in that window.
