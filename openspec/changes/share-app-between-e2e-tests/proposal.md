## Why

The end-to-end suite takes about 65 of a pull request's 108 runner minutes, across thirty shards. 854 of its 1,099 tests start their own Terminay, and starting costs more than most of those tests' own work: about 2.3 seconds and 2.9 CPU-seconds each.

## What Changes

- Specs that need nothing from the app's launch share one running app per worker. Between tests the app is put back to a first launch's state; when that cannot be shown, the app is replaced.
- A pull request runs the suite in one job with eight workers instead of thirty shards of two. The nightly flake hunt keeps fifteen shards.
- The E2E image carries the suite's listing, so a run no longer loads every spec to deal its share.
- No test is removed, and a merge to `main` still runs everything afresh.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `pull-request-ci`: end-to-end tests share a running app; one job runs the suite.

## Impact

`e2e/fixtures.ts`, `e2e/support/shared-app*.ts`, `playwright.config.ts`, the shard scripts, both E2E workflows and `Dockerfile.e2e`. The test harness owns reset and timing control. Browser journeys can use the standalone server. CI reuses built workspaces and avoids redundant visual captures.
