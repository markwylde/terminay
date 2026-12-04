## Context

`installParakeet` in `src/components/SettingsWindow.tsx` starts a 500 ms `setInterval` that asks the server for `ai.dictation.runtime.status` and writes every answer into `parakeetStatus`. It then awaits `ai.dictation.runtime.install`, writes its answer, and clears the interval in `finally`. Clearing the interval stops new polls but not one already in flight: when that poll answers after the install, its older "installing" status replaces the final one. Nothing ties the interval to the component's lifetime either, so closing Settings mid-install leaves it polling until the install request returns.

This is renderer state only. The privileged runtime, the protocol and the server stay as they are.

## Goals / Non-Goals

**Goals:**
- Poll answers during setup keep updating progress.
- The install's own answer (ready or error) is the last status the page shows for that install.
- Polling stops when Settings unmounts or moves to another server, and that install writes no state afterwards.

**Non-Goals:**
- Changing the poll interval, the server's runtime-status contract, or how progress is drawn.
- Making the server's status authoritative over the install answer.

## Decisions

- **A per-install `settled` flag guards poll answers.** The install sets it before writing its final status, and a poll answer is dropped once it is set. Alternatives: sequence-number every poll (more machinery for the same result, since only "after settle" matters); `AbortController` on the poll query (the client's query options don't guarantee cancellation of the answer, and a drop-on-arrival guard is still needed).
- **One install session object, ended by an effect keyed on the server client.** `installParakeet` creates `{ settled, abandoned, poll }` and stores it in a ref. An effect on `serverAiClient` returns a cleanup that marks the current session abandoned and clears its interval, so both unmount and a server switch end it; switching server also clears the busy state. Every write in the install path (poll answer, final answer, error, `finally`) checks that its session is not abandoned, and poll answers also check `settled`. A session per install, rather than a component-wide mounted ref, also keeps an earlier server's install from touching the next one and survives StrictMode's double effect run. The page's initial status load already uses a per-run `isMounted` flag keyed on the same client, so it needs no change.
- **Reproduce in an E2E fixture page, not an Electron run.** The on-device engine is macOS-only, so the real install cannot run in the Linux E2E container. A fixture page renders the real `SettingsWindow` with a fake application client whose status and install answers the test releases in a chosen order. It runs through `npm run test:e2e`, in CI's E2E shards.

No security or architectural boundary is crossed: the change stays inside the renderer and uses the existing preload/client path.

## Risks / Trade-offs

- [A slow poll answering after the page closes still resolves] → its answer is dropped by the mounted check; the request itself is cheap and bounded by the client.
- [The fixture's fake client drifts from the real client surface] → it implements only what Settings calls (`query`, `command`, `subscribe`, `onStateChange`, `snapshot`) and throws on any unexpected query or command; other drift shows up as the page failing to render, which fails every test.
- [The unmount test is a negative, timing-based check] → it waits three poll intervals; a regression polls at least three times in that window.
