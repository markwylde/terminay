# ADR-0228: A workflow is deleted with its owner

Status: accepted, supersedes ADR-0221 in part
Date: 2026-12-21
Supersedes: ADR-0221 in part (decision 3; decision 4 still gives a bot its own tools, and a bot with Terminay control now also reaches every workflow)

## Context

ADR-0221 kept a terminal's workflows after the terminal closed, so that a
message could still show them. They collected on the Workflows page, and an
agent could not reach them, because its tools found a workflow only through a
terminal it could address.

## Decision

1. **Closing a terminal deletes its workflows, and deleting a bot deletes its.**
   This replaces decision 3 of ADR-0221.
2. **A session that ends while its terminal is still open only ends them.** The
   terminal has not gone, and its tab can still be read.
3. **At start the server deletes workflows whose owner no longer exists.**
4. **An MCP caller reaches a workflow by its id, within its reach.** Workspace
   reach covers every workflow; project reach covers those of terminals in that
   project.

Decisions 1, 2, 4 and 5 of ADR-0221 stand.

## Rejected alternatives

- **Keep them and add a way to clear.** Somebody has to do it, and nobody did.
- **Delete when a session ends.** A restart of the machine ends every session
  and would delete the workflows of terminals that are still open.

## Consequences

- A message can name a workflow that has gone, and says so.
- A new kind of owner must say when it is gone.
