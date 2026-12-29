## Context

Home keeps the Chat and Settings tabs mounted. The Settings tab currently forwards the last requested session ID to Sessions. When the user requests that ID again after selecting another session or returning to the list, the Sessions effect sees the same input.

## Goals / Non-Goals

Each delivered session request selects its session and opens its detail when the session is available under the existing list rules. Origin, outcome, search and paging semantics are outside this change.

## Decisions

- Store a fresh request object holding the session ID on each dispatch. The object's identity distinguishes repeated requests. Generating a timestamp in callers through `BotTabTarget.focusNonce` could produce duplicate values and require coordination between Chat and Needs you.
- Have Sessions apply the request, then acknowledge that it consumed that exact object. This keeps the request alive until Sessions can render and prevents a prior request from reopening detail when the panel remounts. An explicit navigation to a Settings place or to the Settings index supersedes any pending request.
- Keep the consumed request object in the panel's current include state. Use its identity to start one immediate list refresh for each new request, including a request for the same ID. Pass the ID alone through the existing paging API.
- Keep this state within the device-local renderer. The dispatcher scopes requests to the server, bot and view, and server-side session authorization uses the existing boundaries.
- Keep Chat and Settings mounted in the desktop regression harness as Home does. Exercise a repeated waiting-session request at phone width with the same host navigation and dispatcher used by the Needs you link.

## Risks / Trade-offs

A render-driven request could undo a row selection or the phone Back action. The tests exercise an intervening selection, the Back action and a return to Sessions following an earlier request. The desktop test also verifies the immediate read for a repeated request.
