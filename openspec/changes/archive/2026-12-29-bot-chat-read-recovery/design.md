## Context

Bot Chat keeps loaded pages on reconnect and asks the server for events after its last completed page. While reading an event, a failed message request currently removes its row and leaves the event page marked complete. The thread panel already recognises a confirmed missing message with `isNotFound`.

## Goals / Non-Goals

The goal is to preserve the last known message and let the existing event stream deliver the missed changes in the Chat transcript. The shared workspace renderer reads through its existing connection. Message existence and event order stay under server authority, with the preload and protocol interfaces carrying the same requests and responses.

The scope is the event stream for a loaded Chat transcript. Initial history loads, the banner and the thread panel have their own read loops.

## Decisions

Use the thread panel's `isNotFound` helper at the per-event read. A confirmed missing message removes the row and allows the page to continue. Any other failed message read ends the current event pass before its page cursor is saved. The chat alert offers Reload messages until a successful read. Clearing this alert on recovery preserves any separate error from a user action. The next message notification, subscription resync or replacement connection resumes from the last completed page. A read that settles after its connection's effect was discarded must leave the active projection and shared cursor alone.

Reloading the newest history page would discard loaded older messages after a short loss of connectivity. Retaining the current event cursor keeps the loaded history and lets the server's existing gap response decide when a reload is needed.

## Risks / Trade-offs

- A partially processed event page may replay. Chat applies its rows by message ID, so repeated puts and deletes converge on the server's current answer.
- A repeatable read failure can hold up later events. Reload messages lets the reader load a fresh page when a request keeps failing or the server sends an unreadable row. The existing watch is push-driven, so a quiet connection waits for a notification, resync or reconnect instead of polling.

## Migration Plan

The fix ships with the workspace bundle. A revert rolls it back.

## Open Questions

None.
