## Why

Two clients can each receive confirmation that their workflow template was saved, yet the second save can erase the first (#1731). A slow initial read can restore an earlier revision in the server repository after a save commits.

## What Changes

- Preserve the current workflow template state when an older initial read completes.
- Return a revision conflict for a save based on the earlier revision after the repository has advanced.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- The `terminal-workflows` requirement **Server-owned revisioned template state** defines what reads and saves observe when an initial read overlaps a successful save.

## Impact

Standalone Terminay Server and embedded Desktop both use the workflow template repository at `packages/server-core/src/workflowService/templateRepository.ts`. The regression is in `packages/server-core/test/workflow-service.test.mjs`.
