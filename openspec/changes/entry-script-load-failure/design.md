## Context

`server.html` paints the logo and loading dots before its entry module runs. The entry module handles workspace startup failures after it starts. A browser that cannot fetch the module never reaches that handler.

## Goals

- Make the initial page explain a failed entry load and offer Reload, using the issue's desktop and mobile designs.
- Name the pending operation after ten seconds and allow a slow request to complete.

## Non-goals

Workspace initialization after the entry starts is covered by the existing entry module's recovery path. Native Desktop startup and the connection host's phase line are outside this change.

## Decisions

### Put the recovery markup in the initial document

Keep the logo and failure copy in the document served before the workspace starts. Load a small classic script in the head immediately before the entry module. Vite appends the generated module at the end of the head. Check the emitted order and register capture listeners before the browser processes the entry tag. Accept events only from that script element. The helper lives in `public/` and uses a relative URL so the same declared asset works for the browser origin and the packaged Desktop file URL.

The helper crosses the verified server UI bundle to client host boundary in ADR-0011. Its bytes are included in the canonical bundle manifest and verified with the entry document's asset declarations. The helper runs with the existing `script-src 'self'` policy. An inline handler would require a change to that canonical policy. The existing inline animation and frame setup runs at first paint where the host permits it. The startup handler works under CSP even when that code is blocked, and the animation and framing contract tests continue to cover the native handoff.

### Use the ten-second timer to describe progress

While the entry is pending, publish a short status message alongside the loading dots at ten seconds. Clear the timer and progress text when loading settles. On failure, clear the busy state before revealing the explanation and a native Reload button. Give progress and failure separate announcements. Keep visible keyboard focus and a 44px touch target. Let the text wrap to the available space.

The button reloads its own document, including inside a frame or Desktop window. A host-owned timeout would couple the host to the bundle's startup and could interrupt a valid slow load. A persistent failure produces the same recovery screen on the next load.

## Risks and trade-offs

- The recovery helper is a separate small asset and must be served with the initial document. The acceptance test isolates failure of the entry while the other assets remain available. The helper is loaded before the entry to cover immediate request failures.
- The initial page paints before workspace styles load. Keep the recovery styles self-contained, use the mockup's centered logo and action, and allow the message to wrap naturally on phones.

## Migration plan

The recovery document ships with the next verified workspace bundle and uses the current bundle format.

## Open questions

None.
