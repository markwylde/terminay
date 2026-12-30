## Context

The macro editor saves using `macros.replace`. The shared client also supports upsert, remove and reset. All mutations return the full normalized state at the committed revision, and publish that state in a change event. An over-limit reply fails after the write and an over-limit event is silently dropped.

## Goals / Non-Goals

- Save and observe libraries larger than 64 KiB within existing frame budgets.
- Preserve the exact normalized snapshot and revision returned to the editor so concurrent writes cannot change what it acknowledges.
- Keep the storage schema, authorization, optimistic concurrency and macro execution contracts unchanged. Pagination beyond the body and frame budgets is out of scope.

## Decisions

- Advertise `macros.body-writes` on servers that register macros. A capable shared client puts the canonical JSON payload for replace/upsert in the body, with an empty header payload. The server accepts existing inline commands and rejects malformed or ambiguous body commands before changing storage. Both encodings go through the same write-scope dispatcher and repository.
- Extend the existing JSON query result body mechanism to command results behind a separate client opt-in, `command.result-body`. The connection moves only oversized successful results into the body and keeps the exact revision and correlation metadata. This preserves committed snapshots, command deduplication and small responses for older clients. A revision-only acknowledgement followed by an ordinary query could pick up a newer writer's state and give the editor the wrong snapshot to reconcile.
- If a visible non-terminal subscription event exceeds frame limits, enqueue the existing snapshot-free `event_resync` marker on that subscription's state lane. Use the projected event's cursor and revision for both live and replay deliveries. The client's macro subscription refetches through the selected server's authorized `macros.get`. It serializes refreshes, retains an invalidation received during a refresh, ignores stale responses and stops notifying after unsubscribe.
- Keep terminal byte delivery, projection authorization and selectors on their existing paths. Body and frame limits still bound every frame.

## Risks / Trade-offs

A saturated or oversized event stream can cause an additional snapshot query. Coalescing pending macro refreshes bounds work per subscription. A library outside the full frame budgets still needs a separate pagination design.

Body writes cross the untrusted client/server boundary through the same authorized dispatcher and repository. Command identity, expected revision and deadlines stay in the header. The current client already advertises `query.result-body` for resync queries. A failed refresh retains the last observed state and the next invalidation can trigger another query. Changing servers disposes the old subscription and starts a new revision series. Clients without `events.resync` are refused at subscription registration.
