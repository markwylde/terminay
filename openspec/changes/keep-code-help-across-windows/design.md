## Context

One language session serves all clients of a project for a provider. The editor gateway already counts multiple editor attachments within its own connection. The server currently stores only the latest sent revision for each open path, so it cannot tell which connections still need the document.

## Goals / Non-Goals

**Goals:** Preserve language help for remaining holders and allow sessions to go idle after their last holder leaves.

**Non-Goals:** Concurrent draft reconciliation and replay after language server failure are outside this change.

## Decisions

- Put the holder set next to the current document revision in each server session. Key ownership by the connection ID provided by the request context. The adapter continues authorizing the project and resolving the path before touching the session.
- Keep sending full-text updates through the existing extension methods. Repeated opens add a connection to a set and the extension runtime already applies a repeated open as a text change.
- Queue an individual document's open, change, close, and disconnect cleanup in its session record, including while that session is starting. Check the request signal before contacting the provider. If the request aborts after the provider applies an update, preserve existing holds and close a newly opened document with no holder. A close or disconnect waits for the update to settle before releasing any existing hold. Session startup schedules idle reaping even if the request that started it is later aborted.
- Invoke cleanup from the shared server composition's connection-closed hook. It inspects the active session records, including pending document operations, and releases only the exiting connection's references. A last release drops ownership before the best-effort provider close. A rejected close still leaves the session eligible for idle reaping, and cleanup continues for other documents. Session teardown discards its document state.

## Risks / Trade-offs

The completion of an update can delay cleanup of that document up to the extension invocation deadline. Document mutations are independent across paths and language sessions.
