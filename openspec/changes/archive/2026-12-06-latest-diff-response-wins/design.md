## Context

`CanonicalFilePanel` keeps the Diff panel's state (`diff`, `diffError`,
`diffStatus`, `gitRepoInfo`) and refreshes it from `refreshDiff`, which fetches
the repository info and the file diff together and applies the result. Three
triggers can overlap: a watched file change, opening the Diff or Tasks view, and
finishing a save each call it. The function already drops a result once the
panel has unmounted (`isMountedRef`), but it has no ordering between requests,
so a slower earlier response that settles after a faster later one is the one
that ends up on screen.

The repository tests this kind of ordering in small framework-free modules —
`fileWatchDisposition.ts`, `draftBuffer.ts` — that a script bundles with esbuild
and drives directly, rather than rendering a DOM. `FilePanel` is large and
context-bound, so rendering it in a test is neither cheap nor stable.

## Goals / Non-Goals

- Goal: the Diff panel shows the result of the most recently started refresh.
- Goal: a superseded refresh's failure is dropped, not shown.
- Goal: keep every other behaviour of `refreshDiff` — the loading status, the
  `keepPrevious` handling, the unmount check, the repository information.
- Goal: testable without a browser DOM, with a check that the panel still goes
  through the runner.
- Non-goal: aborting or cancelling an in-flight request; the application
  protocol is request/response and the panel needs only to ignore a stale
  reply.
- Non-goal: changing how the server generates a diff or how Diff mode renders.

## Decisions

- **Order responses with a monotonic request id.** Each call takes the next
  number and, after the request settles, applies its result only if no later
  call has started. This is the fix the issue names. It is preferred over
  aborting the request because the panel has no cancel handle here and a
  dropped reply is enough to keep the newest diff on screen.
- **The newest refresh wins even while it is still in flight.** An older
  response that arrives first is dropped rather than shown and then replaced, so
  the panel never flashes a superseded diff. The wait is bounded by the same
  request the panel was already showing a loading status for; this change adds
  no new wait.
- **Put the ordering in a small framework-free runner.**
  `createLatestRequestRunner` owns the counter and the delivery decision, and
  `refreshDiff` supplies the task and its callbacks. It is not
  `createLatestEditGuard` (`src/workspace/useProjectEditor.ts`): that returns
  only a yes/no check, and importing it here would pull `@terminay/client-core`
  and React into a module the test bundles on its own. The runner composes the
  same idea but also owns the awaited task and the success/failure delivery.
- **Hold the runner in a ref, initialised lazily.** The counter must outlive
  re-renders and a `refreshDiff` whose identity changed with `fileGateway`; one
  runner per panel mounted keeps it across both, and lazy initialisation avoids
  building a throwaway runner on every render.
- **Prove the panel uses the runner.** The behavioural test drives the runner,
  so it also asserts that `FilePanel.refreshDiff` routes through it; without
  that check the test would still pass if the panel stopped using the runner.

## Boundaries

This is renderer-only ordering of how responses are applied. Diff content still
comes from the server through the application protocol; no Electron privilege,
project/window, terminal-session, server, or network boundary is crossed, and no
new authority is asserted. ADR-0064 (rich Markdown editing is a view over the
panel's own file session) is respected: the Tasks view shares the panel's
session and triggers the same `refreshDiff`, so it is covered by the same
ordering.

## Risks / Trade-offs

- A superseded request still runs to completion, and an older response arriving
  while the newer is in flight is discarded. → Refreshes are bounded and
  triggered by user-scale events, so the wasted work is small; keeping the panel
  on its loading status until the newest response is what correctness needs.
- A refresh started with `keepPrevious: false` clears the current diff before
  it may be superseded. → Clearing happens synchronously at the start, so the
  panel shows the newest result once it arrives; the transient is no worse than
  a single refresh already is.
- A request id orders responses within one panel only. → Each panel owns its own
  diff state, so this is the correct scope.
