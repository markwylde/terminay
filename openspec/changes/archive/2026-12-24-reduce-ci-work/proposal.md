## Why

Developers waited 11m33s for run 35685. Its ordinary E2E container used 4,100 CPU seconds and the image builder spent 74 seconds pulling dependencies. Passing tests still encode review images that the runner discards.

## What Changes

- Exercise portable journeys against the standalone server. Preserve Desktop coverage wherever it matters.
- Reduce repeated bot setup and runner work.
- Let review captures follow the report retention policy. Keep visual checks and failure evidence.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `pull-request-ci` controls which review images the test harness produces.

## Impact

Test infrastructure and CI. No changes to the shipped application.
