# ADR-0246: Large JSON command results travel in the body

Status: accepted, supersedes ADR-0179 in part
Date: 2026-12-30
Supersedes: ADR-0179 in part (command results only)

## Context

ADR-0179 lets clients receive large query results in the frame body and leaves command results in the header. A macro command already committed on the server can report failure when its normalized result exceeds that header. The editor uses the exact committed state when reconciling a save.

## Decision

A client opts in with `command.result-body` in its hello. A successful JSON command result that exceeds the header limit uses the same canonical body encoding and declaration as a JSON query result. It retains the command ID, correlation ID and revision. The connection applies this encoding after dispatch so an idempotent retry returns the recorded result using the connection's limits.

## Consequences

The client returns the same result object for either encoding. Peers without the capability continue to receive the original wire format. The existing body and total frame budgets apply, and a larger result still needs an operation-specific design. Returning a revision and querying again was rejected because another write can change what the client can read after its acknowledgement.
