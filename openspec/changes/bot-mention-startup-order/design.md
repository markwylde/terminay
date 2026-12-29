## Context

Message dispatch and hand-over recovery are both owned by the server's bot service. `startUserMessage` tracks the live dispatch in `messageDispatches` while waiting for the startup gate. Startup reconciliation scans pending messages to recover their dispatch records, then resumes saved hand-overs. That scan can mark the message which triggered the retry as failed before its host execution has been created. The hand-over interprets that intermediate failure as the end of the host's turn.

## Goals

Keep the host's turn pending while its dispatch is in progress. Keep the existing recovery for messages stranded by a server stop, including relinking a surviving chat execution.

## Scope

The change stays inside the server-owned bot service. The user continues to authorize the mentioned bot's access through the existing thread-scoped grant. Recovery of a previously persisted hand-over while the engine is still unavailable is independent of the live dispatch race in #1477.

## Decisions

Register dispatch work within the same serialized operation that writes the pending row and saves the hand-over, including when accepting a retry. Queue the actual dispatch after registration and let the serialized operation return before awaiting the dispatch result. This accounts for startup reconciliation already in flight and for the first post that starts it. The banner response still returns after the message is stored.

Startup reconciliation checks the live dispatch map before repairing each pending row. Live dispatches record their outcomes through the normal dispatch path. Pending rows without an active entry retain the existing reconciliation. This also allows a later reconciliation to retry recovering a pending row after a failed recovery write. A one-time boot scan would need to carry unfinished recovery work separately.

## Risks / Trade-offs

A live dispatch must be registered before a reconciliation pass can observe its pending row, even when that pass is waiting on helper removal. Verify both the first post and a post accepted during an in-flight retry. Use the fake engine switch and hold the host on a test-controlled release file. Verify that a real refusal advances the hand-over with the recorded refusal and that an orphaned pending message still recovers when the engine is available.
